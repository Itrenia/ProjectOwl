import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createTimer } from "@/lib/server-timing";
import { CODES, apiError, mapErrorMessage, type ApiErrorResponse } from "@/lib/constants";

// Backstop: a stalled query must surface as our error, not a 300s platform 504.
// Normal responses are well under a second; this only ever fires on a stall.
export const maxDuration = 20;

/**
 * GET /api/auth/me
 * The server-verified current user, or data: null when signed out.
 * (200 with null — not 401 — so the client shell can branch to the login
 * screen without treating it as an error.)
 */
export async function GET() {
  const t = createTimer();
  try {
    const user = await t.time("auth", () => getCurrentUser());
    return NextResponse.json(
      { success: true, data: user, _timing: t.toJSON() },
      { headers: { ...t.headers(), "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("GET /api/auth/me error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
