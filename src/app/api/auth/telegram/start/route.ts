import { NextRequest, NextResponse } from "next/server";
import { authMode } from "@/lib/auth/mode";
import { appPath } from "@/lib/app-path";
import { LOGIN_SECONDS, OWL_LOGIN_COOKIE, startTelegramLogin, telegramConfig, telegramCookieOptions, telegramReturnTo } from "@/lib/auth/telegram-oidc";

export async function GET(request: NextRequest) {
  if (authMode() !== "telegram") return new NextResponse(null, { status: 404 });
  const next = request.nextUrl.searchParams.get("next");
  // Preserve Hub-only deployments; standalone login is optional there.
  if (!process.env.TELEGRAM_CLIENT_ID && !process.env.TELEGRAM_CLIENT_SECRET &&
      process.env.ITRENIA_HUB_ORIGIN && process.env.NEXT_PUBLIC_BASE_PATH) {
    const url = new URL("/auth/login", process.env.APP_ORIGIN || request.url);
    url.searchParams.set("return_to", telegramReturnTo(next, process.env.NEXT_PUBLIC_BASE_PATH));
    return NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const { url, transaction } = await startTelegramLogin(telegramConfig(), next);
    const response = NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(OWL_LOGIN_COOKIE, transaction, { ...telegramCookieOptions, maxAge: LOGIN_SECONDS });
    return response;
  } catch {
    return NextResponse.redirect(new URL(`${appPath("/")}?auth_error=configuration`, request.url), { headers: { "Cache-Control": "no-store" } });
  }
}
