/**
 * Multi-currency (#141): formatting, conversion to the base currency, the
 * API's currency step, and a PGlite round trip through the real actions
 * (foreign expense in, base-currency balances out, originals back for edit).
 *
 *   npm run test:currency
 */
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import fs from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import {
  apportionCents, convertToBase, formatMoney, inOriginalCurrency, prepareCurrency,
} from "../src/lib/currency";
import { createGroup, getGroupNetBalances } from "../src/lib/actions/groups";
import { createTransaction, getTransaction, updateTransaction } from "../src/lib/actions/transactions";

const cents = (n: number) => Math.round(n * 100);
const sumCents = (xs: number[]) => xs.reduce((a, b) => a + cents(b), 0);

// ── Pure ──────────────────────────────────────────────────────────────

test("formatMoney keeps SGD as a bare $ and labels everything else", () => {
  assert.equal(formatMoney(1234.5), "$1,234.50");
  assert.equal(formatMoney(-12), "$12.00");
  assert.equal(formatMoney(1200, "JPY"), "JP¥1,200");
  assert.equal(formatMoney(12.3, "USD"), "US$12.30");
  assert.equal(formatMoney(150000, "IDR"), "IDR\u00a0150,000");
});

test("apportionCents always adds up exactly", () => {
  for (const total of [1, 99, 100, 1001, 98765]) {
    for (const w of [[1, 1, 1], [1, 2, 3, 4], [0.5, 0.25, 0.25], [7], [3333, 3333, 3334]]) {
      const parts = apportionCents(total, w);
      assert.equal(parts.reduce((a, b) => a + b, 0), total, `${total} ${w}`);
      assert.ok(parts.every((p) => Number.isInteger(p) && p >= 0));
    }
  }
  assert.deepEqual(apportionCents(100, [0, 0]), [100, 0]);
});

test("convertToBase: paid and owed both sum to the converted total, to the cent", () => {
  // ¥10,000 split 3 ways (3333/3333/3334) at 0.0087: S$87.00.
  const r = convertToBase({
    totalAmount: 10000, paidByUserId: "a",
    participants: [{ userId: "a", shareAmount: 3333 }, { userId: "b", shareAmount: 3333 }, { userId: "c", shareAmount: 3334 }],
  }, 0.0087);
  assert.equal(r.totalAmount, 87);
  assert.equal(sumCents(r.participants.map((p) => p.shareAmount)), 8700);
  assert.deepEqual(r.payers, [{ userId: "a", amountPaid: 87, originalAmountPaid: 10000 }]);
  assert.deepEqual(r.participants.map((p) => p.originalShareAmount), [3333, 3333, 3334]);
});

test("convertToBase conserves across random multi-payer splits", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 2000; n++) {
    const people = 1 + Math.floor(rnd() * 6);
    const shareCents = Array.from({ length: people }, () => Math.floor(rnd() * 50000));
    const total = shareCents.reduce((a, b) => a + b, 0) / 100 || 0.01;
    if (shareCents.every((c): boolean => c === 0)) shareCents[0] = 1;
    const paidSplit = apportionCents(Math.round(total * 100), [rnd() + 0.01, rnd() + 0.01]);
    const rate = [0.0087, 0.3, 1.35, 0.000085, 0.039, 17.5][n % 6];
    const r = convertToBase({
      totalAmount: total, paidByUserId: "p0",
      payers: paidSplit.map((c, i) => ({ userId: `p${i}`, amountPaid: c / 100 })),
      participants: shareCents.map((c, i) => ({ userId: `u${i}`, shareAmount: c / 100 })),
    }, rate);
    const t = cents(r.totalAmount);
    assert.equal(sumCents(r.participants.map((p) => p.shareAmount)), t);
    assert.equal(sumCents(r.payers.map((p) => p.amountPaid)), t);
  }
});

test("prepareCurrency strips client-sent originals on a base-currency body", () => {
  const r = prepareCurrency({
    totalAmount: 10, paidByUserId: "a", originalAmount: 999,
    participants: [{ userId: "a", shareAmount: 10, originalShareAmount: 999 }],
  });
  assert.ok(r.ok);
  assert.equal(r.body.originalAmount, undefined);
  assert.equal(r.body.participants[0].originalShareAmount, undefined);
});

