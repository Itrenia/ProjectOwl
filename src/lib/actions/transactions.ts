import { visibleGroup } from "./memberships";
import { getDb, schema } from "@/lib/db";
import { publicUserColumns, type PublicUser } from "@/lib/db/public-user";
import { eq, desc, isNull, and, inArray, getTableColumns } from "drizzle-orm";
import { v4 as uuid } from "uuid";
import { localTimestamp } from "@/lib/time";
import { logActivity } from "./activities";
import { isForeign } from "@/lib/currency";


export type Transaction = typeof schema.transactions.$inferSelect;

export interface TransactionWithDetails extends Transaction {
  items: (typeof schema.transactionItems.$inferSelect)[];
  paidByUser: PublicUser | undefined;
  /** `shares` is set only when the expense was split by shares; it is
   *  descriptive (for reopening the editor) — shareAmount drives balances. */
  participants: { user: PublicUser; shareAmount: number; shares?: number; originalShareAmount?: number | null }[];
  itemAssignments: (typeof schema.itemAssignments.$inferSelect & { userName: string })[];
  userShare: number; // current user's share
  groupName: string | null;
  /** The group's list position, which picks its tile colour in the UI. */
  groupDisplayOrder: number | null;
  /** Everyone who contributed. Length > 1 means the bill went across several
   *  cards, and the single-payer "pay them back" shortcut no longer applies —
   *  the debt is owed to each payer in proportion to what they put in. */
  payers: { user: PublicUser | undefined; amountPaid: number; originalAmountPaid?: number | null }[];
}

export interface CreateTransactionInput {
  title: string;
  /** "expense" (default) = shared cost split between participants.
   *  "payment" = direct user→user payment; the sole participant is the recipient. */
  type?: "expense" | "payment";
  totalAmount: number;
  /** Primary payer. Kept for display (ledger card, activity feed) and used as
   *  the sole payer when `payers` is omitted. */
  paidByUserId: string;
  /** Everyone who contributed, when one bill was settled across several cards.
   *  Must sum to `totalAmount`. Omit for the ordinary single-payer case — a
   *  row is then written from `paidByUserId` for the full amount. */
  payers?: { userId: string; amountPaid: number; originalAmountPaid?: number }[];
  /** ISO 4217 code when entered in a foreign currency (#141). The client sends
   *  every amount in that currency; the API converts payers and shares to the
   *  base currency (see `convertToBase`) before they reach the actions. */
  currency?: string;
  /** Base units per 1 unit of `currency`. Required with a foreign currency. */
  exchangeRate?: number;
  /** Set by the API's conversion: the total as entered. */
  originalAmount?: number;
  /** The group this transaction happens in — every transaction lives in a group. */
  groupId: string;
  transactionDate: string;
  notes?: string;
  receiptImage?: string;
  items?: {
    name: string;
    quantity: number;
    price: number;
  }[];
  /** `shares`: optional whole-number share count when split by shares. */
  participants: { userId: string; shareAmount: number; shares?: number; originalShareAmount?: number }[];
  /** Optional item-level assignments from receipt scanning.
   *  Each entry ties a user to a specific item and their share of that item's price. */
  itemAssignments?: {
    userId: string;
    shareAmount: number;
  }[][]; // index matches items[] — array of assignments per item
}

/** The transaction row's currency columns: all null for a base-currency expense. */
function currencyColumns(input: CreateTransactionInput) {
  const foreign = isForeign(input.currency) && input.originalAmount != null && input.exchangeRate != null;
  return {
    currency: foreign ? input.currency! : null,
    originalAmount: foreign ? input.originalAmount! : null,
    exchangeRate: foreign ? input.exchangeRate! : null,
  };
}

type DbTx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Payer, item, item-assignment and participant rows for one transaction.
 * Shared by create and edit: an edit deletes the old rows and writes these
 * afresh, so both paths store exactly the same shape.
 */
