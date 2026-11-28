import { eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import type { HubUser } from "./hub-session";

/** Hub membership proves identity, not permission to use Owl. An administrator
 * must explicitly link an invited user's existing Owl account by Telegram ID.
 * This lookup never provisions accounts or matches names/emails. Clearing the
 * link revokes Telegram access on the next request without deleting history.
 */
export async function resolveTelegramUser<T extends PgQueryResultHKT>(db: PgDatabase<T, typeof schema>, user: HubUser) {
  const telegramId = String(user.uid);
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.telegramId, telegramId));
  return existing ?? null;
}
