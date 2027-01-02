/**
 * Group and expense editing actions added with the redesign: rename, remove
 * member, delete group, edit expense, invite preview. Runs against an
 * in-memory PGlite with the real migrations, wired in through getDb()'s demo
 * hook, so nothing touches a local Postgres.
 *
 *   npm run test:group-edit
 */
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import fs from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq, sql } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { addPaymentBot } from "../src/lib/actions/bots";
import { mayAddMembers } from "../src/lib/auth/member-guard";
import { getBalance } from "../src/lib/actions/balances";
import { getGroupSettlementPlan } from "../src/lib/actions/settlements";
import { addGroupMembers, getGroupsForUser, getGroupPage, areGroupMembers, createGroup, deleteGroup, getGroupNetBalances, removeGroupMember, renameGroup } from "../src/lib/actions/groups";
import { createTransaction, getTransaction, getTransactions, updateTransaction } from "../src/lib/actions/transactions";
import { acceptGroupInvite, createGroupInvite, getInvitePreview } from "../src/lib/actions/invites";
import { getActivitiesForUser, logActivity } from "../src/lib/actions/activities";

import { createHash, randomBytes } from "node:crypto";
import { GET as checkMember } from "../src/app/api/external/v1/groups/[groupId]/membership/route";
import { POST as submit } from "../src/app/api/external/v1/transactions/batch/route";
import { POST as reverse } from "../src/app/api/external/v1/transactions/batches/[batchId]/reverse/route";
import { deleteTransaction } from "../src/lib/actions/transactions";

const db = drizzle(new PGlite(), { schema });
const client = (db as unknown as { $client: PGlite }).$client;

before(async () => {
  await client.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
  `);
  const dir = path.join(process.cwd(), "drizzle");
  const journal = JSON.parse(await fs.readFile(path.join(dir, "meta", "_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
  for (const e of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
    await client.exec(await fs.readFile(path.join(dir, `${e.tag}.sql`), "utf8"));
  }
  (globalThis as { __owlDemoDb?: unknown }).__owlDemoDb = db;
});

const A = "u-ann";
const B = "u-ben";
const C = "u-cat";

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE activities, item_assignments, participants, transaction_payers, transaction_items, transactions, settlements, group_invites, group_members, groups, friendships, users CASCADE`);
  for (const [id, name] of [[A, "Ann Lee"], [B, "Ben"], [C, "Cat"]]) {
    await db.insert(schema.users).values({ id, name, email: `${id}@test.invalid` });
  }
});

const today = "2026-12-06";
const expense = (groupId: string, total: number, paidBy: string, shares: [string, number][]) =>
  createTransaction({ title: "Dinner", totalAmount: total, paidByUserId: paidBy, groupId, transactionDate: today, participants: shares.map(([userId, shareAmount]) => ({ userId, shareAmount })) });
const payment = (groupId: string, from: string, to: string, amount: number) =>
  createTransaction({ title: "Payment", type: "payment", totalAmount: amount, paidByUserId: from, groupId, transactionDate: today, participants: [{ userId: to, shareAmount: amount }] });
const netOf = async (groupId: string, id: string) => (await getGroupNetBalances(groupId)).find((n) => n.user.id === id)?.net;

test("renameGroup changes the name and reports a missing group", async () => {
  const g = await createGroup("Trip", A, [B]);
  assert.equal(await renameGroup(g.id, "Ski trip"), true);
  assert.equal((await db.select().from(schema.groups).where(eq(schema.groups.id, g.id)))[0].name, "Ski trip");
  assert.equal(await renameGroup("group-nope", "x"), false);
});

