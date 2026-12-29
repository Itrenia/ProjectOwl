import { NextRequest, NextResponse } from "next/server";
import { getBalance } from "@/lib/actions/balances";
import { getCurrentUser } from "@/lib/auth";
import { areGroupMembers } from "@/lib/actions/groups";
import { unauthorized, forbidden } from "@/lib/auth/guard";
import { createTimer } from "@/lib/server-timing";
import { CODES, apiError, mapErrorMessage, type ApiErrorResponse } from "@/lib/constants";

// Backstop: a stalled query must surface as our error, not a 300s platform 504.
// Normal responses are well under a second; this only ever fires on a stall.
export const maxDuration = 20;

/**
 * GET /api/balances[?groupId=yyy]
 * Balance summary for the signed-in user — overall, or scoped to one group.
 * Identity comes from the session — any client-sent userId param is ignored.
 */
export async function GET(request: NextRequest) {
  const t = createTimer();
  try {
    const me = await t.time("auth", () => getCurrentUser());
    if (!me) return unauthorized();

    const { searchParams } = new URL(request.url);
    const groupId = searchParams.get("groupId") || undefined;
    if (groupId && !(await areGroupMembers(groupId, [me.id]))) return forbidden();
    const balance = await t.time("db", () => getBalance(me.id, undefined, groupId));
    return NextResponse.json(
      { success: true, data: balance, _timing: t.toJSON() },
      { headers: t.headers() }
    );
  } catch (err) {
    console.error("GET /api/balances error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}
