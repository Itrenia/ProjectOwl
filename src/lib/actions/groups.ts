import { getDb, schema } from "@/lib/db";
import { publicUserColumns, type PublicUser } from "@/lib/db/public-user";
import { eq, and, inArray, desc, asc } from "drizzle-orm";
import { v4 as uuid } from "uuid";
import { localTimestamp } from "@/lib/time";
import { logActivity } from "./activities";
import { computeNetBalances, minimizeTransfers, pairwiseFor, type SimpleTransaction, type Transfer } from "@/lib/simplify";
import type { ServerTimer } from "@/lib/server-timing";

export type Group = typeof schema.groups.$inferSelect;

/** Palette for group avatar circles (mock uses red/blue/yellow). */
export const GROUP_COLORS = ["#f87171", "#60a5fa", "#fbbf24", "#34d399", "#a78bfa", "#f472b6"];

export interface GroupSummary extends Group {
  members: PublicUser[];
  /** Current user's net position inside this group (positive = owed money). */
  yourNet: number;
  transactionCount: number;
  /** True when the group has history but the current user's net is ~zero. */
  isSettled: boolean;
  /** Every member's net in this group, biggest creditor first. Derived from
   * the same nets as yourNet — costs no extra queries. The homepage's hero
   * rank + leaderboard read this, so no per-group follow-up fetch. */
  memberBalances: MemberBalance[];
}

export interface MemberBalance {
  user: PublicUser;
  /** Positive = gets back money, negative = owes money. */
  net: number;
}

export interface GroupDetail extends Group {
  members: PublicUser[];
  memberBalances: MemberBalance[];
  /** Pairwise nets vs. the current user (positive = they owe you). */
  yourPairwise: { user: PublicUser; amount: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Run fn under the request's phase timer when one is threaded in. */
const timed = <T>(t: ServerTimer | undefined, name: string, fn: () => Promise<T>) =>
  t ? t.time(name, fn) : fn();

/** All member user-ids of a group. */
export async function getGroupMemberIds(groupId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ userId: schema.groupMembers.userId })
    .from(schema.groupMembers)
    .where(eq(schema.groupMembers.groupId, groupId));
  return rows.map((r) => r.userId);
}

/** True when every given user is a member of the group. */
export async function areGroupMembers(groupId: string, userIds: string[]): Promise<boolean> {
  const members = new Set(await getGroupMemberIds(groupId));
  return userIds.every((id) => members.has(id));
}

async function getMembers(groupId: string): Promise<PublicUser[]> {
  return getDb()
    .select(publicUserColumns)
    .from(schema.users)
    .innerJoin(schema.groupMembers, eq(schema.groupMembers.userId, schema.users.id))
    .where(eq(schema.groupMembers.groupId, groupId));
}

/**
 * Group transactions as SimpleTransactions (payer + participant shares).
 * Two round trips total: all transactions, then all their participants in
 * one IN query (previously one query per transaction — the dominant cost of
 * every balance-reading page on a remote database).
 */
async function getGroupSimpleTransactions(groupId: string): Promise<SimpleTransaction[]> {
  const db = getDb();
  const txs = await db
    .select({ id: schema.transactions.id, paidBy: schema.transactions.paidByUserId })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.groupId, groupId), eq(schema.transactions.isDeleted, false)));
  if (txs.length === 0) return [];

  const txIds = txs.map((t) => t.id);
  const [parts, payerRows] = await Promise.all([
    db
      .select({
        transactionId: schema.participants.transactionId,
        userId: schema.participants.userId,
        shareAmount: schema.participants.shareAmount,
      })
      .from(schema.participants)
      .where(inArray(schema.participants.transactionId, txIds)),
    db
      .select({
        transactionId: schema.transactionPayers.transactionId,
        userId: schema.transactionPayers.userId,
        amountPaid: schema.transactionPayers.amountPaid,
      })
      .from(schema.transactionPayers)
      .where(inArray(schema.transactionPayers.transactionId, txIds)),
  ]);

  const byTx = new Map<string, { userId: string; shareAmount: number }[]>();
  for (const p of parts) {
    const list = byTx.get(p.transactionId) ?? [];
    list.push({ userId: p.userId, shareAmount: p.shareAmount });
    byTx.set(p.transactionId, list);
  }

  const payersByTx = new Map<string, { userId: string; amountPaid: number }[]>();
  for (const q of payerRows) {
    const list = payersByTx.get(q.transactionId) ?? [];
    list.push({ userId: q.userId, amountPaid: q.amountPaid });
    payersByTx.set(q.transactionId, list);
  }

  // `payers` stays undefined for a transaction with no rows — computeNetBalances
  // then falls back to "paidBy covered the whole total", the pre-multi-payer
  // meaning.
  return txs.map((tx) => ({
    paidBy: tx.paidBy,
    payers: payersByTx.get(tx.id),
    participants: byTx.get(tx.id) ?? [],
  }));
}