async function writeTransactionRows(tx: DbTx, entries: { id: string; input: CreateTransactionInput }[]) {
  const payerRows: (typeof schema.transactionPayers.$inferInsert)[] = [];
  const shares: (typeof schema.participants.$inferInsert)[] = [];
  for (const { id: txId, input } of entries) {
    // Insert payer rows. Always written, even for a single payer, so the
    // balance math has one shape to read rather than branching on whether a
    // transaction predates multi-payer.
    // A single payer is recorded as having covered the SHARE SUM, not
    // totalAmount. The two are normally identical, but the API tolerates a cent
    // of drift on each independently — and net balance is
    // sum(paid) - sum(share), so any gap between them is money that never
    // settles. Deriving from shares keeps the ledger conserving by
    // construction, and matches what payersOf() does for pre-multi-payer rows.
    const shareSum = input.participants.reduce((s, p) => s + p.shareAmount, 0);
    const payers =
      input.payers && input.payers.length > 0
        ? input.payers
        : [{ userId: input.paidByUserId, amountPaid: Math.round(shareSum * 100) / 100 }];

    for (const payer of payers) {
      payerRows.push({
        id: `tp-${uuid().slice(0, 12)}`,
        transactionId: txId,
        userId: payer.userId,
        amountPaid: payer.amountPaid,
        originalAmountPaid: "originalAmountPaid" in payer ? payer.originalAmountPaid ?? null : null,
      });
    }

    // Insert items — descriptive line items only, no split data attached
    const insertedItemIds: string[] = [];
    for (const item of input.items ?? []) {
      // Skip items with empty names to prevent NOT NULL constraint failures
      if (!item.name || item.name.trim() === '') {
        console.warn('Skipping item with empty name:', item);
        continue;
      }

      const itemId = `item-${uuid().slice(0, 8)}`;
      insertedItemIds.push(itemId);
      await tx.insert(schema.transactionItems).values({
        id: itemId,
        transactionId: txId,
        name: item.name.trim(), // Trim whitespace from item names
        quantity: item.quantity,
        price: item.price,
      });
    }

    // Insert item-level assignments (from scan allocation)
    for (let i = 0; i < (input.itemAssignments?.length ?? 0); i++) {
      const assignments = input.itemAssignments![i];
      if (!assignments || assignments.length === 0) continue;
      const itemId = insertedItemIds[i];
      if (!itemId) continue;
      for (const assignment of assignments) {
        await tx.insert(schema.itemAssignments).values({
          id: `ia-${uuid().slice(0, 8)}`,
          itemId,
          userId: assignment.userId,
          shareAmount: assignment.shareAmount,
        });
      }
    }

    // Insert participants — the split, once, for the whole transaction
    for (const participant of input.participants) {
      shares.push({
        id: uuid(),
        transactionId: txId,
        userId: participant.userId,
        shareAmount: participant.shareAmount,
        shares: participant.shares ?? null,
        originalShareAmount: participant.originalShareAmount ?? null,
      });
    }
  }
  if (payerRows.length) await tx.insert(schema.transactionPayers).values(payerRows);
  if (shares.length) await tx.insert(schema.participants).values(shares);
}

/**
 * Edit an expense in place: same id, so links, the activity feed and the
 * creation time survive. Child rows are rewritten wholesale rather than
 * diffed — an edit can change the payer, the people, and the items at once.
 */
export async function updateTransaction(id: string, input: CreateTransactionInput, actorId: string): Promise<boolean> {
  const db = getDb();
  let found = false;
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.transactions)
      .set({
        title: input.title,
        totalAmount: input.totalAmount,
        ...currencyColumns(input),
        paidByUserId: input.paidByUserId,
        groupId: input.groupId,
        transactionDate: input.transactionDate,
        updatedAt: localTimestamp(),
      })
      .where(and(eq(schema.transactions.id, id), isNull(schema.transactions.externalBatchId), eq(schema.transactions.isDeleted, false)))
      .returning({ id: schema.transactions.id });
    if (updated.length === 0) return;
    found = true;
    await tx.delete(schema.transactionPayers).where(eq(schema.transactionPayers.transactionId, id));
    // Item assignments cascade from items.
    await tx.delete(schema.transactionItems).where(eq(schema.transactionItems.transactionId, id));
    await tx.delete(schema.participants).where(eq(schema.participants.transactionId, id));
    await writeTransactionRows(tx, [{ id, input }]);
  });
  if (found) {
    await logActivity({ type: "transaction_edited", userId: actorId, amount: input.totalAmount, groupId: input.groupId, transactionId: id });
  }
  return found;
}