test("prepareCurrency refuses unknown currencies, missing rates and foreign payments", () => {
  const base = { totalAmount: 10, paidByUserId: "a", participants: [{ userId: "b", shareAmount: 10 }] };
  assert.equal(prepareCurrency({ ...base, currency: "XYZ", exchangeRate: 1 }).ok, false);
  assert.equal(prepareCurrency({ ...base, currency: "JPY" }).ok, false);
  assert.equal(prepareCurrency({ ...base, currency: "JPY", exchangeRate: -1 }).ok, false);
  assert.equal(prepareCurrency({ ...base, currency: "JPY", exchangeRate: Infinity }).ok, false);
  assert.equal(prepareCurrency({ ...base, type: "payment", currency: "JPY", exchangeRate: 0.0087 }).ok, false);
  // 50 IDR is under a cent.
  assert.equal(prepareCurrency({ ...base, totalAmount: 50, participants: [{ userId: "b", shareAmount: 50 }], currency: "IDR", exchangeRate: 0.000085 }).ok, false);
  assert.equal(prepareCurrency({ ...base, currency: "SGD", exchangeRate: 5 }).ok, true);
});

// ── PGlite round trip ────────────────────────────────────────────────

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
  for (const [id, name] of [[A, "Ann"], [B, "Ben"], [C, "Cat"]]) {
    await db.insert(schema.users).values({ id, name, email: `${id}@test.invalid` });
  }
});

const yen = (groupId: string, rate = 0.0087) => {
  const r = prepareCurrency({
    title: "Ramen", totalAmount: 10000, paidByUserId: A, groupId, transactionDate: "2026-12-19",
    currency: "JPY", exchangeRate: rate,
    participants: [{ userId: A, shareAmount: 3333 }, { userId: B, shareAmount: 3333 }, { userId: C, shareAmount: 3334 }],
  });
  assert.ok(r.ok);
  return r.body;
};

test("a yen expense lands in base-currency balances that net to zero", async () => {
  const g = await createGroup("Tokyo", A, [B, C]);
  await createTransaction(yen(g.id));
  const nets = await getGroupNetBalances(g.id);
  const net = (id: string) => nets.find((n) => n.user.id === id)!.net;
  assert.equal(sumCents(nets.map((n) => n.net)), 0);
  assert.equal(cents(net(A)), 8700 - cents(yen(g.id).participants[0].shareAmount));
  assert.ok(Math.abs(net(B) + 29) < 0.02, `Ben owes about S$29, got ${net(B)}`);
});

test("getTransaction returns the originals, and inOriginalCurrency restores them for editing", async () => {
  const g = await createGroup("Tokyo", A, [B, C]);
  const created = await createTransaction(yen(g.id));
  const tx = (await getTransaction(created.id, A))!;
  assert.equal(tx.currency, "JPY");
  assert.equal(tx.originalAmount, 10000);
  assert.equal(tx.exchangeRate, 0.0087);
  assert.equal(tx.totalAmount, 87);
  const local = inOriginalCurrency(tx);
  assert.equal(local.totalAmount, 10000);
  assert.deepEqual(local.participants.map((p) => p.shareAmount).sort(), [3333, 3333, 3334]);
  assert.deepEqual(local.payers.map((p) => p.amountPaid), [10000]);
});

test("editing back to the base currency clears the currency columns", async () => {
  const g = await createGroup("Tokyo", A, [B, C]);
  const created = await createTransaction(yen(g.id));
  const back = prepareCurrency({
    title: "Ramen", totalAmount: 90, paidByUserId: A, groupId: g.id, transactionDate: "2026-12-19",
    participants: [{ userId: A, shareAmount: 30 }, { userId: B, shareAmount: 30 }, { userId: C, shareAmount: 30 }],
  });
  assert.ok(back.ok);
  assert.equal(await updateTransaction(created.id, back.body, A), true);
  const tx = (await getTransaction(created.id, A))!;
  assert.equal(tx.currency, null);
  assert.equal(tx.originalAmount, null);
  assert.equal(tx.totalAmount, 90);
  assert.ok(tx.participants.every((p) => p.originalShareAmount === undefined));
});
