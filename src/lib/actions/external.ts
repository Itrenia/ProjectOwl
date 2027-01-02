import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { identifier } from "@/lib/auth/payment-apps";
import { z } from "zod";
import { getDb, schema, type Db } from "@/lib/db";
import { localTimestamp } from "@/lib/time";
import { createTransactionsInTx } from "./transactions";

const { externalBatches: batches, transactions, groupMembers, users } = schema;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Batch = typeof batches.$inferSelect;
export type Integration = { appId: string; botUserId: string };
export { identifier } from "@/lib/auth/payment-apps";
export const telegramUserId = z.string().regex(/^[1-9][0-9]{0,19}$/);
export const batchInput = z.object({
  batchId: identifier,
  groupId: identifier,
  description: z.string().trim().min(1).max(200),
  transactions: z.array(z.object({
    referenceId: identifier,
    telegramUserId,
    type: z.enum(["CREDIT_USER", "DEBIT_USER"]),
    amountCents: z.number().int().positive().max(100_000_000),
  }).strict()).min(2).max(500),
}).strict();
type Input = z.infer<typeof batchInput>;
type Issue = { code: string; referenceId?: string; differenceCents?: number };

export class BatchError extends Error {
  constructor(readonly status: number, readonly errors: Issue[]) {
    super(errors[0].code);
  }
}

async function requireActiveBot(tx: Tx, app: Integration, groupId: string) {
  const [bot] = await tx.select({ id: groupMembers.id }).from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, app.botUserId),
      isNull(groupMembers.removedAt))).for("share");
  if (!bot) throw new BatchError(403, [{ code: "BOT_NOT_ACTIVE_IN_GROUP" }]);
}

export async function checkMembership(app: Integration, groupId: string, telegramId: string) {
  return getDb().transaction(async tx => {
    await requireActiveBot(tx, app, groupId);
    const [member] = await tx.select({ id: groupMembers.id }).from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.removedAt),
        eq(users.telegramId, telegramId), ne(users.id, app.botUserId)))
      .limit(1);
    return { isMember: !!member };
  });
}

async function result(tx: Tx, batch: Batch) {
  const rows = await tx.select({ transactionId: transactions.id, referenceId: transactions.externalReference })
    .from(transactions).where(eq(transactions.externalBatchId, batch.id)).orderBy(transactions.externalReference);
  return { batchId: batch.batchId, groupId: batch.groupId, status: batch.reversedAt ? "REVERSED" : "COMPLETED",
    reversedAt: batch.reversedAt, transactions: rows };
}

export async function postBatch(app: Integration, body: Input) {
  const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const { batchId, groupId } = body;
  return getDb().transaction(async tx => {
    await requireActiveBot(tx, app, groupId);
    // Claim before writing. Concurrent retries wait for this transaction to commit or roll back.
    const [batch] = await tx.insert(batches).values({
      id: randomUUID(), ...app, batchId, groupId, requestHash,
      entryCount: body.transactions.length, createdAt: localTimestamp(),
    }).onConflictDoNothing({ target: [batches.appId, batches.batchId] }).returning();
    if (!batch) {
      const [saved] = await tx.select().from(batches)
        .where(and(eq(batches.appId, app.appId), eq(batches.batchId, batchId))).for("share");
      if (saved.requestHash !== requestHash || saved.botUserId !== app.botUserId) {
        throw new BatchError(409, [{ code: "BATCH_ID_CONFLICT" }]);
      }
      return result(tx, saved);
    }

    // Removed human members remain eligible. Never create or reactivate a membership here.
    const members = await tx.select({ id: users.id, telegramId: users.telegramId })
      .from(users).innerJoin(groupMembers, eq(groupMembers.userId, users.id))
      .where(and(eq(groupMembers.groupId, groupId),
        inArray(users.telegramId, body.transactions.map(row => row.telegramUserId))));
    const byTelegram = new Map(members.map(m => [m.telegramId, m.id]));
    const used = await tx.select({ ref: transactions.externalReference }).from(transactions)
      .where(and(eq(transactions.externalAppId, app.appId),
        inArray(transactions.externalReference, body.transactions.map(row => row.referenceId))));
    const reserved = new Set(used.map(r => r.ref));
    const seen = new Set<string>();
    const errors: Issue[] = [];
    let net = 0;
    for (const { referenceId, telegramUserId, type, amountCents } of body.transactions) {
      if (seen.has(referenceId)) errors.push({ referenceId, code: "DUPLICATE_REFERENCE" });
      if (reserved.has(referenceId)) errors.push({ referenceId, code: "REFERENCE_ALREADY_USED" });
      seen.add(referenceId);
      const id = byTelegram.get(telegramUserId);
      if (!id) errors.push({ referenceId, code: "UNKNOWN_GROUP_MEMBER" });
      if (id === app.botUserId) errors.push({ referenceId, code: "BOT_AS_MEMBER" });
      net += type === "CREDIT_USER" ? amountCents : -amountCents;
    }
    if (net !== 0) errors.push({ code: "BOT_NOT_BALANCED", differenceCents: -net });
    if (errors.length) throw new BatchError(used.length ? 409 : 422, errors);

    const transactionDate = localTimestamp().slice(0, 10);
    await createTransactionsInTx(tx, body.transactions.map(row => {
      const member = byTelegram.get(row.telegramUserId)!;
      // Owl's ledger credits the payer and debits the sole participant.
      const credit = row.type === "CREDIT_USER";
      const amount = row.amountCents / 100;
      return {
        external: { batchId: batch.id, appId: app.appId, reference: row.referenceId },
        input: {
          type: "payment", title: body.description, groupId, transactionDate, totalAmount: amount,
          paidByUserId: credit ? member : app.botUserId,
          participants: [{ userId: credit ? app.botUserId : member, shareAmount: amount }],
        },
      };
    }));
    return result(tx, batch);
  });
}

export async function reverseBatch(app: Integration, batchId: string) {
  return getDb().transaction(async tx => {
    const [batch] = await tx.select().from(batches).where(and(eq(batches.appId, app.appId),
      eq(batches.batchId, batchId), eq(batches.botUserId, app.botUserId))).for("update");
    if (!batch) throw new BatchError(404, [{ code: "BATCH_NOT_FOUND" }]);
    await requireActiveBot(tx, app, batch.groupId);
    if (batch.reversedAt) return result(tx, batch);
    const reversedAt = localTimestamp();
    const affected = await tx.update(transactions).set({ isDeleted: true, updatedAt: reversedAt })
      .where(and(eq(transactions.externalBatchId, batch.id), eq(transactions.isDeleted, false)))
      .returning({ id: transactions.id, amount: transactions.totalAmount });
    if (affected.length !== batch.entryCount) throw new BatchError(409, [{ code: "INCOMPLETE_BATCH" }]);
    await tx.insert(schema.activities).values(affected.map(row => ({
      id: randomUUID(), type: "payment_reversed", userId: app.botUserId, groupId: batch.groupId,
      transactionId: row.id, amount: row.amount, createdAt: reversedAt,
    })));
    await tx.update(batches).set({ reversedAt }).where(eq(batches.id, batch.id));
    return result(tx, { ...batch, reversedAt });
  });
}