/** Trusted provenance is supplied separately, never copied from the normal request body. */
type Entry = {
  input: CreateTransactionInput;
  external?: { batchId: string; appId: string; reference: string };
};

export async function createTransactionsInTx(tx: DbTx, entries: Entry[]): Promise<Transaction[]> {
  const createdAt = localTimestamp();
  const rows = entries.map(entry => ({ ...entry, id: `tx-${uuid()}` }));
  const saved = await tx.insert(schema.transactions).values(rows.map(({ id, input, external }) => ({
    id, createdAt,
    title: input.title,
    type: input.type ?? "expense",
    totalAmount: input.totalAmount,
    ...currencyColumns(input),
    paidByUserId: input.paidByUserId,
    groupId: input.groupId,
    transactionDate: input.transactionDate,
    notes: input.notes ?? null,
    receiptImage: input.receiptImage ?? null,
    externalBatchId: external?.batchId,
    externalAppId: external?.appId,
    externalReference: external?.reference,
  }))).returning();
  await writeTransactionRows(tx, rows);
  await tx.insert(schema.activities).values(rows.map(({ id, input }) => ({
    id: `act-${uuid()}`, createdAt,
    type: input.type === "payment" ? "payment" : "transaction",
    userId: input.paidByUserId,
    relatedUserId: input.type === "payment" ? input.participants[0]?.userId : undefined,
    amount: input.totalAmount,
    groupId: input.groupId,
    transactionId: id,
  })));
  return saved;
}

export async function createTransaction(input: CreateTransactionInput): Promise<Transaction> {
  return getDb().transaction(async tx => (await createTransactionsInTx(tx, [{ input }]))[0]);
}

/** A group's name and list position (nulls when the transaction predates groups). */
async function groupLabelFor(groupId: string | null): Promise<{ groupName: string | null; groupDisplayOrder: number | null }> {
  if (!groupId) return { groupName: null, groupDisplayOrder: null };
  const g = (await getDb().select().from(schema.groups).where(eq(schema.groups.id, groupId)))[0];
  return { groupName: g?.name ?? null, groupDisplayOrder: g?.displayOrder ?? null };
}

