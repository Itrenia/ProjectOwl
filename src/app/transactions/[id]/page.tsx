"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import { ErrorNote, GroupAvatar, PersonAvatar, Popup, Sheet, Spinner, groupTone, MoneyCurrency, useMoney } from "@/components/ui/kit";
import { BASE_CURRENCY, describeRate, formatMoney, inOriginalCurrency, isForeign } from "@/lib/currency";
import { ChevronRight, TrashIcon } from "@/components/ui/icons";
import { yourNetIn } from "@/components/TxRow";
import ExpenseComposer from "@/components/ExpenseComposer";
import DateField from "@/components/expense/DateField";
import { evenShares } from "@/components/expense/ShareSheet";
import { AmountCard, FieldLabel, PaidSplitCard } from "@/components/expense/parts";

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * View Expense: the expense laid out like the form it was entered in, read
 * only. Receipt items (when it was scanned) open in a drawer. Delete asks
 * first; Edit swaps in the composer on the same route.
 */
export default function TransactionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const from = useSearchParams().get("from");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tx, setTx] = useState<TransactionWithDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [drawer, setDrawer] = useState<null | "payer" | "split" | "items">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    const me = getSessionUser();
    if (!me) return setLoading(false);
    setUser(me);
    appFetch(`/api/transactions?id=${id}`)
      .then((r) => r.json())
      .then((json) => (json.success ? setTx(json.data) : setError(json.error || "Couldn't load this expense")))
      .catch(() => setError("Couldn't reach the server"))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => load(), [load]);

  const close = () => {
    if (from === "group" && tx?.groupId) router.push(`/groups/${tx.groupId}`);
    else if (window.history.length > 1) router.back();
    else router.push("/");
  };

  const remove = async () => {
    setDeleting(true);
    try {
      const json = await appFetch(`/api/transactions?id=${id}`, { method: "DELETE" }).then((r) => r.json());
      if (!json.success) throw new Error(json.error || "Couldn't delete this expense");
      // replace: Back must not land on the deleted expense.
      router.replace(tx?.groupId ? `/groups/${tx.groupId}` : "/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete this expense");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <Spinner />;
  if (!user) return null;
  if (!tx) {
    return (
      <main className="ds-page">
        <div className="mt-6" />
        <ErrorNote>{error ?? "This expense doesn't exist."}</ErrorNote>
        <button type="button" onClick={() => router.push("/")} className="ds-btn ds-btn-primary w-full">Go home</button>
      </main>
    );
  }

  if (editing) {
    return (
      <ExpenseComposer
        editing={tx}
        onCancelEdit={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          setLoading(true);
          load();
        }}
      />
    );
  }

  // Your position is a balance, so it's always base currency; everything
  // else on the page is shown in the currency the expense was entered in.
  const { net } = yourNetIn(tx, user.id);
  const foreign = isForeign(tx.currency);
  const position =
    net > 0.005
      ? { text: `You're owed ${formatMoney(net)}`, tone: "ds-pos font-bold" }
      : net < -0.005
        ? { text: `You owe ${formatMoney(net)}`, tone: "ds-neg font-bold" }
        : { text: "You're not involved", tone: "" };
  return (
    <MoneyCurrency.Provider value={foreign ? tx.currency! : BASE_CURRENCY}>
      <ExpenseView
        tx={inOriginalCurrency(tx)}
        baseTotal={tx.totalAmount}
        user={user}
        error={error}
        position={position}
        drawer={drawer}
        setDrawer={setDrawer}
        close={close}
        edit={() => setEditing(true)}
        confirmDelete={confirmDelete}
        setConfirmDelete={setConfirmDelete}
        deleting={deleting}
        remove={remove}
      />
    </MoneyCurrency.Provider>
  );
}