type PaidSettlement = typeof schema.settlements.$inferSelect;

/** All PAID settlements of a group. */
async function getPaidSettlements(groupId: string): Promise<PaidSettlement[]> {
  return getDb()
    .select()
    .from(schema.settlements)
    .where(and(eq(schema.settlements.groupId, groupId), eq(schema.settlements.settledAt, "PAID")));
}

/**
 * Pure fold of a group's raw data into per-member nets — callers fetch the
 * (members, transactions, settlements) trio once, in parallel, and reuse it.
 */
function computeMemberNets(
  members: PublicUser[],
  txs: SimpleTransaction[],
  settlements: PaidSettlement[]
): MemberBalance[] {
  const net = new Map<string, number>();
  for (const m of members) net.set(m.id, 0);
  for (const b of computeNetBalances(txs)) {
    net.set(b.userId, (net.get(b.userId) ?? 0) + b.amount);
  }

  // A paid settlement reduces the payer's debt and the recipient's credit.
  for (const s of settlements) {
    net.set(s.fromUserId, (net.get(s.fromUserId) ?? 0) + s.amount);
    net.set(s.toUserId, (net.get(s.toUserId) ?? 0) - s.amount);
  }

  const byId = new Map(members.map((m) => [m.id, m]));
  return [...net.entries()]
    .filter(([userId]) => byId.has(userId))
    .map(([userId, amount]) => ({ user: byId.get(userId)!, net: round2(amount) }))
    .sort((a, b) => b.net - a.net);
}

/**
 * The (members, transactions, PAID settlements) trio, fetched in parallel.
 * Pass a timer to record each leg separately (they overlap — the marks are
 * per-query wall times, not additive). Only single-ledger callers should
 * thread one in; getGroupsForUser fetches many ledgers concurrently.
 */
async function getGroupLedger(groupId: string, t?: ServerTimer) {
  const [members, txs, settlements] = await Promise.all([
    timed(t, "db.members", () => getMembers(groupId)),
    timed(t, "db.txs", () => getGroupSimpleTransactions(groupId)),
    timed(t, "db.settlements", () => getPaidSettlements(groupId)),
  ]);
  return { members, txs, settlements };
}

/**
 * Net position of every group member, from the group's transactions and
 * settled payments. Positive = gets back money, negative = owes money.
 */
export async function getGroupNetBalances(groupId: string): Promise<MemberBalance[]> {
  const { members, txs, settlements } = await getGroupLedger(groupId);
  return computeMemberNets(members, txs, settlements);
}

/** Debtors only (net < 0), biggest debtor first — the "most down bad" list. */
const downBadFromNets = (nets: MemberBalance[]) =>
  nets.filter((b) => b.net < -0.005).sort((a, b) => a.net - b.net);

/** Transfer plan from already-computed nets (pure). */
function planFromNets(members: PublicUser[], nets: MemberBalance[]): (Transfer & { fromUser: PublicUser; toUser: PublicUser })[] {
  const transfers = minimizeTransfers(nets.map((b) => ({ userId: b.user.id, amount: b.net })));
  const byId = new Map(members.map((m) => [m.id, m]));
  return transfers
    .filter((t) => byId.has(t.from) && byId.has(t.to))
    .map((t) => ({ ...t, fromUser: byId.get(t.from)!, toUser: byId.get(t.to)! }));
}

/** Minimum-transfer settlement plan within one group (settlements included). */
export async function getGroupTransferPlan(groupId: string): Promise<(Transfer & { fromUser: PublicUser; toUser: PublicUser })[]> {
  const { members, txs, settlements } = await getGroupLedger(groupId);
  return planFromNets(members, computeMemberNets(members, txs, settlements));
}

