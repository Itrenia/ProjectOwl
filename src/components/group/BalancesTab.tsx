"use client";

import { useState } from "react";
import type { GroupPage, MemberBalance } from "@/lib/actions/groups";
import type { PendingTransfer } from "../MarkPaidPopup";
import { PersonAvatar, signedUsd, toneClass, usd } from "../ui/kit";
import { ChevronDown, ChevronUp } from "../ui/icons";

/**
 * Everyone's net in the group: debtors under "Down Bad Men", creditors under
 * "Up Good Men". Expanding a person lists the plan's transfers they're in;
 * transfers you pay carry a Settle up button.
 */
export default function BalancesTab({ group, meId, onSettle }: { group: GroupPage; meId: string; onSettle: (t: PendingTransfer) => void }) {
  const [open, setOpen] = useState<string | null>(meId);
  const name = (u: { id: string; name: string }) => (u.id === meId ? "You" : u.name);

  const debtors = group.memberBalances.filter((m) => m.net < -0.005).sort((a, b) => a.net - b.net);
  const creditors = group.memberBalances.filter((m) => m.net > 0.005).sort((a, b) => b.net - a.net);
  const square = group.memberBalances.filter((m) => Math.abs(m.net) <= 0.005);

  const card = (m: MemberBalance) => {
    const isOpen = open === m.user.id;
    const transfers = group.transferPlan.filter((t) => t.from === m.user.id || t.to === m.user.id);
    const owes = m.net < 0;
    return (
      <li key={m.user.id} className="ds-card !rounded-[18px] p-2">
        <button type="button" onClick={() => setOpen(isOpen ? null : m.user.id)} aria-expanded={isOpen} className="w-full flex items-center gap-3 p-1.5 text-left">
          <PersonAvatar name={m.user.name} size={40} />
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-bold">{name(m.user)}{m.user.removedAt && " (Removed)"}</span>
            <span className="block text-[11px] text-[var(--ds-muted)]">
              {Math.abs(m.net) <= 0.005 ? "all square" : owes ? "owes in total" : "gets back in total"}
            </span>
          </span>
          <span className={`text-[16px] font-bold tabular ${toneClass(m.net)}`}>{signedUsd(m.net)}</span>
          {transfers.length > 0 && (isOpen ? <ChevronUp size={16} strokeWidth={2.4} /> : <ChevronDown size={16} strokeWidth={2.4} />)}
        </button>
        {isOpen && transfers.length > 0 && (
          <ul className="space-y-1.5 mt-1">
            {transfers.map((t) => {
              const iPay = t.from === meId;
              return (
                <li key={`${t.from}-${t.to}`} className="ds-row-selected rounded-[12px] flex items-center gap-2 pl-3 pr-1.5 h-[40px]">
                  <span className="flex-1 text-[12px] truncate">
                    {iPay ? "You owe" : `${t.fromUser.name} owes`} {t.to === meId ? "you" : t.toUser.name}
                  </span>
                  <span className={`text-[13px] font-bold tabular ${owes ? "ds-neg" : "ds-pos"}`}>{usd(t.amount)}</span>
                  <span className="w-[86px] flex justify-end">
                    {t.fromUser.removedAt || t.toUser.removedAt ? <span className="text-xs">Removed</span> : (iPay || t.to === meId) && (
                      <button
                        type="button"
                        onClick={() => onSettle({ fromUser: t.fromUser, toUser: t.toUser, amount: t.amount, groupId: group.id })}
                        className="ds-btn ds-btn-pill !bg-white !text-[#1f1f1f] !h-[30px] !text-[11.5px] !px-3.5"
                      >
                        Settle up
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {debtors.length > 0 && (
        <section>
          <h2 className="text-[13px] font-bold ds-neg mb-1.5 px-1">Down Bad Men</h2>
          <ul className="space-y-2">{debtors.map(card)}</ul>
        </section>
      )}
      {creditors.length > 0 && (
        <section>
          <h2 className="text-[13px] font-bold ds-pos mb-1.5 px-1">Up Good Men</h2>
          <ul className="space-y-2">{creditors.map(card)}</ul>
        </section>
      )}
      {square.length > 0 && (
        <section>
          <h2 className="text-[13px] font-bold text-[var(--ds-muted)] mb-1.5 px-1">All square</h2>
          <ul className="space-y-2">{square.map(card)}</ul>
        </section>
      )}
    </div>
  );
}
