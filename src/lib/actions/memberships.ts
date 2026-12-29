import { and, eq, inArray, isNotNull, isNull, or, type AnyColumn } from "drizzle-orm";
import { getDb, schema, type Db } from "@/lib/db";
import { localTimestamp } from "@/lib/time";
import { v4 as uuid } from "uuid";

const members = schema.groupMembers;

export function activeGroups(userId: string, db: Db = getDb()) {
  return db.select({ groupId: members.groupId }).from(members)
    .where(and(eq(members.userId, userId), isNull(members.removedAt)));
}

// Personal ledgers may also contain legacy entries with no group.
export function visibleGroup(column: AnyColumn, userId: string, db: Db = getDb()) {
  return or(isNull(column), inArray(column, activeGroups(userId, db)));
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function activateMember(tx: Tx, groupId: string, userId: string, actorId: string, type: "member_joined" | "member_added") {
  const createdAt = localTimestamp();
  const changed = await tx.insert(members).values({
    id: `gm-${uuid()}`, groupId, userId, createdAt,
  }).onConflictDoUpdate({
    target: [members.groupId, members.userId],
    set: { removedAt: null },
    setWhere: isNotNull(members.removedAt),
  }).returning({ id: members.id });
  if (changed.length) {
    await tx.insert(schema.activities).values({
      id: `act-${uuid()}`, type, groupId, userId: actorId, createdAt,
      relatedUserId: type === "member_added" ? userId : null,
    });
  }
}

export async function removeGroupMember(groupId: string, userId: string, actorId: string) {
  if (actorId === userId) return false;
  return getDb().transaction(async (tx) => {
    const [owner] = await tx.select({ id: schema.groups.id }).from(schema.groups)
      .innerJoin(members, eq(members.groupId, schema.groups.id))
      .where(and(eq(schema.groups.id, groupId), eq(schema.groups.createdByUserId, actorId),
        eq(members.userId, actorId), isNull(members.removedAt))).for("update");
    if (!owner) return false;
    // Lock invites before memberships, matching the invite acceptance order.
    await tx.select({ token: schema.groupInvites.token }).from(schema.groupInvites)
      .where(eq(schema.groupInvites.groupId, groupId)).for("update");
    const createdAt = localTimestamp();
    const changed = await tx.update(members).set({ removedAt: createdAt })
      .where(and(eq(members.groupId, groupId), eq(members.userId, userId), isNull(members.removedAt)))
      .returning({ id: members.id });
    if (!changed.length) return false;
    await tx.delete(schema.groupInvites).where(eq(schema.groupInvites.groupId, groupId));
    await tx.insert(schema.activities).values({
      id: `act-${uuid()}`, type: "member_removed", groupId, userId: actorId, relatedUserId: userId, createdAt,
    });
    return true;
  });
}