/** All groups a user belongs to, with members and the user's net position. */
export async function getGroupsForUser(userId: string): Promise<GroupSummary[]> {
  const db = getDb();
  const memberships = await db
    .select({ groupId: schema.groupMembers.groupId })
    .from(schema.groupMembers)
    .where(eq(schema.groupMembers.userId, userId));
  if (memberships.length === 0) return [];

  const groups = await db
    .select()
    .from(schema.groups)
    .where(inArray(schema.groups.id, memberships.map((m) => m.groupId)))
    .orderBy(asc(schema.groups.displayOrder));

  // All groups in parallel; each group's ledger is one parallel trio and
  // doubles as members list + transaction count (no extra queries).
  return Promise.all(
    groups.map(async (g): Promise<GroupSummary> => {
      const { members, txs, settlements } = await getGroupLedger(g.id);
      const nets = computeMemberNets(members, txs, settlements);
      const yourNet = nets.find((b) => b.user.id === userId)?.net ?? 0;
      return {
        ...g,
        members,
        yourNet,
        transactionCount: txs.length,
        isSettled: txs.length > 0 && Math.abs(yourNet) < 0.005,
        memberBalances: nets,
      };
    })
  );
}

export interface GroupPage extends GroupDetail {
  transferPlan: (Transfer & { fromUser: PublicUser; toUser: PublicUser })[];
  /** Members who owe the most in this group, biggest debtor first. */
  downBadRanking: MemberBalance[];
}

/**
 * Everything the group page needs, from a single
 * parallel ledger fetch: detail, member balances, pairwise nets vs. the
 * viewer, transfer plan, and down-bad ranking. Previously the route
 * assembled this from three actions that each re-fetched the same ledger.
 * Undefined = no such group. Membership is NOT checked here — callers
 * decide (the route 404s non-members via `members`).
 */
export async function getGroupPage(groupId: string, currentUserId: string, t?: ServerTimer): Promise<GroupPage | undefined> {
  const db = getDb();
  const [groupRows, { members, txs, settlements }] = await Promise.all([
    timed(t, "db.group", () => db.select().from(schema.groups).where(eq(schema.groups.id, groupId))),
    getGroupLedger(groupId, t),
  ]);
  const group = groupRows[0];
  if (!group) return undefined;

  const memberBalances = computeMemberNets(members, txs, settlements);

  // Pairwise nets vs. the current user: who owes you / you owe within the group.
  // Shared with getBalance via pairwiseFor — this was a separate copy that
  // still keyed on tx.paidBy alone, so a multi-payer bill showed a creditor
  // as a debtor here while memberBalances (right below it) said otherwise.
  const pairwise = pairwiseFor(txs, currentUserId);
  for (const s of settlements) {
    if (s.toUserId === currentUserId) {
      pairwise.set(s.fromUserId, (pairwise.get(s.fromUserId) ?? 0) - s.amount);
    } else if (s.fromUserId === currentUserId) {
      pairwise.set(s.toUserId, (pairwise.get(s.toUserId) ?? 0) + s.amount);
    }
  }
  const byId = new Map(members.map((m) => [m.id, m]));
  const yourPairwise = [...pairwise.entries()]
    .filter(([id, amt]) => byId.has(id) && Math.abs(amt) > 0.005)
    .map(([id, amt]) => ({ user: byId.get(id)!, amount: round2(amt) }))
    .sort((a, b) => b.amount - a.amount);

  return {
    ...group,
    members,
    memberBalances,
    yourPairwise,
    transferPlan: planFromNets(members, memberBalances),
    downBadRanking: downBadFromNets(memberBalances),
  };
}

/** Create a group with its initial members (creator always included). */
export async function createGroup(name: string, createdByUserId: string, memberIds: string[], color?: string): Promise<Group> {
  const db = getDb();
  const id = `group-${uuid().slice(0, 8)}`;
  const allMembers = [...new Set([createdByUserId, ...memberIds])];
  const chosenColor =
    color ?? GROUP_COLORS[Math.floor(Math.random() * GROUP_COLORS.length)];

  // Get the next display_order value
  const maxOrderResult = await db
    .select({ maxOrder: schema.groups.displayOrder })
    .from(schema.groups)
    .orderBy(desc(schema.groups.displayOrder))
    .limit(1);
  const nextOrder = (maxOrderResult[0]?.maxOrder ?? -1) + 1;

  await db.transaction(async (tx) => {
    await tx.insert(schema.groups).values({
      id,
      name,
      color: chosenColor,
      createdByUserId,
      createdAt: localTimestamp(),
      displayOrder: nextOrder,
    });
    for (const userId of allMembers) {
      await tx.insert(schema.groupMembers).values({
        id: `gm-${uuid().slice(0, 8)}`,
        groupId: id,
        userId,
        createdAt: localTimestamp(),
      });
    }
  });

  await logActivity({ type: "group_created", userId: createdByUserId, groupId: id });
  for (const userId of allMembers) {
    if (userId === createdByUserId) continue;
    await logActivity({ type: "member_added", userId: createdByUserId, relatedUserId: userId, groupId: id });
  }

  return (await db.select().from(schema.groups).where(eq(schema.groups.id, id)))[0]!;
}

