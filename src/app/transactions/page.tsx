"use client";

import { appFetch } from "@/lib/app-path";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import TxRow, { byMonth } from "@/components/TxRow";
import MemberPickerSheet, { type Person } from "@/components/MemberPickerSheet";
import { BackPill, ErrorNote, Menu, PersonAvatar, Spinner } from "@/components/ui/kit";
import { CheckIcon, ChevronDown, CloseIcon, PlusIcon } from "@/components/ui/icons";
import { nameList } from "@/lib/groups-view";

/** Did this person pay into, or take a share of, the transaction? */
function involves(tx: TransactionWithDetails, id: string) {
  if (tx.paidByUserId === id) return true;
  if (tx.payers?.some((p) => p.user?.id === id)) return true;
  return tx.participants.some((p) => p.user.id === id);
}

function paidBy(tx: TransactionWithDetails, id: string) {
  return tx.payers?.length ? tx.payers.some((p) => p.user?.id === id) : tx.paidByUserId === id;
}

/**
 * Every transaction you're part of, across groups. Filter by who paid and by
 * who's involved (all chips must be in it). Home's leaderboard links here
 * with `?involving=<id>`.
 */
function TransactionsView() {
  const router = useRouter();
  const params = useSearchParams();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [txs, setTxs] = useState<TransactionWithDetails[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [payer, setPayer] = useState<string>("");
  const [involving, setInvolving] = useState<string[]>([]);
  const [payerOpen, setPayerOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const me = getSessionUser();
    setUser(me);
    if (!me) return setLoading(false);
    const extra = params.get("involving");
    setInvolving(extra && extra !== me.id ? [me.id, extra] : [me.id]);
    Promise.all([
      appFetch(`/api/transactions?userId=${me.id}&limit=200`).then((r) => r.json()),
      appFetch("/api/users").then((r) => r.json()),
    ])
      .then(([t, u]) => {
        if (!t.success) throw new Error(t.error);
        setTxs(t.data);
        if (u.success) setPeople((u.data as Person[]).map(({ id, name }) => ({ id, name })));
      })
      .catch(() => setError("Couldn't load transactions"))
      .finally(() => setLoading(false));
  }, [params]);

  const shown = useMemo(
    () =>
      txs
        .filter((t) => (!payer || paidBy(t, payer)) && involving.every((id) => involves(t, id)))
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt)),
    [txs, payer, involving]
  );

  if (loading) return <Spinner />;
  if (!user) return null;

  const realName = (id: string) => (id === user.id ? user.name : people.find((p) => p.id === id)?.name ?? "Someone");
  const nameOf = (id: string) => (id === user.id ? "You" : realName(id));
  const everyone: Person[] = [{ id: user.id, name: user.name }, ...people.filter((p) => p.id !== user.id)];

  return (
    <main className="ds-page">
      <BackPill label="Back to Home" onClick={() => router.push("/")} />
      <h1 className="ds-title mt-5 mb-4">Transactions</h1>

      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="ds-card !rounded-[20px] px-4 py-4 mb-5 space-y-4">
        <div className="relative flex items-center gap-3">
          <span className="text-[12.5px] font-bold w-[72px]">Paid by</span>
          <button type="button" onClick={() => setPayerOpen(true)} className="ds-field flex-1 !h-[40px] flex items-center justify-between px-3 text-[13px] font-bold">
            <span className="flex items-center gap-2">
              {payer && <PersonAvatar name={realName(payer)} size={24} />}
              {payer ? nameOf(payer) : "Anyone"}
            </span>
            <ChevronDown size={16} />
          </button>
          <Menu open={payerOpen} onClose={() => setPayerOpen(false)} className="left-[84px] right-0 top-[46px] max-h-[320px] overflow-y-auto">
            {[{ id: "", name: "Anyone" }, ...everyone].map((p) => (
              <button
                key={p.id || "any"}
                type="button"
                onClick={() => {
                  setPayer(p.id);
                  setPayerOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 h-[44px] rounded-[12px] text-[13.5px] text-left hover:bg-black/5"
              >
                {p.id && <PersonAvatar name={p.name} size={26} />}
                <span className="flex-1 font-bold">{p.id ? nameOf(p.id) : p.name}</span>
                {payer === p.id && <CheckIcon size={16} />}
              </button>
            ))}
          </Menu>
        </div>
        <div className="flex items-start gap-3">
          <span className="text-[12.5px] font-bold w-[72px] pt-2">Involving</span>
          <div className="flex-1 flex flex-wrap gap-2">
            {involving.map((id) => (
              <span key={id} className="h-[34px] rounded-full bg-white border border-[rgb(31_31_31/0.1)] flex items-center gap-1.5 pl-1 pr-2 text-[12.5px] font-bold text-[#1f1f1f]">
                <PersonAvatar name={realName(id)} size={26} />
                {nameOf(id)}
                <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => setInvolving((s) => s.filter((x) => x !== id))} className="opacity-60">
                  <CloseIcon size={13} />
                </button>
              </span>
            ))}
            <button type="button" aria-label="Add a person" onClick={() => setPicking(true)} className="w-[34px] h-[34px] rounded-full border border-dashed border-[rgb(31_31_31/0.35)] flex items-center justify-center">
              <PlusIcon size={15} />
            </button>
          </div>
        </div>
      </section>

      {shown.length === 0 ? (
        <p className="text-center text-[14px] text-[var(--ds-muted)] py-10">No transactions match.</p>
      ) : (
        byMonth(shown).map(([month, list]) => (
          <section key={month} className="mb-5">
            <h2 className="text-[13px] font-bold text-[var(--ds-muted)] mb-2 px-1">{month}</h2>
            <ul className="space-y-2">
              {list.map((tx) => (
                <li key={tx.id}>
                  <TxRow tx={tx} meId={user.id} showGroup onClick={() => router.push(`/transactions/${tx.id}`)} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {involving.length > 0 && shown.length > 0 && (
        <p className="text-center text-[11.5px] text-[var(--ds-muted)] mt-2">
          Showing transactions with {nameList(involving.map(nameOf))}
          {payer ? `, paid by ${nameOf(payer)}` : ""}
        </p>
      )}

      <MemberPickerSheet
        open={picking}
        onClose={() => setPicking(false)}
        people={everyone}
        exclude={involving}
        onDone={(ids) => {
          setInvolving((s) => [...s, ...ids.filter((id) => !s.includes(id))]);
          setPicking(false);
        }}
      />
    </main>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <TransactionsView />
    </Suspense>
  );
}