/** Get a single transaction with all details. */
export async function getTransaction(id: string, currentUserId?: string): Promise<TransactionWithDetails | undefined> {
  const db = getDb();

  const tx = (await db
    .select()
    .from(schema.transactions)
    .where(and(eq(schema.transactions.id, id), eq(schema.transactions.isDeleted, false))))[0];
  if (!tx) return undefined;

  const paidByUser = (await db.select(publicUserColumns).from(schema.users).where(eq(schema.users.id, tx.paidByUserId)))[0];

  const items = await db
    .select()
    .from(schema.transactionItems)
    .where(eq(schema.transactionItems.transactionId, id));

  const participantRows = await db
    .select()
    .from(schema.participants)
    .where(eq(schema.participants.transactionId, id));

  const userShares = [];
  for (const p of participantRows) {
    const user = (await db.select(publicUserColumns).from(schema.users).where(eq(schema.users.id, p.userId)))[0];
    userShares.push({
      user: user!,
      shareAmount: p.shareAmount,
      ...(p.shares != null ? { shares: p.shares } : {}),
      ...(p.originalShareAmount != null ? { originalShareAmount: p.originalShareAmount } : {}),
    });
  }

  // Load item-level assignments with user names
  const rawAssignments = items.length === 0 ? [] : await db
    .select()
    .from(schema.itemAssignments)
    .where(
      inArray(
        schema.itemAssignments.itemId,
        items.map((i) => i.id)
      )
    );

  const itemAssignments = [];
  for (const a of rawAssignments) {
    const u = (await db.select(publicUserColumns).from(schema.users).where(eq(schema.users.id, a.userId)))[0];
    itemAssignments.push({ ...a, userName: u?.name ?? "Unknown" });
  }

  const userShare = currentUserId
    ? (participantRows.find((p) => p.userId === currentUserId)?.shareAmount ?? 0)
    : 0;

  const payerRows = await db
    .select()
    .from(schema.transactionPayers)
    .where(eq(schema.transactionPayers.transactionId, id));
  const payerUsers = payerRows.length
    ? await db
        .select(publicUserColumns)
        .from(schema.users)
        .where(inArray(schema.users.id, payerRows.map((r) => r.userId)))
    : [];
  const payerById = new Map(payerUsers.map((u) => [u.id, u]));
  const payers = payerRows.length
    ? payerRows.map((r) => ({ user: payerById.get(r.userId), amountPaid: r.amountPaid, originalAmountPaid: r.originalAmountPaid }))
    // Pre-multi-payer rows: the primary payer covered the whole thing.
    : [{ user: paidByUser, amountPaid: tx.totalAmount }];

  return {
    ...tx,
    items,
    paidByUser,
    participants: userShares,
    itemAssignments,
    userShare,
    payers,
    ...(await groupLabelFor(tx.groupId)),
  };
}

/** Query transactions visible to a user with optional filters.
 *  When `groupId` is given, returns ALL of that group's transactions
 *  (members see the whole group ledger, not just their own involvement). */
