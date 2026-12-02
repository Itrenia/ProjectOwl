import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import type { HubUser } from "./hub-session";

/** Called only after Telegram OIDC or a signed session has verified identity.
 * Reuse explicitly linked accounts to preserve their history; otherwise create
 * a separate account. Names and emails never establish account ownership.
 */
export async function resolveTelegramUser<T extends PgQueryResultHKT>(db: PgDatabase<T, typeof schema>, user: HubUser) {
  const telegramId = String(user.uid);
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.telegramId, telegramId));
  if (existing) return existing;

  const id = `user-${randomUUID()}`;
  // Telegram supplies no verified email. Use a non-deliverable unique value
  // for the existing NOT NULL schema, never a guessed address or linking key.
  const [created] = await db.insert(schema.users).values({
    id, name: user.name, email: `${id}@telegram.invalid`,
    avatarUrl: user.photo ?? null, telegramId,
  }).onConflictDoNothing({ target: schema.users.telegramId }).returning();
  if (created) return created;

  // Parallel first requests (including Hub SSO) must resolve the same account.
  const [concurrent] = await db.select().from(schema.users).where(eq(schema.users.telegramId, telegramId));
  if (!concurrent) throw new Error("Could not create Telegram account");
  return concurrent;
}