test("removal revokes access but preserves history and membership identity", async () => {
  const { id } = await createGroup("Flat", A, [B, C]);
  const row = () => db.select().from(schema.groupMembers).where(eq(schema.groupMembers.userId, B));
  const before = await row();
  const [ben] = await db.select().from(schema.users).where(eq(schema.users.id, B));
  const old = await createGroupInvite(id, A);
  await expense(id, 30, A, [[A, 10], [B, 10], [C, 10]]);
  assert.equal(await removeGroupMember(id, A, A), false);
  assert.equal(await removeGroupMember(id, B, C), false);
  assert.equal(await removeGroupMember(id, B, A), true);
  assert.ok((await row())[0].removedAt);
  assert.equal(await areGroupMembers(id, [B]), false);
  assert.equal(await getGroupPage(id, B), undefined);
  assert.deepEqual(await getGroupsForUser(B), []);
  assert.deepEqual(await getActivitiesForUser(B), []);
  assert.deepEqual(await getTransactions({ userId: B }), []);
  assert.deepEqual(await getGroupSettlementPlan(B), []);
  assert.equal((await getBalance(B)).netBalance, 0);
  const page = (await getGroupPage(id, C))!;
  assert.equal(page.members.length, 2);
  assert.equal(page.removedMembers[0].id, B);
  assert.equal(await netOf(id, B), -10);
  assert.equal(await netOf(id, A), 20);
  assert.equal(await acceptGroupInvite(old.token, ben), null);
  await addGroupMembers(id, [B], C);
  assert.deepEqual(await row(), before);
  await payment(id, B, A, 10);
  assert.equal(await removeGroupMember(id, B, A), true);
  assert.equal(await netOf(id, B), 0);
  const fresh = await createGroupInvite(id, A);
  assert.equal(await acceptGroupInvite(fresh.token, ben), id);
  assert.equal(await acceptGroupInvite(fresh.token, ben), id);
  assert.deepEqual(await row(), before);
  assert.equal((await getTransactions({ userId: B })).length, 2);
});

test("deleteGroup refuses while anyone owes, then deletes the whole ledger once settled", async () => {
  const g = await createGroup("Dinner club", A, [B]);
  await expense(g.id, 20, A, [[A, 10], [B, 10]]);
  assert.equal(await deleteGroup(g.id), "has_balances");

  await payment(g.id, B, A, 10);
  assert.equal(await deleteGroup(g.id), "deleted");
  assert.equal((await db.select().from(schema.groups).where(eq(schema.groups.id, g.id))).length, 0);
  assert.equal((await db.select().from(schema.transactions).where(eq(schema.transactions.groupId, g.id))).length, 0);
  assert.equal((await db.select().from(schema.activities).where(eq(schema.activities.groupId, g.id))).length, 0);
  assert.equal(await deleteGroup(g.id), "not_found");
});

test("updateTransaction rewrites the split, keeps items, and logs an edit", async () => {
  const g = await createGroup("Flat", A, [B, C]);
  const tx = await createTransaction({
    title: "Lunch",
    totalAmount: 30,
    paidByUserId: A,
    groupId: g.id,
    transactionDate: today,
    items: [{ name: "Pizza", quantity: 1, price: 30 }],
    participants: [[A, 10], [B, 10], [C, 10]].map(([userId, shareAmount]) => ({ userId: userId as string, shareAmount: shareAmount as number })),
  });

  const ok = await updateTransaction(
    tx.id,
    {
      title: "Big lunch",
      totalAmount: 40,
      paidByUserId: B,
      groupId: g.id,
      transactionDate: today,
      items: [{ name: "Pizza", quantity: 1, price: 40 }],
      participants: [{ userId: A, shareAmount: 20 }, { userId: B, shareAmount: 20 }],
    },
    A
  );
  assert.equal(ok, true);

  const after = await getTransaction(tx.id);
  assert.equal(after?.title, "Big lunch");
  assert.equal(after?.totalAmount, 40);
  assert.deepEqual(after?.participants.map((p) => [p.user.id, p.shareAmount]).sort(), [[A, 20], [B, 20]]);
  assert.equal(after?.items.length, 1);
  assert.equal(await netOf(g.id, C), 0);
  assert.equal(await netOf(g.id, B), 20);

  const edits = await db.select().from(schema.activities).where(eq(schema.activities.type, "transaction_edited"));
  assert.equal(edits.length, 1);
  assert.equal(edits[0].transactionId, tx.id);
  assert.equal(await updateTransaction("tx-nope", { title: "x", totalAmount: 1, paidByUserId: A, groupId: g.id, transactionDate: today, participants: [{ userId: A, shareAmount: 1 }] }, A), false);
});

