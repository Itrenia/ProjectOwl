import { and, inArray, like } from "drizzle-orm";
import { schema } from "@/lib/db";
import { configuredBots } from "./payment-apps";
import { getDb } from "@/lib/db";
import { authMode } from "./mode";
import { canAddToGroup } from "./user-directory";

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string" && v.length > 0);
}

/**
 * Route-level wrapper around canAddToGroup. Mock mode is local dev only: its
 * user picker lists every seeded user and identity is a plain cookie, so the
 * connection rule would only get in the way of testing there.
 */
export async function mayAddMembers(actorId: string, userIds: string[]): Promise<boolean> {
  if (!userIds.length) return true;
  // Bots must always go through the admin-only endpoint, including restoration.
  if (configuredBots().some(bot => userIds.includes(bot.botUserId))) return false;
  const [bot] = await getDb().select({ id: schema.users.id }).from(schema.users)
    .where(and(inArray(schema.users.id, userIds), like(schema.users.email, "%@bots.invalid"))).limit(1);
  if (bot) return false;
  if (authMode() === "mock") return true;
  return canAddToGroup(getDb(), actorId, userIds);
}
