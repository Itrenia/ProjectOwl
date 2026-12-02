import { and, eq, inArray, or } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";

/** Public registration must not grant access to the entire user directory. */
export async function visibleUsers<T extends PgQueryResultHKT>(
  db: PgDatabase<T, typeof schema>, userId: string, requestedId?: string | null,
) {
  const myGroups = db.select({ id: schema.groupMembers.groupId }).from(schema.groupMembers)
    .where(eq(schema.groupMembers.userId, userId));
  const groupmates = db.select({ id: schema.groupMembers.userId }).from(schema.groupMembers)
    .where(inArray(schema.groupMembers.groupId, myGroups));
  const friends = db.select({ id: schema.friendships.friendId }).from(schema.friendships)
    .where(eq(schema.friendships.userId, userId));
  return db.select().from(schema.users).where(and(
    or(eq(schema.users.id, userId), inArray(schema.users.id, groupmates), inArray(schema.users.id, friends)),
    requestedId ? eq(schema.users.id, requestedId) : undefined,
  ));
}
