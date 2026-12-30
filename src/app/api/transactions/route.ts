import { NextRequest, NextResponse } from "next/server";
import { createTransaction, getTransactions, getTransaction, deleteTransaction, updateTransaction } from "@/lib/actions/transactions";
import { logActivity } from "@/lib/actions/activities";
import type { CreateTransactionInput } from "@/lib/actions/transactions";
import { areGroupMembers } from "@/lib/actions/groups";
import { getCurrentUser } from "@/lib/auth";
import { unauthorized, forbidden } from "@/lib/auth/guard";
import { createTimer } from "@/lib/server-timing";
import { CODES, ERROR_MESSAGES, apiError, mapErrorMessage, type ApiErrorResponse } from "@/lib/constants";
import { debugEndpointsEnabled } from "@/lib/debug-guard";
import { transactionAmountsValid, clampLimit } from "@/lib/security";
import { prepareCurrency } from "@/lib/currency";

// Backstop: a stalled query must surface as our error, not a 300s platform 504.
// Normal responses are well under a second; this only ever fires on a stall.
export const maxDuration = 20;

/**
 * Every rule a transaction body must pass, shared by create (POST) and edit
 * (PUT). Returns the error response to send, or null when the body is valid.
 */
async function validateTransactionBody(body: CreateTransactionInput, meId: string): Promise<NextResponse<ApiErrorResponse> | null> {
  if (!body.title || !body.totalAmount || !body.paidByUserId || !body.transactionDate) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(ERROR_MESSAGES.TX_MISSING_FIELDS, CODES.MISSING_FIELDS),
      { status: 400 }
    );
  }

  if (!body.participants || body.participants.length === 0) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(ERROR_MESSAGES.TX_NO_PARTICIPANTS, CODES.NO_PARTICIPANTS),
      { status: 400 }
    );
  }

  // A payment is a direct user→user transfer, so it has exactly one payer by
  // definition — splitting "I paid you back" across contributors is meaningless.
  if (body.type === "payment" && body.payers && body.payers.length > 1) {
    return NextResponse.json<ApiErrorResponse>(
      apiError("A payment can only have one payer.", CODES.INVALID_PAYMENT),
      { status: 400 }
    );
  }

  // Contributions must add up to the bill, the same way shares must — and
  // critically, must reconcile with the shares themselves. Net balance is
  // sum(paid) - sum(share), so any gap between those two sums is money that
  // can never settle: the creditor sits permanently a cent up and the group
  // never reads as square. Checking each against totalAmount independently
  // permitted a 2c gap.
  if (body.payers && body.payers.length > 0) {
    const contributed = body.payers.reduce((sum, p) => sum + p.amountPaid, 0);
    const shareSum = body.participants.reduce((sum, p) => sum + p.shareAmount, 0);
    if (Math.abs(contributed - body.totalAmount) > 0.01) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(
          `Payers add up to $${contributed.toFixed(2)} but the total is $${body.totalAmount.toFixed(2)}.`,
          CODES.SPLIT_MISMATCH
        ),
        { status: 400 }
      );
    }
    if (Math.abs(contributed - shareSum) > 0.005) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(
          `What people paid ($${contributed.toFixed(2)}) must match what they owe ($${shareSum.toFixed(2)}).`,
          CODES.SPLIT_MISMATCH
        ),
        { status: 400 }
      );
    }
  }

  // A payment is a direct user→user transfer: exactly one recipient, not the payer.
  if (body.type === "payment") {
    if (body.participants.length !== 1) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.PAYMENT_ONE_RECIPIENT, CODES.INVALID_PAYMENT),
        { status: 400 }
      );
    }
    if (body.participants[0].userId === body.paidByUserId) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.PAYMENT_SELF, CODES.INVALID_PAYMENT),
        { status: 400 }
      );
    }
  }

  // Transactions must occur within a group…
  if (!body.groupId) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(ERROR_MESSAGES.GROUP_REQUIRED, CODES.MISSING_GROUP),
      { status: 400 }
    );
  }

  // …and everyone involved (payer + participants + the signed-in creator)
  // must be a group member. Identity is server-verified, so this check is a
  // real boundary now, not a spoofable one.
  const involved = [
    ...new Set([
      meId,
      body.paidByUserId,
      ...(body.payers ?? []).map((p) => p.userId),
      ...body.participants.map((p) => p.userId),
    ]),
  ];
  if (!(await areGroupMembers(body.groupId, involved))) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(ERROR_MESSAGES.NOT_GROUP_MEMBER, CODES.NOT_GROUP_MEMBER),
      { status: 400 }
    );
  }

  // Validate: all money fields are real, finite, non-negative numbers.
  // Without this a negative total + negative shares still passes the
  // split-sum check below and silently corrupts everyone's balances.
  if (!transactionAmountsValid(body)) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(ERROR_MESSAGES.INVALID_AMOUNT, CODES.INVALID_AMOUNT),
      { status: 400 }
    );
  }

  // Share counts (split by shares) are descriptive only — shareAmount stays
  // the source of truth — but they must be all-or-nothing and sane, and a
  // payment never has them.
  if (body.participants.some((p) => p.shares !== undefined && p.shares !== null)) {
    const sharesValid =
      body.type !== "payment" &&
      body.participants.every(
        (p) => Number.isInteger(p.shares) && (p.shares as number) >= 1 && (p.shares as number) <= 1000
      );
    if (!sharesValid) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(
          body.type === "payment"
            ? "A payment can't be split by shares."
            : "Share counts must be whole numbers from 1 to 1000.",
          body.type === "payment" ? CODES.INVALID_PAYMENT : CODES.SPLIT_MISMATCH
        ),
        { status: 400 }
      );
    }
  }

  // Validate: sum of participant shares must equal the transaction total
  const assignedTotal = body.participants.reduce((sum, p) => sum + p.shareAmount, 0);
  if (Math.abs(assignedTotal - body.totalAmount) > 0.01) {
    return NextResponse.json<ApiErrorResponse>(
      apiError(
        ERROR_MESSAGES.TX_SPLIT_MISMATCH(assignedTotal.toFixed(2), body.totalAmount.toFixed(2)),
        CODES.SPLIT_MISMATCH
      ),
      { status: 400 }
    );
  }

  // Validate: ensure all items have non-empty names
  if (body.items && body.items.some(item => !item.name || item.name.trim() === '')) {
    return NextResponse.json<ApiErrorResponse>(
      apiError("All items must have non-empty names", CODES.MISSING_FIELDS),
      { status: 400 }
    );
  }

  return null;
}

