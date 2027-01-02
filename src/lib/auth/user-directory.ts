import { notLike } from "drizzle-orm";
import { isNull, and, eq, inArray, or } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { publicUserColumns, type PublicUser } from "@/lib/db/public-user";

/** Self, friends and groupmates: the people `userId` is already connected to. */
function connectedTo<T extends PgQueryResultHKT>(db: PgDatabase<T, typeof schema>, userId: string) {
  const myGroups = db.select({ id: schema.groupMembers.groupId }).from(schema.groupMembers)
    .where(and(eq(schema.groupMembers.userId, userId), isNull(schema.groupMembers.removedAt)));
  const groupmates = db.select({ id: schema.groupMembers.userId }).from(schema.groupMembers)
    .where(inArray(schema.groupMembers.groupId, myGroups));
  const friends = db.select({ id: schema.friendships.friendId }).from(schema.friendships)
    .where(eq(schema.friendships.userId, userId));
  return or(eq(schema.users.id, userId), inArray(schema.users.id, groupmates), inArray(schema.users.id, friends));
}

/** Public registration must not grant access to the entire user directory. */
export async function visibleUsers<T extends PgQueryResultHKT>(
  db: PgDatabase<T, typeof schema>, userId: string, requestedId?: string | null,
): Promise<PublicUser[]> {
  return db.select(publicUserColumns).from(schema.users).where(and(
    connectedTo(db, userId),
    notLike(schema.users.email, "%@bots.invalid"),
    requestedId ? eq(schema.users.id, requestedId) : undefined,
  ));
}

/**
 * May `userId` put every one of `candidateIds` into a group? Only people they
 * are already connected to; everyone else must join through an invite link,
 * which is their own consent.
 */
export async function canAddToGroup<T extends PgQueryResultHKT>(
  db: PgDatabase<T, typeof schema>, userId: string, candidateIds: string[],
): Promise<boolean> {
  const wanted = [...new Set(candidateIds)];
  if (wanted.length === 0) return true;
  const allowed = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(connectedTo(db, userId), inArray(schema.users.id, wanted)));
  return allowed.length === wanted.length;
}
