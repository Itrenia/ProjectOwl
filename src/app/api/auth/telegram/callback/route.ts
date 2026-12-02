import { NextRequest, NextResponse } from "next/server";
import { authMode } from "@/lib/auth/mode";
import { appPath } from "@/lib/app-path";
import { owlAccessMode } from "@/lib/auth/access-mode";
import { getDb } from "@/lib/db";
import { resolveTelegramUser } from "@/lib/auth/telegram-user";
import { completeTelegramLogin, createTelegramSession, OWL_LOGIN_COOKIE, OWL_TELEGRAM_COOKIE, OWL_SESSION_SECONDS, telegramConfig, telegramCookieOptions } from "@/lib/auth/telegram-oidc";

export async function GET(request: NextRequest) {
  if (authMode() !== "telegram") return new NextResponse(null, { status: 404 });
  let response: NextResponse;
  try {
    if (owlAccessMode() === "private") {
      // An in-flight public login must not create an account/session after
      // switching modes. The user must start again through Hub membership checks.
      response = new NextResponse("Project Owl is private. Sign in through Itrenia Hub.", { status: 403 });
      response.cookies.set(OWL_LOGIN_COOKIE, "", { ...telegramCookieOptions, maxAge: 0 });
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    const config = telegramConfig();
    const { user, returnTo } = await completeTelegramLogin(config, request.nextUrl.searchParams, request.cookies.get(OWL_LOGIN_COOKIE)?.value);
    await resolveTelegramUser(getDb(), user);
    response = NextResponse.redirect(new URL(returnTo, config.origin));
    response.cookies.set(OWL_TELEGRAM_COOKIE, await createTelegramSession(user, config), {
      ...telegramCookieOptions, maxAge: OWL_SESSION_SECONDS,
    });
  } catch {
    response = NextResponse.redirect(new URL(`${appPath("/")}?auth_error=telegram`, request.url));
  }
  response.cookies.set(OWL_LOGIN_COOKIE, "", { ...telegramCookieOptions, maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