/** `prepareCurrency` (see src/lib/currency.ts) as a route response. */
function applyCurrency(body: CreateTransactionInput): CreateTransactionInput | NextResponse<ApiErrorResponse> {
  const r = prepareCurrency(body);
  if (r.ok) return r.body;
  return NextResponse.json<ApiErrorResponse>(
    apiError(r.error, r.payment ? CODES.INVALID_PAYMENT : CODES.INVALID_AMOUNT),
    { status: 400 }
  );
}

/**
 * POST /api/transactions
 * Create a new transaction with (optional, descriptive) items and its
 * participant split. The signed-in user must be a member of the group.
 *
 * Validates required fields and split amounts before saving.
 */
export async function POST(request: NextRequest) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();

    const body: CreateTransactionInput = await request.json();

    const invalid = await validateTransactionBody(body, me.id);
    if (invalid) return invalid;
    const toSave = applyCurrency(body);
    if (toSave instanceof NextResponse) return toSave;

    const transaction = await createTransaction(toSave);
    return NextResponse.json({ success: true, data: transaction }, { status: 201 });
  } catch (err) {
    console.error("POST /api/transactions error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/**
 * GET /api/transactions
 * Query the signed-in user's transactions, or get a single transaction by id.
 * Identity comes from the session — any client-sent userId param is ignored.
 */
export async function GET(request: NextRequest) {
  const t = createTimer();
  try {
    const me = await t.time("auth", () => getCurrentUser());
    if (!me) return unauthorized();

    const { searchParams } = new URL(request.url);
    const txId = searchParams.get("id");

    if (txId) {
      const tx = await getTransaction(txId, me.id);
      // A transaction is visible only to members of its group. 404 (not 403)
      // so non-members can't probe which transaction ids exist.
      if (!tx || (tx.groupId && !(await areGroupMembers(tx.groupId, [me.id])))) {
        return NextResponse.json<ApiErrorResponse>(
          apiError(ERROR_MESSAGES.TX_NOT_FOUND, CODES.NOT_FOUND),
          { status: 404 }
        );
      }
      return NextResponse.json({ success: true, data: tx });
    }

    const payer = searchParams.get("payer") || undefined;
    const payees = searchParams.get("payees")?.split(",").filter(Boolean) || undefined;
    const groupId = searchParams.get("groupId") || undefined;

    // Reading a group's full ledger requires membership.
    if (groupId && !(await t.time("authz", () => areGroupMembers(groupId, [me.id])))) {
      return forbidden();
    }

    // Clamp limit to a sane range so a huge/NaN value can't exhaust the server.
    const limit = clampLimit(searchParams.get("limit"));

    const transactions = await t.time("db", () =>
      getTransactions({ userId: me.id, groupId, payer, payees, limit })
    );
    return NextResponse.json(
      { success: true, data: transactions, _timing: t.toJSON() },
      { headers: t.headers() }
    );
  } catch (err) {
    console.error("GET /api/transactions error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/transactions?id=xxx  — delete a single transaction
 * DELETE /api/transactions?all=true — delete ALL transactions (reset data)
 */
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    // Delete ALL transactions — destructive reset tool, dev-only.
    if (searchParams.get("all") === "true") {
      if (!debugEndpointsEnabled()) {
        return NextResponse.json<ApiErrorResponse>(
          apiError(ERROR_MESSAGES.FORBIDDEN, CODES.FORBIDDEN),
          { status: 403 }
        );
      }
      const { getDb, schema } = await import("@/lib/db");
      const db = getDb();
      await db.delete(schema.transactions);
      return NextResponse.json({ success: true, message: "All transactions deleted" });
    }

    // Delete a single transaction — only group members may delete it.
    const me = await getCurrentUser();
    if (!me) return unauthorized();

    const txId = searchParams.get("id");
    if (!txId) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_ID_REQUIRED, CODES.MISSING_ID),
        { status: 400 }
      );
    }

    const tx = await getTransaction(txId, me.id);
    if (!tx || (tx.groupId && !(await areGroupMembers(tx.groupId, [me.id])))) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_NOT_FOUND, CODES.NOT_FOUND),
        { status: 404 }
      );
    }

    if (tx.externalBatchId) return forbidden();
    const success = await deleteTransaction(txId);
    if (!success) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_NOT_FOUND, CODES.NOT_FOUND),
        { status: 404 }
      );
    }
    if (tx.groupId) {
      await logActivity({ type: "transaction_deleted", userId: me.id, amount: tx.totalAmount, groupId: tx.groupId, transactionId: txId });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/transactions error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}

