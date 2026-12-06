import fs from "fs/promises";
import path from "path";
import type { Db } from "./index";

/**
 * In-memory database for `npm run demo`.
 *
 * The demo runs the real app — real API routes, real balance maths — against
 * a PGlite (Postgres-in-WASM) instance that lives only in the server process,
 * so it needs no local Postgres, no keys and no hosting. Every restart starts
 * from the same seeded state.
 *
 * Created once from `instrumentation.ts` before the server takes requests;
 * `getDb()` then returns it. Stored on globalThis because Next's dev server can
 * load route handlers and instrumentation in separate module graphs.
 */

type DemoGlobal = typeof globalThis & { __owlDemoDb?: Db };

export function isDemoMode(): boolean {
  return process.env.OWL_DEMO === "1";
}

export function getDemoDb(): Db | undefined {
  return (globalThis as DemoGlobal).__owlDemoDb;
}

/**
 * Apply every migration in journal order with `exec`, the same way the
 * settlement suite does: 0004 is hand-written without statement breakpoints,
 * which drizzle's migrator would send as one prepared statement.
 */
async function applyMigrations(client: { exec: (sql: string) => Promise<unknown> }) {
  // Supabase provides auth.uid(); plain Postgres doesn't, and 0004's RLS
  // policies reference it.
  await client.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
  `);
  const dir = path.join(process.cwd(), "drizzle");
  const journal = JSON.parse(
    await fs.readFile(path.join(dir, "meta", "_journal.json"), "utf8")
  ) as { entries: { idx: number; tag: string }[] };
  for (const entry of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
    await client.exec(await fs.readFile(path.join(dir, `${entry.tag}.sql`), "utf8"));
  }
}

export async function initDemoDb(): Promise<void> {
  const g = globalThis as DemoGlobal;
  if (g.__owlDemoDb) return;

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const schema = await import("./schema");

  const client = new PGlite();
  await applyMigrations(client);
  g.__owlDemoDb = drizzle(client, { schema }) as unknown as Db;

  const { seedDemo } = await import("./demo-seed");
  await seedDemo();
}
