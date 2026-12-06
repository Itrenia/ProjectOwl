"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import { ErrorNote, GroupAvatar, PersonAvatar, Popup, Sheet, Spinner, groupTone, usd } from "@/components/ui/kit";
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
  const [drawer, setDrawer] = useState(false);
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

  const { net } = yourNetIn(tx, user.id);
  const isPayment = tx.type === "payment";
  const position =
    net > 0.005
      ? { text: `You're owed ${usd(net)}`, tone: "ds-pos font-bold" }
      : net < -0.005
        ? { text: `You owe ${usd(net)}`, tone: "ds-neg font-bold" }
        : { text: "You're not involved", tone: "" };
  const name = (u?: { id: string; name: string }) => (u?.id === user.id ? "You" : u?.name ?? "Someone");
  const payers = (tx.payers ?? []).filter((p) => p.user);
  const ids = tx.participants.map((p) => p.user.id);
  const even = evenShares(ids, tx.totalAmount);
  const isEven = ids.every((i) => Math.abs((even[i] ?? 0) - (tx.participants.find((p) => p.user.id === i)?.shareAmount ?? 0)) < 0.011);
  const hasItems = tx.items.length > 0;

  return (
    <main className="ds-page min-h-full flex flex-col">
      <div className="flex items-center justify-between mt-6 mb-5">
        <h1 className="ds-title">{isPayment ? "View Payment" : "View Expense"}</h1>
        <button type="button" onClick={close} className="ds-btn ds-btn-ghost !h-10 !w-[124px] !text-[13px]">Close View</button>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <AmountCard amount={tx.totalAmount} hint={position.text} hintTone={position.tone} />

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
            payerName={payers.length > 1 ? name(payers.reduce((a, b) => (a.amountPaid >= b.amountPaid ? a : b)).user) : name(tx.paidByUser)}
            payerCount={Math.max(1, payers.length)}
            splitLabel={isEven ? `Split evenly (${ids.length})` : "Custom split"}
            splitByAI={hasItems}
            onSplit={() => setDrawer(true)}
          />
          {hasItems && (
            <button type="button" onClick={() => setDrawer(true)} className="ds-card !rounded-[18px] w-full flex items-center gap-3 px-4 py-3 text-left">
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

      <div className="mt-auto pt-10 grid grid-cols-[110px_1fr] gap-3">
        <button type="button" onClick={() => setConfirmDelete(true)} className="ds-btn ds-btn-danger-outline !text-[15px]">Delete</button>
        {!isPayment ? (
          <button type="button" onClick={() => setEditing(true)} className="ds-btn ds-btn-primary">Edit</button>
        ) : (
          <span />
        )}
      </div>

      <BreakdownSheet open={drawer} onClose={() => setDrawer(false)} tx={tx} meId={user.id} />

      <Popup
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        icon={<TrashIcon size={26} />}
        iconTone="negative"
        title={isPayment ? "Delete payment?" : "Delete expense?"}
        body={`${isPayment ? "This payment" : tx.title} (${usd(tx.totalAmount)}) will be removed for everyone in ${tx.groupName ?? "the group"}. This can't be undone.`}
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={remove}
      />
    </main>
  );
}

/** Receipt items (when scanned) and what each person pays. */
function BreakdownSheet({ open, onClose, tx, meId }: { open: boolean; onClose: () => void; tx: TransactionWithDetails; meId: string }) {
  const nameOf = (id: string) => (id === meId ? "You" : tx.participants.find((p) => p.user.id === id)?.user.name ?? tx.itemAssignments.find((a) => a.userId === id)?.userName ?? "?");
  const itemsSum = round2(tx.items.reduce((s, i) => s + i.price, 0));
  const adjustment = round2(tx.totalAmount - itemsSum);
  const everyone = tx.participants.length;
  const hasItems = tx.items.length > 0;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={hasItems ? "Receipt items" : "Who pays what"}
      subtitle={hasItems ? `${tx.title} · Scanned by ItreAI` : tx.title}
      closeStyle="round"
      tall={false}
    >
      {hasItems && (
        <>
          <ul className="space-y-2">
            {tx.items.map((it) => {
              const who = tx.itemAssignments.filter((a) => a.itemId === it.id).map((a) => a.userId);
              return (
                <li key={it.id} className="rounded-[16px] bg-white border border-[rgb(31_31_31/0.1)] px-3.5 py-2.5 flex items-center gap-3 text-[#1f1f1f]">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14px] font-bold truncate">
                      {it.name}
                      {it.quantity > 1 && <span className="font-normal text-[12px] text-[rgb(31_31_31/0.5)] ml-1.5">×{it.quantity}</span>}
                    </span>
                    <span className="flex items-center gap-1 mt-1">
                      {[...new Set(who)].map((u) => (
                        <PersonAvatar key={u} name={nameOf(u)} size={18} />
                      ))}
                      {who.length > 0 && new Set(who).size === everyone && everyone > 2 && (
                        <span className="text-[11px] text-[rgb(31_31_31/0.55)] ml-1">Everyone</span>
                      )}
                    </span>
                  </span>
                  <span className="text-[14px] font-bold tabular">{usd(it.price)}</span>
                </li>
              );
            })}
          </ul>
          <dl className="mt-4 space-y-1.5 text-[13px]">
            <div className="flex justify-between"><dt className="text-[var(--ds-muted)]">Subtotal</dt><dd className="tabular">{usd(itemsSum)}</dd></div>
            {Math.abs(adjustment) >= 0.01 && (
              <div className="flex justify-between">
                <dt className="text-[var(--ds-muted)]">{adjustment > 0 ? "Tax and charges" : "Discount"}</dt>
                <dd className={`tabular ${adjustment < 0 ? "ds-pos" : ""}`}>{adjustment < 0 ? "-" : ""}{usd(adjustment)}</dd>
              </div>
            )}
            <div className="flex justify-between font-bold pt-2 mt-2 border-t border-[var(--ds-field-stroke)]"><dt>Total</dt><dd className="tabular">{usd(tx.totalAmount)}</dd></div>
          </dl>
        </>
      )}

      <p className="text-[13px] font-bold mt-5 mb-2">Each person pays</p>
      <div className="flex flex-wrap gap-2 pb-2">
        {tx.participants.map((p) => (
          <span key={p.user.id} className="flex items-center gap-2 h-10 pl-1.5 pr-3 rounded-full bg-white border border-[rgb(31_31_31/0.1)] text-[#1f1f1f]">
            <PersonAvatar name={p.user.id === meId ? "You" : p.user.name} size={28} />
            <span className="text-[12.5px] font-bold tabular">{usd(p.shareAmount)}</span>
          </span>
        ))}
      </div>
    </Sheet>
  );
}
