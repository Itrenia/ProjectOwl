import { NextRequest, NextResponse } from "next/server";
import { authMode } from "@/lib/auth/mode";
import { appPath } from "@/lib/app-path";
import { getDb } from "@/lib/db";
import { resolveTelegramUser } from "@/lib/auth/telegram-user";
import { completeTelegramLogin, createTelegramSession, OWL_LOGIN_COOKIE, OWL_TELEGRAM_COOKIE, OWL_SESSION_SECONDS, telegramConfig, telegramCookieOptions } from "@/lib/auth/telegram-oidc";

export async function GET(request: NextRequest) {
  if (authMode() !== "telegram") return new NextResponse(null, { status: 404 });
  let response: NextResponse;
  try {
    const config = telegramConfig();
    const { user, returnTo } = await completeTelegramLogin(config, request.nextUrl.searchParams, request.cookies.get(OWL_LOGIN_COOKIE)?.value);
    // Telegram proves identity. Only an explicitly linked Owl account grants access.
    const account = await resolveTelegramUser(getDb(), user);
    response = NextResponse.redirect(new URL(account ? returnTo : `${appPath("/")}?auth_error=not_invited`, config.origin));
    response.cookies.set(OWL_TELEGRAM_COOKIE, account ? await createTelegramSession(user, config) : "", {
      ...telegramCookieOptions, maxAge: account ? OWL_SESSION_SECONDS : 0,
    });
  } catch {
    response = NextResponse.redirect(new URL(`${appPath("/")}?auth_error=telegram`, request.url));
  }
  response.cookies.set(OWL_LOGIN_COOKIE, "", { ...telegramCookieOptions, maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
