import "server-only";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { HUB_SESSION_COOKIE, HUB_SESSION_MAX_AGE, verifyHubSession } from "./hub-session";
import { OWL_TELEGRAM_COOKIE, readTelegramSession } from "./telegram-oidc";
import { resolveTelegramUser } from "./telegram-user";

export async function resolveViaTelegram() {
  const cookieStore = await cookies();
  const standalone = await readTelegramSession(cookieStore.get(OWL_TELEGRAM_COOKIE)?.value);
  if (standalone) return resolveTelegramUser(getDb(), standalone);
  // No Hub configured is a supported standalone deployment, not an error.
  if (!process.env.ITRENIA_HUB_ORIGIN) return null;
  const { user, renewedToken } = await verifyHubSession(
    cookieStore.get(HUB_SESSION_COOKIE)?.value,
    process.env.ITRENIA_HUB_ORIGIN,
  );
  if (renewedToken !== undefined) {
    cookieStore.set(HUB_SESSION_COOKIE, renewedToken, {
      httpOnly: true, secure: true, sameSite: "lax", path: "/",
      maxAge: renewedToken ? HUB_SESSION_MAX_AGE : 0,
    });
  }
  return user ? resolveTelegramUser(getDb(), user) : null;
}