test("split-by-shares counts round-trip, and editing to a plain split clears them", async () => {
  const g = await createGroup("Flat", A, [B]);
  const tx = await createTransaction({
    title: "Groceries",
    totalAmount: 30,
    paidByUserId: A,
    groupId: g.id,
    transactionDate: today,
    participants: [{ userId: A, shareAmount: 20, shares: 2 }, { userId: B, shareAmount: 10, shares: 1 }],
  });

  const read = await getTransaction(tx.id);
  assert.deepEqual(read?.participants.map((p) => [p.user.id, p.shareAmount, p.shares]).sort(), [[A, 20, 2], [B, 10, 1]]);
  const listed = (await getTransactions({ userId: A, groupId: g.id })).find((t) => t.id === tx.id);
  assert.deepEqual(listed?.participants.map((p) => [p.user.id, p.shares]).sort(), [[A, 2], [B, 1]]);
  // Balances come from the dollar shares, not the counts.
  assert.equal(await netOf(g.id, B), -10);

  const ok = await updateTransaction(
    tx.id,
    { title: "Groceries", totalAmount: 30, paidByUserId: A, groupId: g.id, transactionDate: today, participants: [{ userId: A, shareAmount: 15 }, { userId: B, shareAmount: 15 }] },
    A
  );
  assert.equal(ok, true);
  const after = await getTransaction(tx.id);
  assert.deepEqual(after?.participants.map((p) => [p.user.id, p.shareAmount]).sort(), [[A, 15], [B, 15]]);
  assert.ok(after?.participants.every((p) => !("shares" in p)));
  const rows = await db.select().from(schema.participants).where(eq(schema.participants.transactionId, tx.id));
  assert.ok(rows.every((r) => r.shares === null));
});

test("invite preview lists member names (and nothing else about them)", async () => {
  const g = await createGroup("Flat", A, [B]);
  const invite = await createGroupInvite(g.id, A);
  const preview = await getInvitePreview(invite.token, C);
  assert.ok(preview);
  assert.equal(preview.invitedBy, "Ann Lee");
  assert.equal(preview.memberCount, 2);
  assert.deepEqual([...preview.memberNames].sort(), ["Ann Lee", "Ben"]);
  assert.equal(preview.alreadyMember, false);
  assert.equal(JSON.stringify(preview).includes("@test.invalid"), false);
});

