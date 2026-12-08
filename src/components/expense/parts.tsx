"use client";

import type { ReactNode } from "react";
import { SparkleIcon } from "../ui/icons";
import { PersonAvatar, usd } from "../ui/kit";

/** The big AMOUNT card. `onTap` makes it a button (opens the calculator). */
export function AmountCard({ amount, hint, hintTone = "", onTap }: { amount: number; hint: ReactNode; hintTone?: string; onTap?: () => void }) {
  const body = (
    <>
      <p className="text-[11px] font-bold tracking-wide text-[var(--ds-muted)]">AMOUNT</p>
      <p className={`text-[48px] font-bold leading-tight tabular ${amount > 0 ? "" : "opacity-40"}`} data-money>
        {usd(amount)}
      </p>
      <p className={`text-[12px] ${hintTone || "text-[var(--ds-muted)]"}`}>{hint}</p>
    </>
  );
  return onTap ? (
    <button type="button" onClick={onTap} className="ds-card w-full py-6 text-center block">
      {body}
    </button>
  ) : (
    <div className="ds-card w-full py-6 text-center">{body}</div>
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="text-[13px] font-bold mb-2 px-1">{children}</p>;
}

/** "Paid by [You] and [Split evenly (4)]" card. */
export function PaidSplitCard({
  payerName,
  payerCount,
  onPayer,
  splitLabel,
  splitByAI = false,
  splitHint,
  splitWarn = false,
  onSplit,
}: {
  payerName: string;
  payerCount: number;
  onPayer?: () => void;
  splitLabel: string;
  splitByAI?: boolean;
  splitHint?: string;
  splitWarn?: boolean;
  onSplit?: () => void;
}) {
  const chip = "h-[40px] rounded-[16px] bg-white border border-[rgb(31_31_31/0.1)] flex items-center text-[#1f1f1f]";
  return (
    <div className="ds-card !rounded-[20px] flex items-center gap-3 px-4 py-4">
      <span className="text-[12px] text-[var(--ds-muted)]">Paid by</span>
      <button type="button" onClick={onPayer} disabled={!onPayer} className={`${chip} gap-2 pl-1.5 pr-4`}>
        <PersonAvatar name={payerName} size={28} />
        <span className="text-[12.5px] font-bold">
          {payerName}
          {payerCount > 1 ? ` +${payerCount - 1}` : ""}
        </span>
      </button>
      <span className="text-[12px] text-[var(--ds-muted)]">and</span>
      <button
        type="button"
        onClick={onSplit}
        disabled={!onSplit}
        className={`flex-1 ${chip} justify-center px-3 ${splitWarn ? "!border-[1.5px] !border-[#9E3B32]" : ""}`}
        style={splitByAI ? { background: "linear-gradient(135deg, #BAC8E0, #E4E2EA)", border: "1px solid rgb(255 255 255 / 0.8)" } : undefined}
      >
        {splitByAI ? (
          <span className="flex items-center gap-2">
            <SparkleIcon size={20} />
            <span className="text-left leading-tight">
              <span className="block text-[11.5px] font-bold">Split by ItreAI</span>
              {splitHint && <span className="block text-[9.5px] text-[rgb(31_31_31/0.6)]">{splitHint}</span>}
            </span>
          </span>
        ) : (
          <span className="text-[12.5px] font-bold">{splitLabel}</span>
        )}
      </button>
    </div>
  );
}
