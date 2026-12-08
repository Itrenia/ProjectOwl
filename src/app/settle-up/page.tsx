"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { GroupPage, GroupSummary } from "@/lib/actions/groups";
import { BackPill, ErrorNote, PersonAvatar, Spinner, usd } from "@/components/ui/kit";
import MarkPaidPopup, { type PendingTransfer } from "@/components/MarkPaidPopup";

type Line = PendingTransfer & { groupId: string; groupName: string };

/**
 * Settle Up across every group: who pays you and who you pay, from each
 * group's fewest-payments plan. "Mark paid" records money that already came
 * in; "Pay" opens Record Payment prefilled.
 */
export default function SettleUpPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState<PendingTransfer | null>(null);

  const load = useCallback(async () => {
    const me = getSessionUser();
    if (!me) return setLoading(false);
    setUser(me);
    try {
      const g = await appFetch(`/api/groups?userId=${me.id}`).then((r) => r.json());
      if (!g.success) throw new Error(g.error);
      const open = (g.data as GroupSummary[]).filter((x) => Math.abs(x.yourNet) > 0.005);
      const pages = await Promise.all(open.map((x) => appFetch(`/api/groups/${x.id}`).then((r) => r.json())));
      const out: Line[] = [];
      for (const p of pages) {
        if (!p.success) continue;
        const page = p.data as GroupPage;
        for (const t of page.transferPlan) {
          if (t.from !== me.id && t.to !== me.id) continue;
          out.push({ fromUser: t.fromUser, toUser: t.toUser, amount: t.amount, groupId: page.id, groupName: page.name });
        }
      }
      setLines(out);
    } catch {
      setError("Couldn't load what's owed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <Spinner />;
  if (!user) return null;

  const owesYou = lines.filter((l) => l.toUser.id === user.id).sort((a, b) => b.amount - a.amount);
  const youOwe = lines.filter((l) => l.fromUser.id === user.id).sort((a, b) => b.amount - a.amount);
  const getPaid = owesYou.reduce((s, l) => s + l.amount, 0);
  const pay = youOwe.reduce((s, l) => s + l.amount, 0);

  const row = (l: Line, incoming: boolean) => {
    const other = incoming ? l.fromUser : l.toUser;
    return (
      <li key={`${l.groupId}-${l.fromUser.id}-${l.toUser.id}`} className="ds-card !rounded-[18px] flex items-center gap-3 p-3">
        <PersonAvatar name={other.name} size={40} />
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-bold truncate">{other.name}</span>
          <span className="block text-[11.5px] text-[var(--ds-muted)] truncate">{l.groupName}</span>
        </span>
        <span className={`text-[15px] font-bold tabular ${incoming ? "ds-pos" : "ds-neg"}`}>{usd(l.amount)}</span>
        {incoming ? (
          <button type="button" onClick={() => setMarking(l)} className="ds-btn ds-btn-dark-sm !w-[76px] !h-[32px] !text-[11.5px] !px-0">Mark paid</button>
        ) : (
          <button
            type="button"
            onClick={() => router.push(`/payments/new?groupId=${l.groupId}&toUserId=${l.toUser.id}&amount=${l.amount}`)}
            className="ds-btn ds-btn-danger-sm !w-[76px] !h-[32px] !text-[11.5px]"
          >
            Pay
          </button>
        )}
      </li>
    );
  };

  return (
    <main className="ds-page">
      <BackPill label="Back to Home" onClick={() => router.push("/")} />
      <h1 className="ds-title mt-5">Settle Up</h1>
      <p className="text-[13px] text-[var(--ds-muted)] mb-4">Who pays who, across all your groups</p>

      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="ds-card px-5 py-4 flex justify-between mb-5">
        <div>
          <p className="text-[11.5px] text-[var(--ds-muted)]">You get paid</p>
          <p className="text-[22px] font-bold ds-pos tabular">+{usd(getPaid)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11.5px] text-[var(--ds-muted)]">You pay</p>
          <p className="text-[22px] font-bold ds-neg tabular">-{usd(pay)}</p>
        </div>
      </section>

      {lines.length === 0 && <p className="text-center text-[14px] text-[var(--ds-muted)] py-10">You&apos;re all square everywhere.</p>}

      {owesYou.length > 0 && (
        <section className="mb-5">
          <h2 className="text-[13px] font-bold ds-pos mb-2 px-1">Owes you</h2>
          <ul className="space-y-2">{owesYou.map((l) => row(l, true))}</ul>
        </section>
      )}
      {youOwe.length > 0 && (
        <section>
          <h2 className="text-[13px] font-bold ds-neg mb-2 px-1">You owe</h2>
          <ul className="space-y-2">{youOwe.map((l) => row(l, false))}</ul>
        </section>
      )}

      <MarkPaidPopup
        transfer={marking}
        meId={user.id}
        onClose={() => setMarking(null)}
        onDone={() => {
          setMarking(null);
          load();
        }}
      />
    </main>
  );
}