/**
 * PUT /api/transactions?id=xxx — edit an expense.
 * Same body and the same validation as POST. The caller must be a member of
 * the group the expense is in now AND (checked by validation) of the group it
 * moves to. Payments aren't editable: they record money that already moved.
 */
export async function PUT(request: NextRequest) {
  try {
    const me = await getCurrentUser();
    if (!me) return unauthorized();

    const txId = new URL(request.url).searchParams.get("id");
    if (!txId) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_ID_REQUIRED, CODES.MISSING_ID),
        { status: 400 }
      );
    }

    const existing = await getTransaction(txId, me.id);
    if (!existing || (existing.groupId && !(await areGroupMembers(existing.groupId, [me.id])))) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_NOT_FOUND, CODES.NOT_FOUND),
        { status: 404 }
      );
    }
    if (existing.type === "payment") {
      return NextResponse.json<ApiErrorResponse>(
        apiError("Payments can't be edited. Delete it and record it again.", CODES.INVALID_PAYMENT),
        { status: 400 }
      );
    }

    const body: CreateTransactionInput = { ...(await request.json()), type: "expense" };
    const invalid = await validateTransactionBody(body, me.id);
    if (invalid) return invalid;
    const toSave = applyCurrency(body);
    if (toSave instanceof NextResponse) return toSave;

    if (!(await updateTransaction(txId, toSave, me.id))) {
      return NextResponse.json<ApiErrorResponse>(
        apiError(ERROR_MESSAGES.TX_NOT_FOUND, CODES.NOT_FOUND),
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, data: { id: txId } });
  } catch (err) {
    console.error("PUT /api/transactions error:", err);
    return NextResponse.json<ApiErrorResponse>(
      apiError(mapErrorMessage(err), CODES.INTERNAL_ERROR),
      { status: 500 }
    );
  }
}