test("activity feed resolves every name in a fixed number of queries", async (t) => {
  const flat = await createGroup("Flat", A, [B]);
  const trip = await createGroup("Trip", B, [A, C]);
  await createGroup("Private", B, [C]);
  await db.delete(schema.activities);
  for (let i = 0; i < 10; i++) {
    const groupId = i % 2 ? flat.id : trip.id;
    const tx = await createTransaction({ title: `Expense ${i}`, totalAmount: 10, paidByUserId: B, groupId, transactionDate: today, participants: [{ userId: A, shareAmount: 10 }] });
    await db.update(schema.activities).set({ createdAt: `2026-12-06 10:00:0${i}` }).where(eq(schema.activities.transactionId, tx.id));
  }
  await logActivity({ type: "settlement", userId: A, relatedUserId: C, groupId: trip.id, amount: 5 });
  await db.update(schema.activities).set({ createdAt: "2026-12-06 11:00:00" }).where(eq(schema.activities.type, "settlement"));

  const query = t.mock.method(client, "query");
  const feed = await getActivitiesForUser(A);
  assert.equal(query.mock.callCount(), 5); // memberships, rows, then users + groups + transactions

  assert.deepEqual(
    feed.map((a) => [a.userName, a.relatedUserName, a.groupName, a.transactionTitle]),
    [
      ["Ann Lee", "Cat", "Trip", null],
      ...[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((i) => ["Ben", null, i % 2 ? "Flat" : "Trip", `Expense ${i}`]),
    ]
  );
  assert.deepEqual(await getActivitiesForUser("u-stranger"), []);
});

const token = randomBytes(32).toString("hex");
function request(body: unknown, secret = token) {
  return new Request("https://example.invalid", {
    method: "POST", headers: { Authorization: "Bearer " + secret }, body: JSON.stringify(body),
  });
}
const undo = (batchId = "round-1") => reverse(request({}), { params: Promise.resolve({ batchId }) });
async function setupExternal() {
  process.env.OWL_PAYMENT_APPS = JSON.stringify([{
    appId: "itrePredict", botUserId: C, apiKeyHash: createHash("sha256").update(token).digest("hex"),
  }]);
  for (const [i, id] of [A, B, C].entries()) {
    await db.update(schema.users).set({ telegramId: String(i + 1) }).where(eq(schema.users.id, id));
  }
  const group = await createGroup("Test", A, [B, C]);
  return {
    groupId: group.id, batchId: "round-1", description: "Result",
    transactions: [
      { referenceId: "win", telegramUserId: "1", type: "CREDIT_USER", amountCents: 1201 },
      { referenceId: "loss", telegramUserId: "2", type: "DEBIT_USER", amountCents: 1201 },
    ],
  };
}

test("one app key works across groups only while the bot is active", async () => {
  const body = await setupExternal();
  assert.equal((await submit(request(body, "x".repeat(64)))).status, 401);
  assert.equal((await reverse(request({}, "bad"), { params: Promise.resolve({ batchId: body.batchId }) })).status, 401);
  assert.equal((await submit(request({ ...body, botUserId: A }))).status, 400);
  const second = await createGroup("Second", A, [B]);
  assert.equal((await submit(request({ ...body, groupId: second.id }))).status, 403);
  await addGroupMembers(second.id, [C], A);
  assert.equal((await submit(request(body))).status, 200);
  const next = { ...body, groupId: second.id, batchId: "round-2",
    transactions: body.transactions.map(r => ({ ...r, referenceId: r.referenceId + "-2" })) };
  assert.equal((await submit(request(next))).status, 200);
  await removeGroupMember(second.id, C, A);
  assert.equal((await submit(request(next))).status, 403);
  assert.equal((await undo("round-2")).status, 403);
  assert.equal((await undo()).status, 200);
  assert.equal(await netOf(second.id, A), 12.01);
});

test("invalid batches leave no transaction, activity or idempotency record", async () => {
  const body = await setupExternal();
  const before = await getActivitiesForUser(A);
  const [win, loss] = body.transactions;
  for (const [row, status] of [
    [{ ...loss, amountCents: 1200 }, 422],
    [{ ...loss, amountCents: 0.1 }, 400],
    [{ ...loss, referenceId: win.referenceId }, 422],
    [{ ...loss, telegramUserId: "3" }, 422],
    [{ ...loss, telegramUserId: "999" }, 422],
  ] as const) {
    assert.equal((await submit(request({ ...body, transactions: [win, row] }))).status, status);
  }
  assert.deepEqual(await db.select().from(schema.transactions), []);
  assert.deepEqual(await db.select().from(schema.externalBatches), []);
  assert.deepEqual(await getActivitiesForUser(A), before);
  assert.equal((await submit(request(body))).status, 200);
});

test("removed member, immutable payments, retries and soft reversal preserve the ordinary ledger", async () => {
  const body = await setupExternal();
  const id = body.groupId;
  await payment(id, A, B, 5);
  await removeGroupMember(id, B, A);
  const first = await (await submit(request(body))).json();
  assert.equal(first.data.status, "COMPLETED");
  assert.deepEqual(await (await submit(request(body))).json(), first);
  assert.equal((await submit(request({ ...body, description: "changed" }))).status, 409);
  assert.equal(await netOf(id, C), 0);
  assert.equal(await netOf(id, A), 17.01);
  assert.equal(await netOf(id, B), -17.01);
  assert.equal(await getGroupPage(id, B), undefined);
  const txId = first.data.transactions[0].transactionId;
  assert.equal(await deleteTransaction(txId), false);
  assert.equal(await updateTransaction(txId, { title: "Edit", groupId: id, transactionDate: today,
    paidByUserId: A, totalAmount: 1, participants: [{ userId: C, shareAmount: 1 }] }, A), false);
  assert.equal(await deleteGroup(id), "external_history");
  assert.equal((await undo("missing")).status, 404);
  const reversed = await (await undo()).json();
  assert.equal(reversed.data.status, "REVERSED");
  assert.deepEqual(await (await undo()).json(), reversed);
  assert.deepEqual(await (await submit(request(body))).json(), reversed);
  assert.equal((await submit(request({ ...body, batchId: "other" }))).status, 409);
  const rows = await db.select().from(schema.transactions);
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(r => r.isDeleted && r.externalBatchId).length, 2);
  assert.equal((await getActivitiesForUser(A)).filter(a => a.type === "payment_reversed").length, 2);
  assert.equal(await netOf(id, A), 5);
  assert.equal(await netOf(id, B), -5);
  assert.equal(await netOf(id, C), 0);
  assert.equal(await getTransaction(txId, A), undefined);
});

