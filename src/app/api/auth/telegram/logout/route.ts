import { NextResponse } from "next/server";
import { authMode } from "@/lib/auth/mode";
import { OWL_LOGIN_COOKIE, OWL_TELEGRAM_COOKIE, telegramCookieOptions } from "@/lib/auth/telegram-oidc";
import { HUB_SESSION_COOKIE } from "@/lib/auth/hub-session";

export async function POST(request: Request) {
  if (authMode() !== "telegram") return new NextResponse(null, { status: 404 });
  // Browser fetch sends Origin; reject cross-origin sign-out requests.
  const origin = request.headers.get("origin");
  let sameOrigin = false;
  if (origin) {
    try {
      // Next may reconstruct request.url with an internal host behind a proxy.
      // Prefer the configured public origin; Hub-only deployments use Host.
      sameOrigin = process.env.APP_ORIGIN
        ? origin === process.env.APP_ORIGIN
        : new URL(origin).origin === origin && new URL(origin).host === request.headers.get("host");
    } catch { /* malformed Origin is denied */ }
  }
  if (!sameOrigin) return new NextResponse(null, { status: 403 });
  const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  for (const name of [OWL_TELEGRAM_COOKIE, OWL_LOGIN_COOKIE]) {
    response.cookies.set(name, "", { ...telegramCookieOptions, maxAge: 0 });
  }
  if (process.env.ITRENIA_HUB_ORIGIN) {
    response.cookies.set(HUB_SESSION_COOKIE, "", { ...telegramCookieOptions, maxAge: 0 });
  }
  return response;
}
