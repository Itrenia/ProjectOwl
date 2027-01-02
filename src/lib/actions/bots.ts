import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { configuredBots } from "@/lib/auth/payment-apps";
import { activateMember } from "./memberships";

export async function addPaymentBot(groupId: string, actorId: string, appId: string) {
  const { groups, groupMembers, users } = schema;
  return getDb().transaction(async tx => {
    const [admin] = await tx.select({ id: groups.id }).from(groups)
      .innerJoin(groupMembers, eq(groups.id, groupMembers.groupId))
      .where(and(eq(groups.id, groupId), eq(groups.createdByUserId, actorId),
        eq(groupMembers.userId, actorId), isNull(groupMembers.removedAt))).for("update");
    if (!admin) return "forbidden";
    const app = configuredBots().find(bot => bot.appId === appId);
    if (!app) return "unknown";
    // The browser supplies only the app name. Reuse a dedicated account across groups.
    const id = app.botUserId;
    await tx.insert(users).values({ id, name: appId, email: id + "@bots.invalid" }).onConflictDoNothing();
    const [bot] = await tx.select().from(users).where(eq(users.id, id)).for("share");
    if (!bot || bot.authId || bot.telegramId || !bot.email.endsWith("@bots.invalid")) return "conflict";
    await activateMember(tx, groupId, id, actorId, "member_added");
    return "added";
  });
}
