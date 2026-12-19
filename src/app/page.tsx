"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { BalanceSummary } from "@/lib/actions/balances";
import type { GroupSummary } from "@/lib/actions/groups";
import { isClosedGroup, useLoadOnEnter } from "@/lib/groups-view";
import { ErrorNote, Spinner, usd } from "@/components/ui/kit";
import GroupSelect from "@/components/ui/GroupSelect";

/**
 * Home: the balance overview (all groups, or one picked from "Group
 * Selected"), a way into Settle Up, and the Down Bad Leaderboard — who owes
 * the most in a chosen group. A leaderboard row opens Transactions filtered
 * to that person; "View Group Expenses" under it opens that group's
 * Expenses tab.
 */
export default function HomePage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [balance, setBalance] = useState<BalanceSummary | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [overviewGroupId, setOverviewGroupId] = useState("");
  const [boardGroupId, setBoardGroupId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const me = getSessionUser();
    if (!me) return setLoading(false);
    setUser(me);
    setError(null);
    Promise.all([
      appFetch(`/api/balances?userId=${me.id}`).then((r) => r.json()),
      appFetch(`/api/groups?userId=${me.id}`).then((r) => r.json()),
    ])
      .then(([b, g]) => {
        if (b.success) setBalance(b.data);
        else setError(b.error || "Couldn't load your balance");
        if (g.success) {
          const active = (g.data as GroupSummary[]).filter((x) => !isClosedGroup(x));
          setGroups(active);
          setBoardGroupId((prev) => (active.some((x) => x.id === prev) ? prev : active[0]?.id ?? ""));
        } else setError((e) => e || g.error || "Couldn't load your groups");
      })
      .catch(() => setError("Couldn't reach the server"))
      .finally(() => setLoading(false));
  }, []);

  useLoadOnEnter("/", load);

  const overviewNet = overviewGroupId
    ? groups.find((g) => g.id === overviewGroupId)?.yourNet ?? 0
    : balance?.netBalance ?? 0;

  const board = useMemo(() => {
    const g = groups.find((x) => x.id === boardGroupId);
    if (!g) return [];
    return g.memberBalances.filter((m) => m.net < -0.005).sort((a, b) => a.net - b.net);
  }, [groups, boardGroupId]);
  const worst = board.length ? Math.abs(board[0].net) : 1;

  if (loading) return <Spinner />;
  if (!user) return null;

  const status = overviewNet > 0.005 ? "UP GOOD" : overviewNet < -0.005 ? "DOWN BAD" : "ALL SQUARE";
  const tone = overviewNet > 0.005 ? "ds-pos" : overviewNet < -0.005 ? "ds-neg" : "";

  return (
    <main className="ds-page">
      <header className="mt-6 mb-4">
        <h1 className="ds-title">Welcome, {user.name.split(" ")[0]}</h1>
        <p className="text-[13px] mt-0.5 text-[var(--ds-muted)]">ItreSplit, an ItreApps product</p>
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="ds-card px-5 pt-5 pb-4 mb-4">
        <p className="text-[12px] text-[var(--ds-muted)]">Balance Overview</p>
        <div className="flex items-center justify-between gap-3 mt-1">
          <p className={`text-[38px] font-bold leading-tight tabular ${tone}`} data-money>
            {overviewNet < -0.005 ? "-" : ""}
            {usd(overviewNet)}
          </p>
          <button type="button" onClick={() => router.push("/settle-up")} className="ds-btn ds-btn-pill !bg-white !text-[#1f1f1f] !w-[96px] !h-[34px] !text-[12px]">
            Settle up
          </button>
        </div>
        <div className="h-px bg-[var(--ds-field-stroke)] my-4" />
        <div className="grid grid-cols-2 gap-4 items-end">
          <div>
            <p className="text-[11px] text-[var(--ds-muted)]">My Status</p>
            <p className={`text-[17px] font-bold mt-2 ${tone}`}>{status}</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--ds-muted)] mb-1">Group Selected</p>
            <GroupSelect
              groups={groups}
              value={overviewGroupId}
              onChange={setOverviewGroupId}
              variant="plain"
              allLabel="All"
              menuClassName="right-0 top-[calc(100%+6px)] w-[176px]"
            />
          </div>
        </div>
      </section>

      <section className="ds-card p-4">
        <h2 className="text-[15px] font-bold px-0.5 mb-3">Down Bad Leaderboard</h2>
        {groups.length === 0 ? (
          <p className="text-[13px] text-[var(--ds-muted)] py-4 text-center">Make a group to start splitting.</p>
        ) : (
          <>
            <GroupSelect groups={groups} value={boardGroupId} onChange={setBoardGroupId} variant="bar" menuClassName="left-0 right-0 top-[calc(100%+6px)]" />
            <ol className="mt-3 space-y-1">
              {board.length === 0 && (
                <li className="text-[13px] text-[var(--ds-muted)] py-4 text-center">Nobody owes anything here.</li>
              )}
              {board.map((m, i) => {
                const you = m.user.id === user.id;
                return (
                  <li key={m.user.id}>
                    <button
                      type="button"
                      onClick={() => router.push(`/transactions?involving=${m.user.id}`)}
                      className={`w-full flex items-center gap-3 h-10 px-2.5 rounded-[12px] text-left ${you ? "ds-row-selected" : ""}`}
                    >
                      <span className="w-3 text-[12px] font-bold">{i + 1}</span>
                      <span className={`w-14 truncate text-[14px] ${you ? "font-bold" : ""}`}>{you ? "You" : m.user.name}</span>
                      <span className="flex-1 h-[7px] rounded-full bg-[rgb(31_31_31/0.1)] overflow-hidden">
                        <span className="block h-full rounded-full bg-[var(--color-negative)]" style={{ width: `${Math.max(6, (Math.abs(m.net) / worst) * 100)}%` }} />
                      </span>
                      <span className="w-[72px] text-right text-[14px] font-bold ds-neg tabular">{usd(m.net)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {boardGroupId && (
              <button
                type="button"
                onClick={() => router.push(`/groups/${boardGroupId}`)}
                className="ds-btn ds-btn-pill w-full mt-3"
              >
                View Group Expenses
              </button>
            )}
          </>
        )}
      </section>
    </main>
  );
}
