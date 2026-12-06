import { v4 as uuid } from "uuid";
import { getDb, schema } from "./index";

/**
 * Seed data for `npm run demo`: the people, groups and expenses used in the
 * Penpot design, so the demo reads like the mockups.
 *
 * Writes rows directly (like seed.ts) so dates can sit in the past and the
 * activity feed has a believable history. Balances are never stored — every
 * figure on screen is still computed live from these rows.
 */

const USERS = [
  { id: "user-you", name: "Jonathan", email: "jonathan@demo.itresplit.app" },
  { id: "user-sam", name: "Sam", email: "sam@demo.itresplit.app" },
  { id: "user-priya", name: "Priya", email: "priya@demo.itresplit.app" },
  { id: "user-leo", name: "Leo", email: "leo@demo.itresplit.app" },
  { id: "user-maya", name: "Maya", email: "maya@demo.itresplit.app" },
  { id: "user-noah", name: "Noah", email: "noah@demo.itresplit.app" },
  { id: "user-mum", name: "Mum", email: "mum@demo.itresplit.app" },
  { id: "user-dad", name: "Dad", email: "dad@demo.itresplit.app" },
];

const pad = (x: number) => String(x).padStart(2, "0");
const stamp = (daysAgo: number, hour: number) => {
  const d = new Date(Date.now() - 86400000 * daysAgo);
  d.setHours(hour, 0, 0, 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00:00`;
};
const day = (daysAgo: number) => stamp(daysAgo, 12).slice(0, 10);
const id = (prefix: string) => `${prefix}-${uuid().slice(0, 12)}`;

type Split = Record<string, number>;

export async function seedDemo(): Promise<void> {
  const db = getDb();
  if ((await db.select().from(schema.users)).length > 0) return;

  for (const u of USERS) await db.insert(schema.users).values({ ...u, avatarUrl: null });

  const activity = (v: Omit<typeof schema.activities.$inferInsert, "id">) =>
    db.insert(schema.activities).values({ id: id("act"), ...v });

  const group = async (gid: string, name: string, color: string, members: string[], daysAgo: number, order: number) => {
    await db.insert(schema.groups).values({
      id: gid, name, color, createdByUserId: "user-you", createdAt: stamp(daysAgo, 9), displayOrder: order,
    });
    for (const userId of members) {
      await db.insert(schema.groupMembers).values({ id: id("gm"), groupId: gid, userId, createdAt: stamp(daysAgo, 9) });
    }
    await activity({ type: "group_created", userId: "user-you", groupId: gid, createdAt: stamp(daysAgo, 9) });
  };

  const expense = async (o: {
    groupId: string; title: string; paidBy: string; daysAgo: number; hour?: number; split: Split;
    items?: { name: string; quantity: number; price: number; who: Split }[];
  }) => {
    const txId = id("tx");
    const total = Math.round(Object.values(o.split).reduce((a, b) => a + b, 0) * 100) / 100;
    const created = stamp(o.daysAgo, o.hour ?? 18);
    await db.insert(schema.transactions).values({
      id: txId, title: o.title, totalAmount: total, paidByUserId: o.paidBy, groupId: o.groupId,
      transactionDate: day(o.daysAgo), createdAt: created, updatedAt: created,
    });
    await db.insert(schema.transactionPayers).values({ id: id("tp"), transactionId: txId, userId: o.paidBy, amountPaid: total });
    for (const [userId, shareAmount] of Object.entries(o.split)) {
      await db.insert(schema.participants).values({ id: id("p"), transactionId: txId, userId, shareAmount });
    }
    for (const item of o.items ?? []) {
      const itemId = id("item");
      await db.insert(schema.transactionItems).values({
        id: itemId, transactionId: txId, name: item.name, quantity: item.quantity, price: item.price,
      });
      for (const [userId, shareAmount] of Object.entries(item.who)) {
        await db.insert(schema.itemAssignments).values({ id: id("ia"), itemId, userId, shareAmount });
      }
    }
    await activity({ type: "transaction", userId: o.paidBy, groupId: o.groupId, transactionId: txId, amount: total, createdAt: created });
  };

  const paid = async (groupId: string, from: string, to: string, amount: number, daysAgo: number) => {
    await db.insert(schema.settlements).values({
      id: id("set"), fromUserId: from, toUserId: to, groupId, amount, settledAt: "PAID", createdAt: stamp(daysAgo, 20),
    });
    await activity({ type: "settlement", userId: from, relatedUserId: to, groupId, amount, createdAt: stamp(daysAgo, 20) });
  };

  const Y = "user-you", S = "user-sam", P = "user-priya", L = "user-leo";
  const M = "user-maya", N = "user-noah", MUM = "user-mum", DAD = "user-dad";
  const even = (total: number, ids: string[]): Split => {
    const each = Math.floor((total / ids.length) * 100) / 100;
    const out: Split = Object.fromEntries(ids.map((u) => [u, each]));
    out[ids[ids.length - 1]] = Math.round((total - each * (ids.length - 1)) * 100) / 100;
    return out;
  };

  // ── Roommates ─────────────────────────────────────────────────────
  await group("group-roommates", "Roommates", "#D0BEA3", [Y, S, P, L], 60, 0);
  const room = [Y, S, P, L];
  await expense({
    groupId: "group-roommates", title: "Cleaning supplies", paidBy: Y, daysAgo: 29,
    split: { [Y]: 16, [S]: 16, [P]: 16, [L]: 16 },
    items: [
      { name: "Dish soap", quantity: 2, price: 16, who: { [Y]: 8, [S]: 8 } },
      { name: "Sponges", quantity: 4, price: 8, who: { [P]: 4, [L]: 4 } },
      { name: "Bin liners", quantity: 1, price: 20, who: { [Y]: 5, [S]: 5, [P]: 5, [L]: 5 } },
      { name: "Floor cleaner", quantity: 1, price: 12, who: { [P]: 6, [L]: 6 } },
      { name: "Glass spray", quantity: 1, price: 4, who: { [Y]: 2, [S]: 2 } },
    ],
    // Items come to $60; the other $4 is tax less discount, which the
    // receipt allocation spreads across everyone's shares.
  });
  await expense({ groupId: "group-roommates", title: "New sofa", paidBy: S, daysAgo: 22, split: even(480, room) });
  await expense({ groupId: "group-roommates", title: "Water bill", paidBy: P, daysAgo: 15, split: even(60, room) });
  await expense({ groupId: "group-roommates", title: "Pizza night", paidBy: L, daysAgo: 8, split: even(63, [S, P, L]) });
  await expense({ groupId: "group-roommates", title: "Electricity", paidBy: P, daysAgo: 5, split: even(140, room) });
  await expense({ groupId: "group-roommates", title: "Internet", paidBy: S, daysAgo: 4, split: even(80, room) });
  await expense({ groupId: "group-roommates", title: "Groceries", paidBy: Y, daysAgo: 2, hour: 10, split: even(96, room) });
  // Earlier pay-backs, chosen so the group lands on the design's balances:
  // You -86, Leo -12, Sam +62, Priya +36 (You pay Sam 62 and Priya 24, Leo
  // pays Priya 12).
  await paid("group-roommates", L, S, 176, 12);
  await paid("group-roommates", P, S, 71, 10);
  await paid("group-roommates", P, Y, 16, 1);

  // ── Weekend Trip ──────────────────────────────────────────────────
  await group("group-weekend", "Weekend Trip", "#BAC8E0", [Y, M, N, S, P, L], 20, 1);
  await activity({ type: "member_joined", userId: M, groupId: "group-weekend", createdAt: stamp(0, 8) });
  await expense({ groupId: "group-weekend", title: "Ski rental", paidBy: Y, daysAgo: 3, split: even(210, [Y, M, N]) });
  await expense({ groupId: "group-weekend", title: "Dinner at the lodge", paidBy: N, daysAgo: 3, hour: 21, split: even(46.5, [Y, M, N]) });

  // ── Family ────────────────────────────────────────────────────────
  await group("group-family", "Family", "#8F917C", [Y, MUM, DAD], 40, 2);
  await expense({ groupId: "group-family", title: "Sunday lunch", paidBy: MUM, daysAgo: 6, split: even(55.5, [Y, MUM, DAD]) });

  // ── Ski Cabin: everyone has settled, so it sits in Closed Groups ───
  await group("group-ski", "Ski Cabin", "#EBDBD3", [Y, S, P], 120, 3);
  await expense({ groupId: "group-ski", title: "Cabin booking", paidBy: Y, daysAgo: 100, split: even(300, [Y, S, P]) });
  await paid("group-ski", S, Y, 100, 90);
  await paid("group-ski", P, Y, 100, 90);
}