/** The read-only layout, inside the expense's own currency. */
function ExpenseView({
  tx, baseTotal, user, error, position, drawer, setDrawer, close, edit, confirmDelete, setConfirmDelete, deleting, remove,
}: {
  tx: TransactionWithDetails;
  baseTotal: number;
  user: SessionUser;
  error: string | null;
  position: { text: string; tone: string };
  drawer: null | "payer" | "split" | "items";
  setDrawer: (d: null | "payer" | "split" | "items") => void;
  close: () => void;
  edit: () => void;
  confirmDelete: boolean;
  setConfirmDelete: (v: boolean) => void;
  deleting: boolean;
  remove: () => void;
}) {
  const money = useMoney();
  const isPayment = tx.type === "payment";
  const foreign = isForeign(tx.currency);
  const name = (u?: { id: string; name: string }) => (u?.id === user.id ? "You" : u?.name ?? "Someone");
  const payers = (tx.payers ?? []).filter((p) => p.user);
  const mainPayer = payers.length > 1 ? payers.reduce((a, b) => (a.amountPaid >= b.amountPaid ? a : b)).user ?? undefined : tx.paidByUser;
  const ids = tx.participants.map((p) => p.user.id);
  const even = evenShares(ids, tx.totalAmount);
  const isEven = ids.every((i) => Math.abs((even[i] ?? 0) - (tx.participants.find((p) => p.user.id === i)?.shareAmount ?? 0)) < 0.011);
  const byShares = ids.length > 0 && tx.participants.every((p) => p.shares);
  const hasItems = tx.items.length > 0;

  return (
    <main className="ds-page min-h-full flex flex-col">
      <div className="flex items-center justify-between mt-6 mb-5">
        <h1 className="ds-title">{isPayment ? "View Payment" : "View Expense"}</h1>
        <button type="button" onClick={close} className="ds-btn ds-btn-ghost !h-10 !w-[124px] !text-[13px]">Close View</button>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <AmountCard amount={tx.totalAmount} hint={position.text} hintTone={position.tone} />
      {foreign && tx.exchangeRate != null && (
        <p className="text-[11.5px] text-[var(--ds-muted)] text-center mt-2">
          {formatMoney(baseTotal)} {BASE_CURRENCY} at {describeRate(tx.currency!, tx.exchangeRate)}
        </p>
      )}

      <div className="mt-6">
        <FieldLabel>{isPayment ? "Payment" : "Expense name"}</FieldLabel>
        <div className="ds-field flex items-center">{isPayment ? `${name(tx.paidByUser)} paid ${name(tx.participants[0]?.user)}` : tx.title}</div>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-5">
        <div>
          <FieldLabel>Group</FieldLabel>
          <div className="ds-field !px-2.5 flex items-center gap-2.5">
            <GroupAvatar name={tx.groupName ?? "?"} tone={groupTone({ id: tx.groupId ?? "", displayOrder: tx.groupDisplayOrder })} size={32} />
            <span className="text-[13px] font-bold truncate">{tx.groupName}</span>
          </div>
        </div>
        <div>
          <FieldLabel>Date</FieldLabel>
          <DateField value={tx.transactionDate.slice(0, 10)} readOnly />
        </div>
      </div>

      {!isPayment && (
        <div className="mt-6 space-y-3">
          <PaidSplitCard
            payerName={name(mainPayer)}
            payerAvatarName={mainPayer?.name}
            payerCount={Math.max(1, payers.length)}
            splitLabel={byShares ? "Split by shares" : isEven ? `Split evenly (${ids.length})` : "Custom split"}
            splitByAI={hasItems}
            splitPeople={[...tx.participants].sort((a, b) => (a.user.id === user.id ? -1 : b.user.id === user.id ? 1 : 0)).map((p) => ({ label: name(p.user), name: p.user.name }))}
            onPayer={() => setDrawer("payer")}
            onSplit={() => setDrawer("split")}
          />
          {hasItems && (
            <button type="button" onClick={() => setDrawer("items")} className="ds-card !rounded-[18px] w-full flex items-center gap-3 px-4 py-3 text-left">
              <span className="flex-1">
                <span className="block text-[14px] font-bold">Receipt items</span>
                <span className="block text-[11px] text-[var(--ds-muted)]">
                  {tx.items.length} items{Math.abs(tx.totalAmount - tx.items.reduce((s, i) => s + i.price, 0)) >= 0.01 ? " · tax and discount included" : ""}
                </span>
              </span>
              <span className="text-[13px] font-bold">View</span>
              <ChevronRight size={14} strokeWidth={2.6} />
            </button>
          )}
        </div>
      )}

      {tx.externalBatchId ? (
        <p className="mt-auto pt-10 text-center text-sm text-[var(--ds-muted)]">Managed by {tx.externalAppId}. Only the full batch can be reversed.</p>
      ) : <div className="mt-auto pt-10 grid grid-cols-[110px_1fr] gap-3">
        <button type="button" onClick={() => setConfirmDelete(true)} className="ds-btn ds-btn-danger-outline !text-[15px]">Delete</button>
        {!isPayment ? (
          <button type="button" onClick={edit} className="ds-btn ds-btn-primary">Edit</button>
        ) : (
          <span />
        )}
      </div>}

      <PayerSheet open={drawer === "payer"} onClose={() => setDrawer(null)} tx={tx} meId={user.id} />
      <SplitSheet open={drawer === "split"} onClose={() => setDrawer(null)} tx={tx} meId={user.id} />
      <ItemsSheet open={drawer === "items"} onClose={() => setDrawer(null)} tx={tx} meId={user.id} />

      <Popup
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        icon={<TrashIcon size={26} />}
        iconTone="negative"
        title={isPayment ? "Delete payment?" : "Delete expense?"}
        body={`${isPayment ? "This payment" : tx.title} (${money(tx.totalAmount)}) will be removed for everyone in ${tx.groupName ?? "the group"}. This can't be undone.`}
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={remove}
      />
    </main>
  );
}

