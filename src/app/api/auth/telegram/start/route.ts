import { NextRequest, NextResponse } from "next/server";
import { authMode } from "@/lib/auth/mode";
import { appPath } from "@/lib/app-path";
import { owlAccessMode } from "@/lib/auth/access-mode";
import { LOGIN_SECONDS, OWL_LOGIN_COOKIE, startTelegramLogin, telegramConfig, telegramCookieOptions, telegramReturnTo } from "@/lib/auth/telegram-oidc";

export async function GET(request: NextRequest) {
  if (authMode() !== "telegram") return new NextResponse(null, { status: 404 });
  const next = request.nextUrl.searchParams.get("next");
  try {
    const privateMode = owlAccessMode() === "private";
    // Retain legacy Hub-only deployments, but private mode requires Hub even
    // when the standalone credentials are still configured for later use.
    const hubOnly = !process.env.TELEGRAM_CLIENT_ID && !process.env.TELEGRAM_CLIENT_SECRET &&
      process.env.ITRENIA_HUB_ORIGIN && process.env.NEXT_PUBLIC_BASE_PATH;
    if (privateMode || hubOnly) {
      const origin = process.env.APP_ORIGIN;
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH;
      const hubOrigin = process.env.ITRENIA_HUB_ORIGIN;
      if (!origin || !origin.startsWith("https://") || new URL(origin).origin !== origin ||
          basePath !== "/projectowl" || !hubOrigin || !hubOrigin.startsWith("https://") ||
          new URL(hubOrigin).origin !== hubOrigin || hubOrigin === origin) {
        throw new Error("Hub login requires the public origin, Owl prefix and direct Hub origin");
      }
      const url = new URL("/auth/login", origin);
      url.searchParams.set("return_to", telegramReturnTo(next, basePath));
      return NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
    }
    const { url, transaction } = await startTelegramLogin(telegramConfig(), next);
    const response = NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(OWL_LOGIN_COOKIE, transaction, { ...telegramCookieOptions, maxAge: LOGIN_SECONDS });
    return response;
  } catch {
    return NextResponse.redirect(new URL(`${appPath("/")}?auth_error=configuration`, request.url), { headers: { "Cache-Control": "no-store" } });
  }
}
