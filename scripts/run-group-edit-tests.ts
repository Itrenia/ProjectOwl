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
import { getBalance } from "../src/lib/actions/balances";
import { getGroupSettlementPlan } from "../src/lib/actions/settlements";
import { addGroupMembers, getGroupsForUser, getGroupPage, areGroupMembers, createGroup, deleteGroup, getGroupNetBalances, removeGroupMember, renameGroup } from "../src/lib/actions/groups";
import { createTransaction, getTransaction, getTransactions, updateTransaction } from "../src/lib/actions/transactions";
import { acceptGroupInvite, createGroupInvite, getInvitePreview } from "../src/lib/actions/invites";
import { getActivitiesForUser, logActivity } from "../src/lib/actions/activities";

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
