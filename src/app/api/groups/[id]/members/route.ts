import { NextRequest, NextResponse } from "next/server";
import { addGroupMembers, areGroupMembers, removeGroupMember } from "@/lib/actions/groups";
import { getCurrentUser } from "@/lib/auth";
import { isStringArray, mayAddMembers } from "@/lib/auth/member-guard";
import { unauthorized, forbidden } from "@/lib/auth/guard";
import { CODES, apiError, mapErrorMessage, type ApiErrorResponse } from "@/lib/constants";

// Backstop: a stalled query must surface as our error, not a 300s platform 504.
// Normal responses are well under a second; this only ever fires on a stall.
export const maxDuration = 20;

/**
 * POST /api/groups/[id]/members
 * Add users to a group. Body: { userIds: string[] }. The signed-in user must
 * already be a member, and may only add people they are connected to (friends
 * or groupmates). Anyone else joins through an invite link, which is their own
 * consent. There is deliberately no lookup by email: it let any member probe
 * which addresses have accounts and pull strangers into a group.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();

    const { id } = await params;
    const body: { userIds?: unknown } = await request.json();

    if (!(await areGroupMembers(id, [me.id]))) {
      return forbidden();
    }

    const userIds = body.userIds;
    if (!isStringArray(userIds) || userIds.length === 0) {
      return NextResponse.json<ApiErrorResponse>(
        apiError("userIds is required", CODES.MISSING_FIELDS),
        { status: 400 }
      );
    }

    if (!(await mayAddMembers(me.id, userIds))) {
      return forbidden();
    }

    const members = await addGroupMembers(id, userIds, me.id);
    return NextResponse.json({ success: true, data: members });
  } catch (err) {
    console.error("POST /api/groups/[id]/members error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/groups/[id]/members?userId=…
 * Creator only. Historical balances stay in the group.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();
    const { id } = await params;
    const userId = new URL(request.url).searchParams.get("userId");
    if (!userId) {
      return NextResponse.json<ApiErrorResponse>(apiError("userId is required", CODES.MISSING_FIELDS), { status: 400 });
    }

    if (!(await removeGroupMember(id, userId, me.id))) return forbidden();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/groups/[id]/members error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}
