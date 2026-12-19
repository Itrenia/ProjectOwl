"use client";

import { formatMoney, isForeign } from "@/lib/currency";
import type { TransactionWithDetails } from "@/lib/actions/transactions";
import { usd } from "./ui/kit";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-04" → { mon: "DEC", day: 4, heading: "December 2026" } (no timezone shift). */
export function dateParts(ymd: string) {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return { mon: MONTHS[m - 1], day: d, heading: `${MONTH_NAMES[m - 1]} ${y}` };
}

/** Your position in one transaction: what you put in less your share. */
export function yourNetIn(tx: TransactionWithDetails, meId: string): { involved: boolean; net: number } {
  const paid =
    tx.payers?.length > 0
      ? tx.payers.filter((p) => p.user?.id === meId).reduce((s, p) => s + p.amountPaid, 0)
      : tx.paidByUserId === meId
        ? tx.totalAmount
        : 0;
  const share = tx.participants.find((p) => p.user.id === meId)?.shareAmount ?? 0;
  return { involved: paid > 0 || share > 0, net: Math.round((paid - share) * 100) / 100 };
}

/** Group a date-sorted list under "December 2026"-style headings. */
export function byMonth<T extends { transactionDate: string }>(list: T[]): [string, T[]][] {
  const out: [string, T[]][] = [];
  for (const tx of list) {
    const h = dateParts(tx.transactionDate).heading;
    const last = out[out.length - 1];
    if (last && last[0] === h) last[1].push(tx);
    else out.push([h, [tx]]);
  }
  return out;
}

/**
 * One expense in a list: date tile, title, "Sam paid $80.00", and your side
 * of it on the right.
 */
export default function TxRow({
  tx,
  meId,
  onClick,
  showGroup = false,
}: {
  tx: TransactionWithDetails;
  meId: string;
  onClick: () => void;
  showGroup?: boolean;
}) {
  const { mon, day } = dateParts(tx.transactionDate);
  const { involved, net } = yourNetIn(tx, meId);
  const payerName = tx.paidByUser?.id === meId ? "You" : tx.paidByUser?.name ?? "Someone";
  const multi = (tx.payers?.length ?? 0) > 1;
  const isPayment = tx.type === "payment";
  const to = isPayment ? tx.participants[0]?.user : undefined;

  let label: string;
  let amount: string | null = null;
  let tone = "";
  if (!involved) label = "not involved";
  else if (net > 0.005) {
    label = isPayment ? "you paid" : "you're owed";
    amount = `+${usd(net)}`;
    tone = "ds-pos";
  } else if (net < -0.005) {
    label = isPayment ? "you received" : "you owe";
    amount = `-${usd(net)}`;
    tone = "ds-neg";
  } else label = "even";

  return (
    <button type="button" onClick={onClick} className="ds-card w-full flex items-center gap-3 p-2 pr-3 text-left !rounded-[16px]">
      <span className="w-11 h-11 shrink-0 rounded-[12px] bg-[rgb(186_200_224/0.6)] flex flex-col items-center justify-center text-[#1f1f1f]">
        <span className="text-[9px] leading-none">{mon}</span>
        <span className="text-[17px] font-bold leading-tight">{day}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-bold truncate">
          {isPayment ? `${payerName} paid ${to?.id === meId ? "you" : to?.name ?? "someone"}` : tx.title}
        </span>
        <span className="block text-[11.5px] text-[var(--ds-muted)] truncate">
          {multi ? `${tx.payers.length} people paid` : `${payerName} paid`}{" "}
          {isForeign(tx.currency) && tx.originalAmount != null ? formatMoney(tx.originalAmount, tx.currency) : usd(tx.totalAmount)}
          {showGroup && tx.groupName ? ` · ${tx.groupName}` : ""}
        </span>
      </span>
      <span className="text-right shrink-0">
        <span className={`block text-[10.5px] ${amount ? tone : "text-[var(--ds-muted)]"}`}>{label}</span>
        {amount && <span className={`block text-[16px] font-bold tabular ${tone}`}>{amount}</span>}
      </span>
    </button>
  );
}
