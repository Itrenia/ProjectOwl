"use client";

import { appFetch } from "@/lib/app-path";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { GroupPage, GroupSummary } from "@/lib/actions/groups";
import { isClosedGroup } from "@/lib/groups-view";
import GroupSelect from "@/components/ui/GroupSelect";
import { PersonAvatar, usd } from "@/components/ui/kit";
import Calculator from "@/components/expense/Calculator";
import DateField, { todayYmd } from "@/components/expense/DateField";
import { AmountCard, FieldLabel } from "@/components/expense/parts";

/**
 * Record Payment: money you paid someone outside the app.
 * Deep link: /payments/new?groupId=…&toUserId=…&amount=…
 * Picking who you paid fills in what you owe them, if anything.
 */
function RecordPayment() {
  const router = useRouter();
  const params = useSearchParams();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [groupId, setGroupId] = useState(params.get("groupId") ?? "");
  const [page, setPage] = useState<GroupPage | null>(null);
  const [toUserId, setToUserId] = useState(params.get("toUserId") ?? "");
  const [amount, setAmount] = useState(() => {
    const a = parseFloat(params.get("amount") ?? "");
    return Number.isFinite(a) && a > 0 ? Math.round(a * 100) / 100 : 0;
  });
  const [date, setDate] = useState(todayYmd());
  const [calc, setCalc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const me = getSessionUser();
    if (!me) return;
    setUser(me);
    appFetch(`/api/groups?userId=${me.id}`)
      .then((r) => r.json())
      .then((json) => {
        if (!json.success) return;
        const open = (json.data as GroupSummary[]).filter((g) => !isClosedGroup(g));
        setGroups(open);
        setGroupId((id) => id || open[0]?.id || "");
      })
      .catch(() => setError("Couldn't reach the server"));
  }, []);

  useEffect(() => {
    if (!groupId) return;
    setPage(null);
    appFetch(`/api/groups/${groupId}`)
      .then((r) => r.json())
      .then((json) => json.success && setPage(json.data))
      .catch(() => {});
  }, [groupId]);

  const owedTo = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of page?.transferPlan ?? []) if (t.from === user?.id) m.set(t.to, t.amount);
    return m;
  }, [page, user]);

  const people = (page?.members ?? []).filter((m) => m.id !== user?.id);
  const to = people.find((p) => p.id === toUserId);
  const owe = to ? owedTo.get(to.id) ?? 0 : 0;

  // Default the recipient to whoever you owe most, once the group loads.
  useEffect(() => {
    if (!page || !user) return;
    if (toUserId && page.members.some((m) => m.id === toUserId)) return;
    const first = [...owedTo.entries()].sort((a, b) => b[1] - a[1])[0];
    if (first) {
      setToUserId(first[0]);
      if (!amount) setAmount(first[1]);
    } else setToUserId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, user]);

  const pick = (id: string) => {
    setToUserId(id);
    const o = owedTo.get(id);
    if (o) setAmount(o);
  };

  const effect = !to
    ? ""
    : owe <= 0
      ? `You don't owe ${to.name} anything here`
      : Math.abs(amount - owe) < 0.01
        ? `Clears what you owe ${to.name}`
        : amount < owe
          ? `${usd(owe - amount)} left to pay ${to.name}`
          : `${usd(amount - owe)} more than you owe ${to.name}`;
  const effectTone = to && owe > 0 && amount <= owe + 0.005 ? "ds-pos" : "text-[var(--ds-muted)]";

  const save = async () => {
    if (!user || !groupId || !to || amount <= 0) return;
    setSaving(true);
    setError(null);
    try {
      const json = await appFetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Payment",
          type: "payment",
          totalAmount: amount,
          paidByUserId: user.id,
          groupId,
          transactionDate: date,
          participants: [{ userId: to.id, shareAmount: amount }],
        }),
      }).then((r) => r.json());
      if (!json.success) throw new Error(json.error || "Couldn't record the payment");
      router.push(`/groups/${groupId}?tab=settle`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't record the payment");
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <main className="ds-page min-h-full flex flex-col">
      <div className="flex items-center justify-between mt-6 mb-5">
        <h1 className="ds-title">Record Payment</h1>
        <button type="button" onClick={() => router.back()} className="ds-btn ds-btn-ghost !h-10 !w-[124px] !text-[13px]">Cancel</button>
      </div>

      <AmountCard amount={amount} hint="Tap to change the amount" onTap={() => setCalc(true)} />

      <div className="mt-6">
        <FieldLabel>Pay to</FieldLabel>
        {people.length === 0 ? (
          <p className="text-[13px] text-[var(--ds-muted)] px-1">{page ? "No one else is in this group yet." : "Loading…"}</p>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1">
            {people.map((p) => {
              const on = p.id === toUserId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pick(p.id)}
                  aria-pressed={on}
                  className="shrink-0 min-w-[104px] h-[52px] rounded-[16px] flex items-center gap-2.5 pl-2 pr-4"
                  style={
                    on
                      ? { background: "#BAC8E0", border: "1.5px solid #1f1f1f", color: "#1f1f1f" }
                      : { background: "var(--ds-field)", border: "1px solid var(--ds-field-stroke)" }
                  }
                >
                  <PersonAvatar name={p.name} size={32} tone={on ? "#fff" : undefined} />
                  <span className="text-[13px] font-bold">{p.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 mt-5 relative z-10">
        <div>
          <FieldLabel>Group</FieldLabel>
          <GroupSelect groups={groups} value={groupId} onChange={(id) => { setGroupId(id); setToUserId(""); setAmount(0); }} />
        </div>
        <div>
          <FieldLabel>Date</FieldLabel>
          <DateField value={date} onChange={setDate} />
        </div>
      </div>

      {to && (
        <div className="ds-card !rounded-[20px] flex items-center gap-4 px-4 py-4 mt-6">
          <span className="flex items-center gap-1 shrink-0">
            <PersonAvatar name={user.name} size={40} />
            <span className="text-[var(--ds-muted)]">→</span>
            <PersonAvatar name={to.name} size={40} />
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] font-bold">You pay {to.name} {usd(amount)}</span>
            <span className={`block text-[11.5px] ${effectTone}`}>{effect}</span>
          </span>
        </div>
      )}

      {error && <p className="text-[13px] ds-neg text-center mt-5" role="alert">{error}</p>}

      <div className="mt-auto pt-10">
        <button type="button" onClick={save} disabled={saving || !to || amount <= 0} className="ds-btn ds-btn-primary w-full">
          {saving ? "Recording…" : "Record payment"}
        </button>
      </div>

      <Calculator open={calc} value={amount} onClose={() => setCalc(false)} onDone={(v) => { setAmount(v); setCalc(false); }} />
    </main>
  );
}

/** useSearchParams needs a Suspense boundary on a statically rendered page. */
export default function RecordPaymentPage() {
  return (
    <Suspense fallback={null}>
      <RecordPayment />
    </Suspense>
  );
}
