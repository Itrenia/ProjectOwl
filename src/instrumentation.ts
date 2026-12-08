/**
 * Runs once when the server starts, before it handles requests.
 * Only used by `npm run demo`, which swaps the database for an in-memory
 * PGlite instance seeded with the demo data (see src/lib/db/demo.ts).
 *
 * The NEXT_RUNTIME check must wrap the import itself: Next compiles this file
 * for the edge runtime too, and only drops the Node-only import when the
 * branch is statically dead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.OWL_DEMO === "1") {
      const { initDemoDb } = await import("./lib/db/demo");
      await initDemoDb();
    }
  }
}
