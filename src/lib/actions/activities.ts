import { getDb, schema } from "@/lib/db";
import { activeGroups } from "./memberships";
import { eq, desc, inArray } from "drizzle-orm";
import { v4 as uuid } from "uuid";
import { localTimestamp } from "@/lib/time";

export type ActivityType =
  | "transaction"
  | "payment"
  | "settlement"
  | "group_created"
  | "member_removed"
  | "member_added"
  | "member_joined" // joined on their own via an invite link
  | "transaction_edited"
  | "payment_reversed"
  | "transaction_deleted";

export interface ActivityWithDetails {
  id: string;
  type: ActivityType;
  userId: string;
  userName: string;
  relatedUserId: string | null;
  relatedUserName: string | null;
  amount: number | null;
  groupId: string;
  groupName: string;
  transactionId: string | null;
  transactionTitle: string | null;
  reversed?: boolean;
  createdAt: string;
}

export interface LogActivityInput {
  type: ActivityType;
  userId: string; // the actor
  groupId: string;
  relatedUserId?: string;
  amount?: number;
  transactionId?: string;
}

/** Record one activity in a group's feed. */
export async function logActivity(input: LogActivityInput): Promise<void> {
  await getDb().insert(schema.activities).values({
    id: `act-${uuid().slice(0, 12)}`,
    type: input.type,
    userId: input.userId,
    relatedUserId: input.relatedUserId ?? null,
    amount: input.amount ?? null,
    groupId: input.groupId,
    transactionId: input.transactionId ?? null,
    createdAt: localTimestamp(),
  });
}

/** Activities across every group the user belongs to, newest first. */
export async function getActivitiesForUser(userId: string, limit = 50): Promise<ActivityWithDetails[]> {
  const db = getDb();

  const memberships = await activeGroups(userId, db);
  const groupIds = memberships.map((m) => m.groupId);
  if (groupIds.length === 0) return [];

  const rows = await db
    .select()
    .from(schema.activities)
    .where(inArray(schema.activities.groupId, groupIds))
    .orderBy(desc(schema.activities.createdAt))
    .limit(limit);

  if (rows.length === 0) return [];

  // Resolve every name in one parallel batch, however long the feed is.
  const present = (id: string | null): id is string => id !== null;
  const userIds = [...new Set(rows.flatMap((a) => [a.userId, a.relatedUserId]).filter(present))];
  const feedGroupIds = [...new Set(rows.map((a) => a.groupId))];
  const txIds = [...new Set(rows.map((a) => a.transactionId).filter(present))];

  const [users, groups, transactions] = await Promise.all([
    db.select({ id: schema.users.id, name: schema.users.name })
      .from(schema.users).where(inArray(schema.users.id, userIds)),
    db.select({ id: schema.groups.id, name: schema.groups.name })
      .from(schema.groups).where(inArray(schema.groups.id, feedGroupIds)),
    txIds.length > 0
      ? db.select({ id: schema.transactions.id, title: schema.transactions.title, deleted: schema.transactions.isDeleted, batch: schema.transactions.externalBatchId })
          .from(schema.transactions).where(inArray(schema.transactions.id, txIds))
      : [],
  ]);
  const userNames = new Map(users.map((u) => [u.id, u.name]));
  const groupNames = new Map(groups.map((g) => [g.id, g.name]));
  const reversed = new Set(transactions.filter(t => t.deleted && t.batch).map(t => t.id));
  const txTitles = new Map(transactions.map((t) => [t.id, t.title]));

  return rows.map((a) => ({
    id: a.id,
    type: a.type as ActivityType,
    userId: a.userId,
    userName: userNames.get(a.userId) ?? "Unknown",
    relatedUserId: a.relatedUserId,
    relatedUserName: a.relatedUserId ? userNames.get(a.relatedUserId) ?? "Unknown" : null,
    amount: a.amount,
    groupId: a.groupId,
    groupName: groupNames.get(a.groupId) ?? "Unknown group",
    transactionId: a.transactionId,
    reversed: !!a.transactionId && reversed.has(a.transactionId),
    transactionTitle: a.transactionId ? txTitles.get(a.transactionId) ?? null : null,
    createdAt: a.createdAt,
  }));
}
