/**
 * Authorization rules for the people a signed-in user can touch: who they may
 * add to a group, who they may record a payment against, and how much of
 * another user's profile any response carries. Runs against an in-memory
 * PGlite with the real migrations, wired in through getDb()'s demo hook.
 *
 *   npm run test:authz
 */
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import fs from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { canAddToGroup, visibleUsers } from "../src/lib/auth/user-directory";
import { canRecordPayment, getPendingSettlements } from "../src/lib/actions/settlements";
import { addGroupMembers, createGroup, getGroupPage } from "../src/lib/actions/groups";
import { createTransaction, getTransaction } from "../src/lib/actions/transactions";
import { createGroupInvite, getInvitePreview } from "../src/lib/actions/invites";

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

const ME = "u-me";
const FRIEND = "u-friend";
const MATE = "u-mate";
const STRANGER = "u-stranger";
const PUBLIC_KEYS = ["avatarUrl", "id", "name"];

let shared: string;

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE activities, item_assignments, participants, transaction_payers, transaction_items, transactions, settlements, group_invites, group_members, groups, friendships, users CASCADE`);
  for (const id of [ME, FRIEND, MATE, STRANGER]) {
    await db.insert(schema.users).values({ id, name: id, email: `${id}@private.example`, telegramId: `tg-${id}` });
  }
  await db.insert(schema.friendships).values({ id: "f1", userId: ME, friendId: FRIEND });
  shared = (await createGroup("Shared", ME, [MATE])).id;
});

const keysOf = (u: object | undefined) => Object.keys(u ?? {}).sort();

test("canAddToGroup allows self, friends and groupmates", async () => {
  assert.equal(await canAddToGroup(db, ME, [ME, FRIEND, MATE]), true);
  assert.equal(await canAddToGroup(db, ME, []), true);
});

test("canAddToGroup rejects a stranger, even mixed in with allowed people", async () => {
  assert.equal(await canAddToGroup(db, ME, [STRANGER]), false);
  assert.equal(await canAddToGroup(db, ME, [FRIEND, STRANGER]), false);
});

test("canAddToGroup rejects ids that don't exist", async () => {
  assert.equal(await canAddToGroup(db, ME, ["u-missing"]), false);
});

test("friendship is one-way for adding: the friend can't add me unless they list me too", async () => {
  assert.equal(await canAddToGroup(db, FRIEND, [ME]), false);
});

test("canRecordPayment allows either party when both are in the group", async () => {
  assert.equal(await canRecordPayment(ME, ME, MATE, shared), true);
  assert.equal(await canRecordPayment(ME, MATE, ME, shared), true);
});

test("canRecordPayment rejects a counterparty outside the group", async () => {
  assert.equal(await canRecordPayment(ME, ME, STRANGER, shared), false);
  assert.equal(await canRecordPayment(ME, STRANGER, ME, shared), false);
});

test("canRecordPayment rejects a group the actor isn't in", async () => {
  const theirs = (await createGroup("Theirs", STRANGER, [FRIEND])).id;
  assert.equal(await canRecordPayment(ME, ME, FRIEND, theirs), false);
});

test("canRecordPayment rejects recording between two other people, or to yourself", async () => {
  const trio = (await createGroup("Trio", ME, [MATE, FRIEND])).id;
  assert.equal(await canRecordPayment(ME, MATE, FRIEND, trio), false);
  assert.equal(await canRecordPayment(ME, ME, ME, trio), false);
});

test("visibleUsers returns only id, name and avatar", async () => {
  const users = await visibleUsers(db, ME);
  assert.deepEqual(users.map((u) => u.id).sort(), [FRIEND, ME, MATE].sort());
  for (const u of users) assert.deepEqual(keysOf(u), PUBLIC_KEYS);
});

test("group page members and added members carry no email or telegram id", async () => {
  const page = await getGroupPage(shared, ME);
  for (const m of page!.members) assert.deepEqual(keysOf(m), PUBLIC_KEYS);
  for (const m of await addGroupMembers(shared, [FRIEND], ME)) assert.deepEqual(keysOf(m), PUBLIC_KEYS);
});

test("transaction payer and participants carry no email or telegram id", async () => {
  const tx = await createTransaction({
    title: "Dinner", totalAmount: 20, paidByUserId: ME, groupId: shared, transactionDate: "2026-12-11",
    participants: [{ userId: ME, shareAmount: 10 }, { userId: MATE, shareAmount: 10 }],
  });
  const full = await getTransaction(tx.id, ME);
  assert.deepEqual(keysOf(full!.paidByUser), PUBLIC_KEYS);
  for (const p of full!.participants) assert.deepEqual(keysOf(p.user), PUBLIC_KEYS);
  for (const p of full!.payers) assert.deepEqual(keysOf(p.user), PUBLIC_KEYS);
});

test("settlement parties carry no email or telegram id", async () => {
  await db.insert(schema.settlements).values({ id: "s1", fromUserId: MATE, toUserId: ME, amount: 5, groupId: shared });
  const pending = await getPendingSettlements(ME);
  assert.equal(pending.length, 1);
  for (const s of pending) {
    assert.deepEqual(keysOf(s.fromUser), PUBLIC_KEYS);
    assert.deepEqual(keysOf(s.toUser), PUBLIC_KEYS);
  }
});

test("invite preview shown to a non-member doesn't leak the creator's email", async () => {
  const invite = await createGroupInvite(shared, ME);
  const preview = await getInvitePreview(invite.token, STRANGER);
  assert.ok(preview);
  assert.ok(!JSON.stringify(preview).includes("@private.example"));
  assert.ok(!JSON.stringify(preview).includes("tg-"));
});
