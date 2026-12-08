"use client";

import type { TransactionWithDetails } from "@/lib/actions/transactions";
import TxRow, { byMonth } from "../TxRow";

export default function ExpensesTab({
  txs,
  meId,
  onOpen,
  onAdd,
}: {
  txs: TransactionWithDetails[];
  meId: string;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  if (txs.length === 0) {
    return (
      <div className="ds-card p-6 text-center">
        <p className="text-[15px] font-bold">No expenses yet</p>
        <p className="text-[13px] text-[var(--ds-muted)] mt-1 mb-4">Add the first one and ItreSplit does the maths.</p>
        <button type="button" onClick={onAdd} className="ds-btn ds-btn-primary !h-11 !text-[14px]">Add an expense</button>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {byMonth(txs).map(([month, list]) => (
        <section key={month}>
          <h2 className="text-[13px] font-bold mb-2 px-1">{month}</h2>
          <ul className="space-y-1.5">
            {list.map((tx) => (
              <li key={tx.id}>
                <TxRow tx={tx} meId={meId} onClick={() => onOpen(tx.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
