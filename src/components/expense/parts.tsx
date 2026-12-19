"use client";

import type { ReactNode } from "react";
import { CheckIcon, ChevronDown, LockIcon, SparkleIcon } from "../ui/icons";
import { PersonAvatar, useMoney } from "../ui/kit";

/**
 * The big AMOUNT card. `onTap` makes it a button (opens the calculator).
 * `needed` marks it as a required field that's still empty.
 */
export function AmountCard({
  amount,
  hint,
  hintTone = "",
  onTap,
  needed = false,
}: {
  amount: number;
  hint: ReactNode;
  hintTone?: string;
  onTap?: () => void;
  needed?: boolean;
}) {
  const money = useMoney();
  const body = (
    <>
      <p className="text-[11px] font-bold tracking-wide text-[var(--ds-muted)]">
        AMOUNT{needed && <RequiredTag className="ml-2 align-middle" />}
      </p>
      <p className={`text-[48px] font-bold leading-tight tabular ${amount > 0 ? "" : "opacity-40"}`} data-money>
        {money(amount)}
      </p>
      <p className={`text-[12px] ${needed ? "font-bold" : ""} ${hintTone || (needed ? "" : "text-[var(--ds-muted)]")}`}>{hint}</p>
    </>
  );
  return onTap ? (
    <button type="button" onClick={onTap} className={`ds-card w-full py-6 text-center block ${needed ? "ds-needs" : ""}`}>
      {body}
    </button>
  ) : (
    <div className="ds-card w-full py-6 text-center">{body}</div>
  );
}

/** Small "Required" pill shown beside a field that still needs filling. */
export function RequiredTag({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-block rounded-full px-2 py-[1px] text-[10px] font-bold tracking-normal bg-[var(--ds-primary)] text-[var(--ds-on-primary)] ${className}`}>
      Required
    </span>
  );
}

/**
 * Field label. `status` adds a right-hand marker: "required" while the field
 * is empty, "done" (a check) once it's filled.
 */
export function FieldLabel({ children, status }: { children: ReactNode; status?: "required" | "done" }) {
  return (
    <p className="text-[13px] font-bold mb-2 px-1 flex items-center justify-between gap-2">
      <span>{children}</span>
      {status === "required" && <RequiredTag />}
      {status === "done" && <CheckIcon size={15} strokeWidth={2.4} className="text-[var(--ds-muted)]" />}
    </p>
  );
}

/** "Paid by [You] and [Split evenly (4)]" card. */
export function PaidSplitCard({
  payerName,
  payerAvatarName,
  payerCount,
  onPayer,
  splitLabel,
  splitByAI = false,
  splitHint,
  splitWarn = false,
  splitNeeded = false,
  splitPeople = [],
  lockedHint,
  onSplit,
}: {
  payerName: string;
  /** Real name for the avatar initial when payerName is "You". */
  payerAvatarName?: string;
  payerCount: number;
  onPayer?: () => void;
  splitLabel: string;
  splitByAI?: boolean;
  splitHint?: string;
  splitWarn?: boolean;
  /** No split chosen yet: outline the split chip as the next thing to fill. */
  splitNeeded?: boolean;
  /** Everyone in the split: label for the text ("You"), name for the avatar. */
  splitPeople?: { label: string; name: string }[];
  /** Set when both chips are unusable; shown under the card with a lock. */
  lockedHint?: string;
  onSplit?: () => void;
}) {
  const chip = "h-[40px] rounded-[16px] bg-white border border-[rgb(31_31_31/0.1)] flex items-center text-[#1f1f1f]";
  const locked = !!lockedHint;
  const people = splitPeople.length > 0;
  return (
    <>
    <div className={`ds-card !rounded-[20px] px-4 py-4 ${locked ? "ds-locked" : ""}`} aria-disabled={locked || undefined}>
    <div className="flex items-center gap-3">
      <span className="text-[12px] text-[var(--ds-muted)]">Paid by</span>
      <button type="button" onClick={onPayer} disabled={!onPayer} className={`${chip} gap-2 pl-1.5 pr-4`}>
        <PersonAvatar name={payerAvatarName ?? payerName} size={28} />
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
        className={`flex-1 min-w-0 ${chip} justify-center px-3 ${splitWarn ? "!border-[1.5px] !border-[#9E3B32]" : splitNeeded && !locked ? "!border-[1.5px] !border-dashed !border-[rgb(31_31_31/0.55)]" : ""}`}
        style={splitByAI ? { background: "linear-gradient(135deg, #BAC8E0, #E4E2EA)", border: "1px solid rgb(255 255 255 / 0.8)" } : undefined}
      >
        {splitByAI ? (
          <span className="flex items-center gap-2 min-w-0">
            <SparkleIcon size={20} />
            <span className="text-left leading-tight min-w-0">
              <span className="block text-[11.5px] font-bold">Split by ItreAI</span>
              {splitHint && <span className="block text-[9.5px] text-[rgb(31_31_31/0.6)]">{splitHint}</span>}
            </span>
          </span>
        ) : (
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-center leading-tight min-w-0">
              <span className="block text-[12.5px] font-bold truncate">{splitLabel}</span>
              {splitHint && <span className="block text-[9.5px] text-[rgb(31_31_31/0.6)]">{splitHint}</span>}
            </span>
            {onSplit && <ChevronDown size={14} strokeWidth={2.4} className="shrink-0 text-[rgb(31_31_31/0.55)]" />}
          </span>
        )}
      </button>
    </div>
    {people && (
      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-[var(--ds-field-stroke)]">
        <span className="flex shrink-0">
          {splitPeople.slice(0, 4).map((p, k) => (
            <span key={`${p.name}-${k}`} className={k ? "-ml-2" : ""}>
              <PersonAvatar name={p.name} size={22} />
            </span>
          ))}
        </span>
        <span className="text-[12px] text-[var(--ds-muted)] min-w-0 truncate">
          Split between <span className="font-bold text-[var(--ds-ink)]">{nameList(splitPeople.map((p) => p.label), 3)}</span>
        </span>
      </div>
    )}
    </div>
    {locked && (
      <p className="flex items-center justify-center gap-1.5 text-[12px] text-[var(--ds-muted)] mt-2">
        <LockIcon size={13} strokeWidth={2} />
        {lockedHint}
      </p>
    )}
    </>
  );
}

/** "You, Lim and Yuki" / "You, Lim +3". */
export function nameList(names: string[], max = 2) {
  if (names.length <= max + 1) return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
  return `${names.slice(0, max).join(", ")} +${names.length - max}`;
}