type SheetProps = { open: boolean; onClose: () => void; tx: TransactionWithDetails; meId: string };

/** You first, then by amount, largest first. */
function youFirst<T extends { id: string; amount: number }>(rows: T[], meId: string) {
  return [...rows].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : b.amount - a.amount));
}

/** One person per row: avatar, name, optional detail line, amount. */
function PersonRows({ rows, meId }: { rows: { id: string; name: string; avatarName: string; amount: number; detail?: string }[]; meId: string }) {
  const usd = useMoney();
  return (
    <ul className="space-y-2">
      {youFirst(rows, meId).map((r) => (
        <li key={r.id} className="rounded-[16px] bg-white border border-[rgb(31_31_31/0.1)] px-3.5 py-2.5 flex items-center gap-3 text-[#1f1f1f]">
          <PersonAvatar name={r.avatarName} size={32} />
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold truncate">{r.name}</span>
            {r.detail && <span className="block text-[11px] text-[rgb(31_31_31/0.55)] truncate">{r.detail}</span>}
          </span>
          <span className="text-[14px] font-bold tabular">{usd(r.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function TotalLine({ label, amount }: { label: string; amount: number }) {
  const usd = useMoney();
  return (
    <div className="flex justify-between font-bold text-[13px] pt-3 mt-3 border-t border-[var(--ds-field-stroke)] pb-2">
      <span>{label}</span>
      <span className="tabular">{usd(amount)}</span>
    </div>
  );
}

function nameIn(tx: TransactionWithDetails, meId: string, id: string) {
  return id === meId ? "You" : realNameIn(tx, id);
}

/** The person's own name, even when it's you (avatars show their initial). */
function realNameIn(tx: TransactionWithDetails, id: string) {
  return (
    tx.participants.find((p) => p.user.id === id)?.user.name ??
    tx.payers?.find((p) => p.user?.id === id)?.user?.name ??
    tx.itemAssignments.find((a) => a.userId === id)?.userName ??
    (tx.paidByUser?.id === id ? tx.paidByUser.name : "Someone")
  );
}

/** Who paid, and how much each. */
function PayerSheet({ open, onClose, tx, meId }: SheetProps) {
  const list = (tx.payers ?? []).filter((p) => p.user);
  const rows =
    list.length > 0
      ? list.map((p) => ({ id: p.user!.id, name: nameIn(tx, meId, p.user!.id), avatarName: realNameIn(tx, p.user!.id), amount: p.amountPaid }))
      : [{ id: tx.paidByUserId, name: nameIn(tx, meId, tx.paidByUserId), avatarName: realNameIn(tx, tx.paidByUserId), amount: tx.totalAmount }];
  return (
    <Sheet open={open} onClose={onClose} title="Paid by" subtitle={`${tx.title} · ${rows.length === 1 ? "one payer" : `${rows.length} payers`}`} closeStyle="round" tall={false}>
      <PersonRows rows={rows} meId={meId} />
      <TotalLine label="Total paid" amount={rows.reduce((s, r) => s + r.amount, 0)} />
    </Sheet>
  );
}

/** Who's in the split and what each owes; for scanned expenses, which items they had. */
function SplitSheet({ open, onClose, tx, meId }: SheetProps) {
  const hasItems = tx.items.length > 0;
  const itemsOf = (id: string) => {
    const names = tx.items.filter((it) => tx.itemAssignments.some((a) => a.itemId === it.id && a.userId === id)).map((it) => it.name);
    return names.length ? names.join(", ") : undefined;
  };
  const rows = tx.participants.map((p) => ({
    id: p.user.id,
    name: nameIn(tx, meId, p.user.id),
    avatarName: p.user.name,
    amount: p.shareAmount,
    detail: hasItems ? itemsOf(p.user.id) : undefined,
  }));
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Who's splitting"
      subtitle={`${tx.title} · ${hasItems ? "Split by ItreAI, tax and discount included" : `${rows.length} people`}`}
      closeStyle="round"
      tall={false}
    >
      <PersonRows rows={rows} meId={meId} />
      <TotalLine label="Total" amount={tx.totalAmount} />
    </Sheet>
  );
}

/** Receipt items (when scanned), each with who had it. */
function ItemsSheet({ open, onClose, tx, meId }: SheetProps) {
  const usd = useMoney();
  const itemsSum = round2(tx.items.reduce((s, i) => s + i.price, 0));
  const adjustment = round2(tx.totalAmount - itemsSum);
  return (
    <Sheet open={open} onClose={onClose} title="Receipt items" subtitle={`${tx.title} · Scanned by ItreAI`} closeStyle="round" tall={false}>
      <ul className="space-y-2">
        {tx.items.map((it) => {
          const who = [...new Set(tx.itemAssignments.filter((a) => a.itemId === it.id).map((a) => a.userId))].sort((a, b) =>
            a === meId ? -1 : b === meId ? 1 : 0
          );
          return (
            <li key={it.id} className="rounded-[16px] bg-white border border-[rgb(31_31_31/0.1)] px-3.5 py-2.5 text-[#1f1f1f]">
              <div className="flex items-center gap-3">
                <span className="flex-1 min-w-0 text-[14px] font-bold truncate">
                  {it.name}
                  {it.quantity > 1 && <span className="font-normal text-[12px] text-[rgb(31_31_31/0.5)] ml-1.5">×{it.quantity}</span>}
                </span>
                <span className="text-[14px] font-bold tabular">{usd(it.price)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {who.length === 0 ? (
                  <span className="text-[11px] text-[rgb(31_31_31/0.5)]">{it.price < 0.005 ? "Free · not split" : "No one"}</span>
                ) : (
                  who.map((u) => {
                    const n = nameIn(tx, meId, u);
                    return (
                      <span key={u} className="flex items-center gap-1 h-6 pl-0.5 pr-2 rounded-full bg-[rgb(31_31_31/0.05)]">
                        <PersonAvatar name={realNameIn(tx, u)} size={20} />
                        <span className="text-[11px] font-bold">{n}</span>
                      </span>
                    );
                  })
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <dl className="mt-4 space-y-1.5 text-[13px] pb-2">
        <div className="flex justify-between"><dt className="text-[var(--ds-muted)]">Subtotal</dt><dd className="tabular">{usd(itemsSum)}</dd></div>
        {Math.abs(adjustment) >= 0.01 && (
          <div className="flex justify-between">
            <dt className="text-[var(--ds-muted)]">{adjustment > 0 ? "Tax and charges" : "Discount"}</dt>
            <dd className={`tabular ${adjustment < 0 ? "ds-pos" : ""}`}>{adjustment < 0 ? "-" : ""}{usd(adjustment)}</dd>
          </div>
        )}
        <div className="flex justify-between font-bold pt-2 mt-2 border-t border-[var(--ds-field-stroke)]"><dt>Total</dt><dd className="tabular">{usd(tx.totalAmount)}</dd></div>
      </dl>
    </Sheet>
  );
}
