import { NextRequest, NextResponse } from "next/server";
import { deleteGroup, getGroupPage, renameGroup, areGroupMembers } from "@/lib/actions/groups";
import { getCurrentUser } from "@/lib/auth";
import { forbidden, unauthorized } from "@/lib/auth/guard";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { createTimer } from "@/lib/server-timing";
import { CODES, ERROR_MESSAGES, apiError, mapErrorMessage, type ApiErrorResponse } from "@/lib/constants";

// Backstop: a stalled query must surface as our error, not a 300s platform 504.
// Normal responses are well under a second; this only ever fires on a stall.
export const maxDuration = 20;

/**
 * GET /api/groups/[id]
 * Group detail: members, per-member net balances, pairwise nets vs. the
 * signed-in user, the minimal settle-up transfer plan, and the "most down
 * bad" ranking — all from one ledger fetch. Members only — non-members and
 * unknown ids both get 404 so group ids can't be probed.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const t = createTimer();
  try {
    const me = await t.time("auth", () => getCurrentUser());
    if (!me) return unauthorized();

    const { id } = await params;
    // Passing `t` splits the db bucket into its parallel legs
    // (db.group / db.members / db.txs / db.settlements).
    const page = await t.time("db", () => getGroupPage(id, me.id, t));
    if (!page || !page.members.some((m) => m.id === me.id)) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.GROUP_NOT_FOUND, CODES.GROUP_NOT_FOUND),
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: page, _timing: t.toJSON() },
      { headers: t.headers() }
    );
  } catch (err) {
    console.error("GET /api/groups/[id] error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/** The group row, if `userId` is its creator (the design's "Admin"). */
async function groupIfCreator(groupId: string, userId: string) {
  const group = (await getDb().select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  return group && group.createdByUserId === userId ? group : null;
}

/**
 * PATCH /api/groups/[id] — rename. Body: { name }. Any member may rename,
 * same as any member may add people.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();
    const { id } = await params;
    if (!(await areGroupMembers(id, [me.id]))) return forbidden();

    const body: { name?: unknown } = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 60) {
      return NextResponse.json<ApiErrorResponse>(
        apiError("Group name must be 1 to 60 characters.", CODES.MISSING_FIELDS),
        { status: 400 }
      );
    }
    await renameGroup(id, name);
    return NextResponse.json({ success: true, data: { id, name } });
  } catch (err) {
    console.error("PATCH /api/groups/[id] error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/groups/[id] — creator only, and only once everyone is square
 * (see deleteGroup). 409 while balances are open.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();
    const { id } = await params;
    if (!(await groupIfCreator(id, me.id))) return forbidden();

    const result = await deleteGroup(id);
    if (result === "external_history") {
      return NextResponse.json(apiError("Groups with external payment history cannot be deleted.", CODES.FORBIDDEN), { status: 409 });
    }
    if (result === "has_balances") {
      return NextResponse.json<ApiErrorResponse>(
        apiError("Everyone has to settle up before the group can be deleted.", CODES.OPEN_BALANCES),
        { status: 409 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/groups/[id] error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}
