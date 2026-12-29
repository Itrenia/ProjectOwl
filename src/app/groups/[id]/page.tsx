"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { GroupPage } from "@/lib/actions/groups";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import { BackPill, ErrorNote, GroupAvatar, Spinner, groupTone, usd } from "@/components/ui/kit";
import ExpensesTab from "@/components/group/ExpensesTab";
import BalancesTab from "@/components/group/BalancesTab";
import SettleTab from "@/components/group/SettleTab";
import SettingsTab from "@/components/group/SettingsTab";
import MarkPaidPopup, { type PendingTransfer } from "@/components/MarkPaidPopup";

const TABS = [
  { id: "expenses", label: "Expenses" },
  { id: "balances", label: "Balances" },
  { id: "settle", label: "Settle-up" },
  { id: "settings", label: "Settings" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * A group: header with your position, then four tabs. The tab lives in the
 * URL (?tab=) so Back from an expense returns to the same tab.
 */
export default function GroupDetailPage() {
  const { id: groupId } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const tab = (TABS.some((t) => t.id === search.get("tab")) ? search.get("tab") : "expenses") as TabId;

  const [user, setUser] = useState<SessionUser | null>(null);
  const [group, setGroup] = useState<GroupPage | null>(null);
  const [txs, setTxs] = useState<TransactionWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [paying, setPaying] = useState<PendingTransfer | null>(null);

  const load = useCallback(() => {
    const me = getSessionUser();
    if (!me) return;
    setUser(me);
    return Promise.all([
      appFetch(`/api/groups/${groupId}`).then((r) => r.json()),
      appFetch(`/api/transactions?groupId=${groupId}&limit=200`).then((r) => r.json()),
    ])
      .then(([g, t]) => {
        if (!g.success) {
          setGroup(null);
          setTxs([]);
          setPaying(null);
          if (g.code === "GROUP_NOT_FOUND") setNotFound(true);
          else setError(g.error || "Couldn't load this group");
          return;
        }
        setNotFound(false);
        setGroup(g.data);
        if (t.success) setTxs(t.data);
      })
      .catch(() => setError("Couldn't reach the server"))
      .finally(() => setLoading(false));
  }, [groupId]);

  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const setTab = (t: TabId) => router.replace(`/groups/${groupId}${t === "expenses" ? "" : `?tab=${t}`}`, { scroll: false });

  if (loading) return <Spinner />;
  if (!user) return null;
  if (notFound || !group) {
    return (
      <main className="ds-page">
        <BackPill label="Back to Groups" onClick={() => router.push("/groups")} />
        <ErrorNote>{error ?? "This group doesn't exist, or you're not in it."}</ErrorNote>
      </main>
    );
  }

  const myNet = group.memberBalances.find((m) => m.user.id === user.id)?.net ?? 0;
  const position =
    myNet < -0.005 ? { label: "You owe:", tone: "ds-neg" } : myNet > 0.005 ? { label: "You're owed:", tone: "ds-pos" } : { label: "All square", tone: "" };

  return (
    <main className="ds-page">
      <BackPill label="Back to Groups" onClick={() => router.push("/groups")} />

      <header className="flex items-center gap-3 mt-4 mb-5">
        <GroupAvatar name={group.name} tone={groupTone(group)} size={48} ring />
        <div className="flex-1 min-w-0">
          <h1 className="text-[20px] font-bold leading-tight truncate">{group.name}</h1>
          <p className="text-[12px] text-[var(--ds-muted)]">{group.members.length} members</p>
        </div>
        <div className="ds-card !rounded-[16px] px-6 py-2 text-center min-w-[108px]">
          <p className={`text-[11px] font-bold ${position.tone}`}>{position.label}</p>
          <p className={`text-[17px] font-bold tabular ${position.tone}`}>{usd(myNet)}</p>
        </div>
      </header>

      <div role="tablist" className="grid grid-cols-[1fr_1fr_1.1fr_0.9fr] gap-1.5 mb-5 -mx-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="ds-tab">
            {t.label}
          </button>
        ))}
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      {tab === "expenses" && (
        <ExpensesTab txs={txs} meId={user.id} onOpen={(id) => router.push(`/transactions/${id}?from=group`)} onAdd={() => router.push(`/transactions/new?groupId=${groupId}`)} />
      )}
      {tab === "balances" && <BalancesTab group={group} meId={user.id} onSettle={setPaying} />}
      {tab === "settle" && (
        <SettleTab group={group} meId={user.id} onSettle={setPaying} onRecord={() => router.push(`/payments/new?groupId=${groupId}`)} />
      )}
      {tab === "settings" && <SettingsTab group={group} meId={user.id} onChanged={load} onDeleted={() => router.push("/groups")} />}

      <MarkPaidPopup
        transfer={paying}
        meId={user.id}
        onClose={() => setPaying(null)}
        onDone={() => {
          setPaying(null);
          load();
        }}
      />
    </main>
  );
}