export async function getTransactions(params: {
  userId: string;
  groupId?: string; // scope to one group
  payer?: string; // filter by who paid
  payees?: string[]; // filter by who's involved
  limit?: number;
  offset?: number;
}): Promise<TransactionWithDetails[]> {
  const db = getDb();
  const { userId, groupId, payer, payees, limit = 50, offset = 0 } = params;

  let txIds: string[] | undefined;
  if (!groupId) {
    // Get transaction IDs where this user is a participant
    const involvement = await db
      .select({ transactionId: schema.participants.transactionId })
      .from(schema.participants)
      .where(eq(schema.participants.userId, userId));

    // Also include transactions the user paid for (even if not a participant)
    const paidTxIds = await db
      .select({ id: schema.transactions.id })
      .from(schema.transactions)
      .where(eq(schema.transactions.paidByUserId, userId));

    txIds = [
      ...new Set([
        ...involvement.map((r) => r.transactionId),
        ...paidTxIds.map((r) => r.id),
      ]),
    ];
    if (txIds.length === 0) return [];
  }

  const txs = await db
    .select()
    .from(schema.transactions)
    .where(
      and(
        txIds ? inArray(schema.transactions.id, txIds) : undefined,
        visibleGroup(schema.transactions.groupId, userId, db),
        groupId ? eq(schema.transactions.groupId, groupId) : undefined,
        eq(schema.transactions.isDeleted, false),
        payer ? eq(schema.transactions.paidByUserId, payer) : undefined,
      )
    )
    .orderBy(desc(schema.transactions.createdAt)) // Sort by creation timestamp (latest first)
    .limit(limit)
    .offset(offset);

  if (txs.length === 0) return [];

  // Batch everything: previously each transaction cost 5+ serial queries
  // (items, participants, payer, one per participant user, one per
  // assignment user, group name) — ~180 round trips for a 20-tx ledger.
  // Now it's three stages of IN queries regardless of list size.
  const listIds = txs.map((t) => t.id);
  const [allItems, allParticipants, allAssignments, allPayers] = await Promise.all([
    db.select().from(schema.transactionItems)
      .where(inArray(schema.transactionItems.transactionId, listIds)),
    db.select().from(schema.participants)
      .where(inArray(schema.participants.transactionId, listIds)),
    db.select({
        ...getTableColumns(schema.itemAssignments),
        transactionId: schema.transactionItems.transactionId,
      })
      .from(schema.itemAssignments)
      .innerJoin(schema.transactionItems, eq(schema.itemAssignments.itemId, schema.transactionItems.id))
      .where(inArray(schema.transactionItems.transactionId, listIds)),
    db.select().from(schema.transactionPayers)
      .where(inArray(schema.transactionPayers.transactionId, listIds)),
  ]);

  const userIds = [...new Set([
    ...txs.map((t) => t.paidByUserId),
    ...allParticipants.map((p) => p.userId),
    ...allAssignments.map((a) => a.userId),
    ...allPayers.map((p) => p.userId),
  ])];
  const groupIds = [...new Set(txs.map((t) => t.groupId).filter((g): g is string => g !== null))];
  const [userRows, groupRows] = await Promise.all([
    db.select(publicUserColumns).from(schema.users).where(inArray(schema.users.id, userIds)),
    groupIds.length > 0
      ? db.select().from(schema.groups).where(inArray(schema.groups.id, groupIds))
      : Promise.resolve([]),
  ]);
  const usersById = new Map(userRows.map((u) => [u.id, u]));
  const groupNamesById = new Map(groupRows.map((g) => [g.id, g.name]));
  const groupOrderById = new Map(groupRows.map((g) => [g.id, g.displayOrder]));

  const groupByTx = <T extends { transactionId: string }>(rows: T[]): Map<string, T[]> => {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      const list = map.get(row.transactionId) ?? [];
      list.push(row);
      map.set(row.transactionId, list);
    }
    return map;
  };
  const itemsByTx = groupByTx(allItems);
  const participantsByTx = groupByTx(allParticipants);
  const assignmentsByTx = groupByTx(allAssignments);
  const payersByTx = groupByTx(allPayers);

  return txs.map((tx) => {
    const participantRows = participantsByTx.get(tx.id) ?? [];
    return {
      ...tx,
      items: itemsByTx.get(tx.id) ?? [],
      paidByUser: usersById.get(tx.paidByUserId),
      payers: (payersByTx.get(tx.id) ?? []).length
        ? payersByTx.get(tx.id)!.map((r) => ({
            user: usersById.get(r.userId),
            amountPaid: r.amountPaid,
            originalAmountPaid: r.originalAmountPaid,
          }))
        // Pre-multi-payer rows: the primary payer covered the whole thing.
        : [{ user: usersById.get(tx.paidByUserId), amountPaid: tx.totalAmount }],
      participants: participantRows.map((p) => ({
        user: usersById.get(p.userId)!,
        shareAmount: p.shareAmount,
        ...(p.shares != null ? { shares: p.shares } : {}),
        ...(p.originalShareAmount != null ? { originalShareAmount: p.originalShareAmount } : {}),
      })),
      itemAssignments: (assignmentsByTx.get(tx.id) ?? []).map(({ transactionId: _txId, ...a }) => ({
        ...a,
        userName: usersById.get(a.userId)?.name ?? "Unknown",
      })),
      userShare: participantRows.find((p) => p.userId === userId)?.shareAmount ?? 0,
      groupName: tx.groupId ? groupNamesById.get(tx.groupId) ?? null : null,
      groupDisplayOrder: tx.groupId ? groupOrderById.get(tx.groupId) ?? null : null,
    };
  });
}

/** Soft-delete a transaction — the row (and its items/participants) stays for
 * ledger history but is excluded from balance and history queries. */
export async function deleteTransaction(id: string): Promise<boolean> {
  const db = getDb();
  const updated = await db
    .update(schema.transactions)
    .set({ isDeleted: true, updatedAt: localTimestamp() })
    .where(and(eq(schema.transactions.id, id), isNull(schema.transactions.externalBatchId), eq(schema.transactions.isDeleted, false)))
    .returning({ id: schema.transactions.id });
  return updated.length > 0;
}
