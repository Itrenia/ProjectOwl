import assert from "node:assert/strict";
import { afterEach, test, mock } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { verifyHubSession } from "../src/lib/auth/hub-session";
import { resolveTelegramUser } from "../src/lib/auth/telegram-user";
import { appPath, appFetch } from "../src/lib/app-path";
import { authMode } from "../src/lib/auth/mode";

const originalBase = process.env.NEXT_PUBLIC_BASE_PATH;
const originalMode = process.env.NEXT_PUBLIC_AUTH_MODE;
afterEach(() => {
  mock.restoreAll();
  if (originalBase === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
  else process.env.NEXT_PUBLIC_BASE_PATH = originalBase;
  if (originalMode === undefined) delete process.env.NEXT_PUBLIC_AUTH_MODE;
  else process.env.NEXT_PUBLIC_AUTH_MODE = originalMode;
});

test("missing/malformed cookie never calls Hub", async () => {
  const request = mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request"); });
  for (const token of [undefined, "forged", "a.b; injected=1"]) {
    assert.equal((await verifyHubSession(token, "https://hub.test")).user, null);
  }
  assert.equal(request.mock.callCount(), 0);
});

test("Hub verifies identity without exposing secrets or following redirects", async () => {
  const request = mock.method(globalThis, "fetch", async (url: RequestInfo | URL, options?: RequestInit) => {
    assert.equal(url, "https://hub.test/api/session");
    assert.deepEqual(options?.headers, { Cookie: "session=body.signature" });
    assert.equal(options?.redirect, "error");
    assert.equal(options?.cache, "no-store");
    return Response.json({ uid: 42, name: "Alice" }, { headers: { "Set-Cookie": "session=new.signature; HttpOnly; Secure; Path=/" } });
  });
  assert.deepEqual(await verifyHubSession("body.signature", "https://hub.test"), {
    user: { uid: 42, name: "Alice" }, renewedToken: "new.signature",
  });
  assert.equal(request.mock.callCount(), 1);
});

test("expired sessions and removed members clear the shared session", async () => {
  for (const status of [401, 403]) {
    mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    assert.deepEqual(await verifyHubSession("body.signature", "https://hub.test"), { user: null, renewedToken: "" });
    mock.restoreAll();
  }
});

test("upstream failure, invalid identity and insecure configuration fail closed", async () => {
  for (const response of [new Response(null, { status: 503 }), Response.json({ name: "Alice" }), Response.json({ uid: -1, name: "Alice" })]) {
    mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(verifyHubSession("body.signature", "https://hub.test"));
    mock.restoreAll();
  }
  await assert.rejects(verifyHubSession("body.signature", "http://hub.test"));
  await assert.rejects(verifyHubSession("body.signature", undefined));
});

test("Owl URLs stay under its prefix; local development remains at root", async () => {
  process.env.NEXT_PUBLIC_BASE_PATH = "/projectowl";
  process.env.NEXT_PUBLIC_AUTH_MODE = "telegram";
  assert.equal(authMode(), "telegram");
  assert.equal(appPath("/join/token?x=1"), "/projectowl/join/token?x=1");
  mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
    assert.equal(url, "/projectowl/api/groups");
    return Response.json({});
  });
  await appFetch("/api/groups");
  assert.throws(() => appPath("//evil.test"));
  process.env.NEXT_PUBLIC_BASE_PATH = "";
  assert.equal(appPath("/api/groups"), "/api/groups");
});

test("Telegram access requires an explicitly linked existing account and creates no users", async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile("drizzle/0000_init.sql", "utf8"));
    await client.exec(await readFile("drizzle/0001_thick_sasquatch.sql", "utf8"));
    await client.exec("INSERT INTO users (id, name, email, auth_id) VALUES ('legacy', 'Alice', 'alice@example.com', '11111111-1111-4111-8111-111111111111')");
    await client.exec(await readFile("drizzle/0006_telegram_identity.sql", "utf8"));
    const db = drizzle(client, { schema });
    const originalUsers = await db.select().from(schema.users);

    // A valid Hub identity, even with the same name, is not an Owl invitation.
    const unlinked = await Promise.all([
      resolveTelegramUser(db, { uid: 42, name: "Alice" }),
      resolveTelegramUser(db, { uid: 42, name: "Alice" }),
      resolveTelegramUser(db, { uid: 43, name: "Someone new" }),
    ]);
    assert.deepEqual(unlinked, [null, null, null]);
    assert.deepEqual(await db.select().from(schema.users), originalUsers);

    // Explicit approval retains the old primary key, profile and auth mapping.
    await db.update(schema.users).set({ telegramId: "44" }).where(eq(schema.users.id, "legacy"));
    const linked = await resolveTelegramUser(db, { uid: 44, name: "Different Telegram name", photo: "https://example.com/photo.jpg" });
    assert.deepEqual(linked, { ...originalUsers[0], telegramId: "44" });
    assert.equal(await resolveTelegramUser(db, { uid: 45, name: "Alice" }), null);
    assert.equal((await db.select().from(schema.users)).length, 1);

    // Removing approval denies the next request, even with a valid Hub session.
    await db.update(schema.users).set({ telegramId: null }).where(eq(schema.users.id, "legacy"));
    assert.equal(await resolveTelegramUser(db, { uid: 44, name: "Alice" }), null);
    assert.deepEqual(await db.select().from(schema.users), originalUsers);
  } finally { await client.close(); }
});
