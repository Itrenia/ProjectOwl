/**
 * Shared page data (src/lib/page-cache.ts) and the drop on save in appFetch.
 * In-memory, with fetches the test answers by hand.
 *
 *   npm run test:page-cache
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { appFetch } from "../src/lib/app-path";
import { changesPageData, dropPageData, peekPageData, refreshPageData, watchPageData } from "../src/lib/page-cache";

const GROUPS = "/api/groups?userId=a";

/** A server whose answers wait until the test sends them. */
function slowServer() {
  const waiting: { answer: (v: string) => void; fail: (e: Error) => void }[] = [];
  const get = () => new Promise<string>((answer, fail) => waiting.push({ answer, fail }));
  return { get, waiting };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => dropPageData());

test("an answer is remembered for the next screen", async () => {
  assert.equal(peekPageData(GROUPS), undefined);
  await refreshPageData(GROUPS, async () => "v1");
  assert.equal(peekPageData(GROUPS), "v1");
});

test("screens asking at the same time share one request", async () => {
  const { get, waiting } = slowServer();
  const both = Promise.all([refreshPageData(GROUPS, get), refreshPageData(GROUPS, get)]);
  assert.equal(waiting.length, 1);
  waiting[0].answer("v1");
  assert.deepEqual(await both, ["v1", "v1"]);
});

test("a refresh keeps the old answer until the new one lands, then tells every screen", async () => {
  await refreshPageData(GROUPS, async () => "v1");
  const seen: unknown[] = [];
  const stop = watchPageData(GROUPS, (d) => seen.push(d));
  const { get, waiting } = slowServer();
  const refresh = refreshPageData(GROUPS, get);
  assert.equal(peekPageData(GROUPS), "v1");
  waiting[0].answer("v2");
  await refresh;
  assert.equal(peekPageData(GROUPS), "v2");
  stop();
  await refreshPageData(GROUPS, async () => "v3");
  assert.deepEqual(seen, ["v2"]);
});

test("a failed refresh keeps the old answer and can be tried again", async () => {
  await refreshPageData(GROUPS, async () => "v1");
  await assert.rejects(refreshPageData(GROUPS, async () => Promise.reject(new Error("down"))));
  assert.equal(peekPageData(GROUPS), "v1");
  await refreshPageData(GROUPS, async () => "v2");
  assert.equal(peekPageData(GROUPS), "v2");
});

test("an answer from before a save is never kept: it is fetched again", async () => {
  const { get, waiting } = slowServer();
  const refresh = refreshPageData(GROUPS, get);
  dropPageData();
  waiting[0].answer("before the save");
  await tick();
  assert.equal(peekPageData(GROUPS), undefined);
  assert.equal(waiting.length, 2);
  waiting[1].answer("after the save");
  assert.equal(await refresh, "after the save");
  assert.equal(peekPageData(GROUPS), "after the save");
});

test("only writes to money and group routes count as changes", () => {
  assert.equal(changesPageData("/api/transactions", "POST"), true);
  assert.equal(changesPageData("/api/transactions?id=1", "delete"), true);
  assert.equal(changesPageData("/api/settlements/mark-paid", "POST"), true);
  assert.equal(changesPageData("/api/groups/g1/members", "POST"), true);
  assert.equal(changesPageData("/api/invites/tok", "POST"), true);
  assert.equal(changesPageData("/api/groups"), false);
  assert.equal(changesPageData("/api/receipts/extract", "POST"), false);
});

test("appFetch forgets page data after a save, even one that failed, but not after a read", async (t) => {
  let online = true;
  t.mock.method(globalThis, "fetch", async () => {
    if (!online) throw new TypeError("Failed to fetch");
    return new Response("{}");
  });
  const remember = () => refreshPageData(GROUPS, async () => "v1");

  await remember();
  await appFetch("/api/balances");
  assert.equal(peekPageData(GROUPS), "v1");

  await appFetch("/api/transactions", { method: "POST" });
  assert.equal(peekPageData(GROUPS), undefined);

  await remember();
  online = false;
  await assert.rejects(appFetch("/api/transactions", { method: "POST" }), TypeError);
  assert.equal(peekPageData(GROUPS), undefined);
});