test("a failed reversal rolls back every write", async () => {
  const body = await setupExternal();
  assert.equal((await submit(request(body))).status, 200);
  // Simulate an inconsistent batch count after import. Reversal must fail closed.
  await db.update(schema.externalBatches).set({ entryCount: 3 });
  assert.equal((await undo()).status, 409);
  assert.equal((await db.select().from(schema.externalBatches))[0].reversedAt, null);
  assert.equal((await db.select().from(schema.transactions)).filter(r => r.isDeleted).length, 0);
  assert.equal(await netOf(body.groupId, A), 12.01);
});

test("app credentials isolate batches, references, bot access and reversals", async () => {
  const body = await setupExternal();
  const secret = randomBytes(32).toString("hex");
  const [predict] = JSON.parse(process.env.OWL_PAYMENT_APPS!);
  const other = { appId: "other", botUserId: "other-bot", apiKeyHash: createHash("sha256").update(secret).digest("hex") };
  process.env.OWL_PAYMENT_APPS = JSON.stringify([predict, other]);
  assert.equal((await submit(request(body))).status, 200);
  assert.equal((await submit(request(body, secret))).status, 403);
  await db.insert(schema.users).values({ id: other.botUserId, name: "Other", email: "other@test.invalid" });
  await addGroupMembers(body.groupId, [other.botUserId], A);
  const undoOther = () => reverse(request({}, secret), { params: Promise.resolve({ batchId: body.batchId }) });
  assert.equal((await undoOther()).status, 404);
  assert.equal((await submit(request(body, secret))).status, 200);
  assert.equal(await netOf(body.groupId, A), 24.02);
  assert.equal((await undoOther()).status, 200);
  assert.equal(await netOf(body.groupId, A), 12.01);
  assert.equal((await undo()).status, 200);
  assert.equal(await netOf(body.groupId, A), 0);
});

test("legacy settings work only when no registry is set, and ambiguous credentials fail closed", async () => {
  const body = await setupExternal();
  const [predict] = JSON.parse(process.env.OWL_PAYMENT_APPS!);
  process.env.OWL_ITREPREDICT_KEY_SHA256 = predict.apiKeyHash;
  process.env.OWL_ITREPREDICT_BOT_USER_ID = C;
  delete process.env.OWL_PAYMENT_APPS;
  assert.equal((await submit(request(body))).status, 200);
  const other = { appId: "other", botUserId: "other-bot", apiKeyHash: "a".repeat(64) };
  for (const config of ["[]", "", "broken", "[{}]", ...Object.keys(other).map(key =>
    JSON.stringify([predict, { ...other, [key]: predict[key] }]))]) {
    process.env.OWL_PAYMENT_APPS = config;
    assert.equal((await submit(request(body))).status, 401);
  }
  delete process.env.OWL_ITREPREDICT_KEY_SHA256;
  delete process.env.OWL_ITREPREDICT_BOT_USER_ID;
});