/** Add users to a group (already-present members are skipped). */
export async function addGroupMembers(groupId: string, userIds: string[], actorId: string): Promise<PublicUser[]> {
  const db = getDb();
  const existing = new Set(await getGroupMemberIds(groupId));
  const toAdd = [...new Set(userIds)].filter((id) => !existing.has(id));

  for (const userId of toAdd) {
    await db.insert(schema.groupMembers).values({
      id: `gm-${uuid().slice(0, 8)}`,
      groupId,
      userId,
      createdAt: localTimestamp(),
    });
    await logActivity({ type: "member_added", userId: actorId, relatedUserId: userId, groupId });
  }

  return getMembers(groupId);
}

/** Reorder groups for a user. Takes an array of group IDs in the desired order. */
export async function reorderGroupsForUser(userId: string, groupIds: string[]): Promise<void> {
  const db = getDb();
  // Verify all groups belong to the user
  const memberships = await db
    .select({ groupId: schema.groupMembers.groupId })
    .from(schema.groupMembers)
    .where(eq(schema.groupMembers.userId, userId));
  const userGroupIds = new Set(memberships.map((m) => m.groupId));

  // Validate that all provided group IDs belong to the user
  for (const groupId of groupIds) {
    if (!userGroupIds.has(groupId)) {
      throw new Error(`Group ${groupId} does not belong to user ${userId}`);
    }
  }

  // Update display_order for each group
  await db.transaction(async (tx) => {
    for (let i = 0; i < groupIds.length; i++) {
      await tx
        .update(schema.groups)
        .set({ displayOrder: i })
        .where(eq(schema.groups.id, groupIds[i]));
    }
  });
}

/** Rename a group. Returns false when no such group exists. */
export async function renameGroup(groupId: string, name: string): Promise<boolean> {
  const updated = await getDb()
    .update(schema.groups)
    .set({ name })
    .where(eq(schema.groups.id, groupId))
    .returning({ id: schema.groups.id });
  return updated.length > 0;
}

export type RemoveMemberResult = "removed" | "not_member" | "has_balance" | "is_creator";

/**
 * Remove someone from a group — only once they're square in it.
 *
 * Group nets are computed over current members only (computeMemberNets), so
 * dropping someone who still owes or is owed would make the remaining nets
 * stop summing to zero: that debt would vanish from everyone's view. At zero
 * their past expenses still net out for everyone else, so history can stay.
 * The creator can't be removed: they're the group's admin.
 */
export async function removeGroupMember(groupId: string, userId: string): Promise<RemoveMemberResult> {
  const db = getDb();
  const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!group) return "not_member";
  if (group.createdByUserId === userId) return "is_creator";
  const nets = await getGroupNetBalances(groupId);
  const mine = nets.find((n) => n.user.id === userId);
  if (!mine) return "not_member";
  if (Math.abs(mine.net) >= 0.005) return "has_balance";
  await db
    .delete(schema.groupMembers)
    .where(and(eq(schema.groupMembers.groupId, groupId), eq(schema.groupMembers.userId, userId)));
  return "removed";
}

export type DeleteGroupResult = "deleted" | "not_found" | "has_balances";

/**
 * Delete a group and its ledger — only when everyone in it is square.
 *
 * A settled group contributes exactly zero to every member's overall
 * balance, so removing its rows changes nobody's numbers anywhere else. An
 * open group can't be deleted: that would silently wipe real debts.
 */
export async function deleteGroup(groupId: string): Promise<DeleteGroupResult> {
  const db = getDb();
  const group = (await db.select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  if (!group) return "not_found";
  const nets = await getGroupNetBalances(groupId);
  if (nets.some((n) => Math.abs(n.net) >= 0.005)) return "has_balances";

  await db.transaction(async (tx) => {
    // Activities reference transactions without a cascade, so they go first.
    await tx.delete(schema.activities).where(eq(schema.activities.groupId, groupId));
    await tx.delete(schema.settlements).where(eq(schema.settlements.groupId, groupId));
    // Items, payers, participants and assignments cascade from transactions.
    await tx.delete(schema.transactions).where(eq(schema.transactions.groupId, groupId));
    // Members and invites cascade from the group.
    await tx.delete(schema.groups).where(eq(schema.groups.id, groupId));
  });
  return "deleted";
}
