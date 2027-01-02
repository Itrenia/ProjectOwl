"use client";

import type { GroupPage } from "@/lib/actions/groups";
import type { PendingTransfer } from "../MarkPaidPopup";
import { PersonAvatar, usd } from "../ui/kit";
import { ChevronRight, DollarIcon } from "../ui/icons";

type PlanStep = GroupPage["transferPlan"][number];

/** The fewest payments that clear the group, yours first. */
export default function SettleTab({
  group,
  meId,
  onSettle,
  onRecord,
}: {
  group: GroupPage;
  meId: string;
  onSettle: (t: PendingTransfer) => void;
  onRecord: () => void;
}) {
  const plan = group.transferPlan;
  const youPay = plan.filter((t) => t.from === meId);
  const youGet = plan.filter((t) => t.to === meId);
  const others = plan.filter((t) => t.from !== meId && t.to !== meId);

  const row = (t: PlanStep, tone: "neg" | "pos" | "plain") => {
    const from = t.from === meId ? "You" : t.fromUser.name;
    const to = t.to === meId ? "you" : t.toUser.name;
    const mine = tone !== "plain";
    return (
      <li key={`${t.from}-${t.to}`} className="ds-card !rounded-[18px] flex items-center gap-3 p-3">
        <span className="flex items-center gap-1 shrink-0">
          <PersonAvatar name={t.fromUser.name} size={40} />
          <span className="text-[var(--ds-muted)] text-[15px]">→</span>
          <PersonAvatar name={t.toUser.name} size={40} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[13.5px] font-bold truncate">
            {from} {t.from === meId ? "pay" : "pays"} {to}
          </span>
          <span className={`block text-[13.5px] font-bold tabular ${tone === "neg" ? "ds-neg" : tone === "pos" ? "ds-pos" : ""}`}>{usd(t.amount)}</span>
        </span>
        {t.fromUser.removedAt || t.toUser.removedAt ? (
          <span className="text-xs text-[var(--ds-muted)]">Removed · Restore to settle</span>
        ) : mine && (
          <button
            type="button"
            onClick={() => onSettle({ fromUser: t.fromUser, toUser: t.toUser, amount: t.amount, groupId: group.id })}
            className="ds-btn ds-btn-dark-sm !w-[90px] !h-[32px] !text-[11.5px]"
          >
            Mark paid
          </button>
        )}
      </li>
    );
  };

  return (
    <div>
      <p className="text-[12.5px] text-[var(--ds-muted)] mb-4 px-1">
        {plan.length ? "Fewest payments to clear the whole group" : "Everyone's square. Nothing to settle."}
      </p>
      {youPay.length > 0 && (
        <section className="mb-4">
          <h2 className="text-[13px] font-bold ds-neg mb-2 px-1">You pay</h2>
          <ul className="space-y-2">{youPay.map((t) => row(t, "neg"))}</ul>
        </section>
      )}
      {youGet.length > 0 && (
        <section className="mb-4">
          <h2 className="text-[13px] font-bold ds-pos mb-2 px-1">You get paid</h2>
          <ul className="space-y-2">{youGet.map((t) => row(t, "pos"))}</ul>
        </section>
      )}
      {others.length > 0 && (
        <section className="mb-4">
          <h2 className="text-[13px] font-bold text-[var(--ds-muted)] mb-2 px-1">Between others</h2>
          <ul className="space-y-2">{others.map((t) => row(t, "plain"))}</ul>
        </section>
      )}

      <button type="button" onClick={onRecord} className="ds-card !rounded-[18px] w-full flex items-center gap-3 p-3.5 mt-6 text-left">
        <span className="w-11 h-11 rounded-[12px] bg-white flex items-center justify-center text-[#1f1f1f]">
          <DollarIcon size={22} strokeWidth={2.2} />
        </span>
        <span className="flex-1">
          <span className="block text-[15px] font-bold">Record a payment</span>
          <span className="block text-[11.5px] text-[var(--ds-muted)]">Different amount, or someone not listed</span>
        </span>
        <ChevronRight size={16} strokeWidth={2.4} />
      </button>
    </div>
  );
}