test("only an active admin can provision or restore a configured payment bot", async () => {
  const { groupId, ...rest } = await setupExternal();
  const appId = "itrePredict";
  const botUserId = "bot-itrepredict";
  const apiKeyHash = createHash("sha256").update(token).digest("hex");
  process.env.OWL_PAYMENT_APPS = JSON.stringify([{ appId, botUserId, apiKeyHash }]);
  const bots = async () => (await getGroupPage(groupId, A))?.paymentBots;
  const memberships = () => db.select().from(schema.groupMembers).where(eq(schema.groupMembers.userId, botUserId));
  assert.deepEqual(await bots(), [{ appId, status: "available" }]);
  assert.equal((await getGroupPage(groupId, B))?.paymentBots, undefined);
  assert.equal(await addPaymentBot(groupId, B, appId), "forbidden");
  assert.equal(await addPaymentBot(groupId, A, "unknown"), "unknown");
  assert.equal(await mayAddMembers(B, [A, botUserId]), false);
  assert.deepEqual(await db.select().from(schema.users).where(eq(schema.users.id, botUserId)), []);
  assert.equal(await addPaymentBot(groupId, A, appId), "added");
  const original = await memberships();
  assert.equal(original.length, 1);
  assert.equal(await addPaymentBot(groupId, A, appId), "added");
  assert.deepEqual(await memberships(), original);
  assert.deepEqual(await bots(), [{ appId, status: "active" }]);
  const page = await getGroupPage(groupId, A);
  assert.ok(page?.members.find(m => m.id === botUserId)?.isBot);
  assert.ok(!JSON.stringify(page).includes(apiKeyHash));
  assert.equal((await submit(request({ groupId, ...rest }))).status, 200);
  assert.equal(await removeGroupMember(groupId, botUserId, A), true);
  assert.equal((await undo()).status, 403);
  assert.deepEqual(await bots(), [{ appId, status: "removed" }]);
  assert.equal(await mayAddMembers(B, [botUserId]), false);
  assert.equal(await addPaymentBot(groupId, B, appId), "forbidden");
  assert.equal(await addPaymentBot(groupId, A, appId), "added");
  assert.deepEqual(await memberships(), original);
  assert.equal((await undo()).status, 200);
  const second = await createGroup("Another", B, [A]);
  assert.equal(await addPaymentBot(second.id, A, appId), "forbidden");
  assert.equal(await addPaymentBot(second.id, B, appId), "added");
  assert.equal((await memberships()).length, 2);
  process.env.OWL_PAYMENT_APPS = "[]";
  assert.equal(await mayAddMembers(A, [botUserId]), false);
  delete process.env.OWL_PAYMENT_APPS;
});

test("bot provisioning refuses an existing human account", async () => {
  const { id } = await createGroup("Test", A, []);
  process.env.OWL_PAYMENT_APPS = JSON.stringify([{ appId: "test", botUserId: B, apiKeyHash: "b".repeat(64) }]);
  assert.equal(await addPaymentBot(id, A, "test"), "conflict");
  assert.equal(await areGroupMembers(id, [B]), false);
  delete process.env.OWL_PAYMENT_APPS;
});

test("membership is scoped to the active integration bot and active Telegram member", async () => {
  const { groupId } = await setupExternal();
  const lookup = (id: string, query: string, secret = token) => checkMember(
    new Request("https://example.invalid/api/external/v1/groups/" + id + "/membership?" + query,
      { headers: { Authorization: "Bearer " + secret } }),
    { params: Promise.resolve({ groupId: id }) },
  );
  const query = "telegramUserId=2";
  const member = async (id: string, user: string, expected: boolean) => {
    const res = await lookup(id, "telegramUserId=" + user);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await res.json(), { success: true, data: { isMember: expected } });
  };
  assert.equal((await lookup(groupId, query, "x".repeat(64))).status, 401);
  assert.equal((await lookup("bad!", query)).status, 400);
  for (const invalid of ["", "telegramUserId=-1", "telegramUserId=1.5", query + "&" + query]) {
    assert.equal((await lookup(groupId, invalid)).status, 400);
  }
  await member(groupId, "2", true);
  await member(groupId, "3", false);
  await member(groupId, "999999999999", false);
  const other = await createGroup("Other", A, [C]);
  await member(other.id, "2", false);
  await removeGroupMember(groupId, B, A);
  await member(groupId, "2", false);
  await addGroupMembers(groupId, [B], A);
  await member(groupId, "2", true);
  await removeGroupMember(groupId, C, A);
  for (const id of [groupId, "missing"]) {
    const denied = await lookup(id, query);
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { success: false, errors: [{ code: "BOT_NOT_ACTIVE_IN_GROUP" }] });
  }
});
