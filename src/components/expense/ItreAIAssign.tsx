"use client";

import { useMemo, useRef, useState } from "react";
import { lineAmount, netAdjustment, type AdjustmentKey, type Adjustments } from "@/lib/adjustments";
import { computeAllocation, toggleAssignees, unitKey, type AllocItem, type UnitState } from "@/lib/allocation";
import { tapLight } from "@/lib/haptics";
import GroupSelect, { type GroupOption } from "../ui/GroupSelect";
import { CheckIcon, ChevronDown, ChevronUp, PencilIcon } from "../ui/icons";
import { CancelButton, useMoney } from "../ui/kit";
import Calculator from "./Calculator";
import type { Member } from "./ShareSheet";

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ItreAIResult {
  items: AllocItem[];
  unitState: UnitState;
  adjustments: Adjustments;
  /** Item value per person per item (index matches items). */
  assignmentsByItem: { userId: string; shareAmount: number }[][];
  /** What each person owes, tax and discount included. Only people with a share. */
  totals: Record<string, number>;
  /** Items + tax + others − discount. */
  total: number;
  /** The total printed on the receipt, as scanned or corrected. */
  receiptTotal: number;
}

/** What the calculator is editing: a tax/discount line, an item's price, or the printed total. */
type EditTarget = { kind: "adj"; key: AdjustmentKey } | { kind: "item"; index: number } | { kind: "receipt" };

const isFree = (it: AllocItem) => Math.abs(it.price) < 0.005;

const ADJ: { key: AdjustmentKey; label: string; sign: 1 | -1 }[] = [
  { key: "tax", label: "Tax", sign: 1 },
  { key: "discount", label: "Discounts", sign: -1 },
  { key: "misc", label: "Others", sign: 1 },
];

/**
 * "ItreAI Expense": the scanned items, claimed person by person. Pick who
 * you're assigning for (one or several people), then tap what they had; with
 * several selected, one tap splits the item evenly between them and a second
 * tap takes them all off. A multi-quantity item splits
 * into units under its chevron; tapping the item claims every unit, tapping a
 * unit claims just that one. Prices shown include each item's slice of tax,
 * discount and others, with the receipt price as "Base" (tap it to correct a
 * misread). $0 items need no one. Done unlocks once every priced unit has
 * someone on it and the grand total matches the total printed on the receipt.
 */
export default function ItreAIAssign({
  groups,
  groupId,
  onGroupChange,
  members,
  meId,
  items: initialItems,
  initialUnitState = {},
  initialAdjustments,
  initialReceiptTotal,
  scanned,
  onCancel,
  onDone,
}: {
  groups: GroupOption[];
  groupId: string;
  onGroupChange: (id: string) => void;
  members: Member[];
  meId: string;
  items: AllocItem[];
  initialUnitState?: UnitState;
  initialAdjustments: Adjustments;
  /** Total printed on the receipt. Omit when unknown; the check is then skipped. */
  initialReceiptTotal?: number;
  /** The values as ItreAI read them, for "Reset to default". */
  scanned: { items: AllocItem[]; adjustments: Adjustments; receiptTotal?: number };
  onCancel: () => void;
  onDone: (r: ItreAIResult) => void;
}) {
  const money = useMoney();
  const [selected, setSelected] = useState<string[]>([]);
  const active = selected.length > 0;
  const toggleSelected = (id: string) => {
    tapLight();
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const [nudge, setNudge] = useState(0);
  const pickerRef = useRef<HTMLElement>(null);
  /** Tapped an item before choosing who for: point back at the people row. */
  const askWho = () => {
    pickerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setNudge((n) => n + 1);
  };
  const [units, setUnits] = useState<UnitState>(initialUnitState);
  const [adjustments, setAdjustments] = useState<Adjustments>(initialAdjustments);
  const [items, setItems] = useState<AllocItem[]>(initialItems);
  const [receiptTotal, setReceiptTotal] = useState<number | null>(initialReceiptTotal ?? null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<EditTarget | null>(null);

  const people = useMemo(() => [...members].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0)), [members, meId]);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
  /** Selected people in picker order, so the header reads the same as the chips. */
  const selectedNames = people.filter((p) => selected.includes(p.id)).map((p) => p.name);
  const joinNames = (names: string[]) =>
    names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

  const subtotal = round2(items.reduce((s, it) => s + it.price, 0));
  const adjustmentTotal = netAdjustment(adjustments, subtotal);
  const grand = round2(subtotal + adjustmentTotal);
  const alloc = useMemo(() => computeAllocation(items, units, adjustmentTotal), [items, units, adjustmentTotal]);
  const edited =
    items.some((it, i) => Math.abs(it.price - (scanned.items[i]?.price ?? it.price)) >= 0.005) ||
    JSON.stringify(adjustments) !== JSON.stringify(scanned.adjustments) ||
    (receiptTotal ?? null) !== (scanned.receiptTotal ?? null);
  const restore = () => {
    tapLight();
    setItems(scanned.items);
    setAdjustments(scanned.adjustments);
    setReceiptTotal(scanned.receiptTotal ?? null);
  };
  const hasAdjustment = Math.abs(adjustmentTotal) >= 0.005;
  const tallyGap = receiptTotal === null ? 0 : round2(grand - receiptTotal);
  const tallies = Math.abs(tallyGap) < 0.01;

  const toggleUnit = (i: number, u: number) => {
    if (!active) return askWho();
    tapLight();
    setUnits((prev) => toggleAssignees(prev, [unitKey(i, u)], selected));
  };

  const toggleItem = (i: number) => {
    if (!active) return askWho();
    tapLight();
    const keys = Array.from({ length: items[i].cnt ?? 1 }, (_, u) => unitKey(i, u));
    setUnits((prev) => toggleAssignees(prev, keys, selected));
  };

  const claimedUnits = (i: number) => Array.from({ length: items[i].cnt ?? 1 }, (_, u) => units[unitKey(i, u)] ?? []).filter((a) => a.length > 0).length;

  /** Chip text for an item: who's on it, with ×n when they hold only some units. */
  const claimChips = (i: number, only?: number) => {
    const cnt = items[i].cnt ?? 1;
    const unitIdx = only === undefined ? Array.from({ length: cnt }, (_, u) => u) : [only];
    const counts = new Map<string, number>();
    for (const u of unitIdx) for (const id of units[unitKey(i, u)] ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
    if (counts.size === 0) return ["Unclaimed"];
    return [...counts].map(([id, n]) => (n === unitIdx.length ? nameOf(id) : `${nameOf(id)} ×${n}`));
  };

  const done = () => {
    const totals: Record<string, number> = {};
    for (const [id, v] of Object.entries(alloc.totals)) if (v > 0.004) totals[id] = v;
    onDone({ items, unitState: units, adjustments, assignmentsByItem: alloc.assignmentsByItem, totals, total: grand, receiptTotal: receiptTotal ?? grand });
  };

  const editLine = editing?.kind === "adj" ? adjustments[editing.key] : null;
  const calc =
    editing?.kind === "item"
      ? { title: `${items[editing.index].nm} price`, value: items[editing.index].price }
      : editing?.kind === "receipt"
        ? { title: "Receipt total", value: receiptTotal ?? grand }
        : editing?.kind === "adj"
          ? { title: ADJ.find((a) => a.key === editing.key)!.label, value: editLine!.mode === "amount" ? editLine!.value : lineAmount(editLine!, subtotal) }
          : { title: "Amount", value: 0 };
  const applyCalc = (v: number) => {
    if (editing?.kind === "item") setItems((list) => list.map((it, i) => (i === editing.index ? { ...it, price: v } : it)));
    else if (editing?.kind === "receipt") setReceiptTotal(v);
    else if (editing?.kind === "adj") setAdjustments((a) => ({ ...a, [editing.key]: { mode: "amount", value: v } }));
    setEditing(null);
  };
  const blocker =
    alloc.unassignedUnits > 0 ? `Done (${alloc.unassignedUnits} unclaimed)` : !tallies ? "Done (totals don't match)" : null;

  return (
    <div className="ds-canvas fixed inset-0 z-[55] overflow-y-auto">
      <div className="ds-page" style={{ paddingTop: "calc(var(--top-clearance) + 24px)", paddingBottom: "calc(24px + env(safe-area-inset-bottom, 0px))" }}>
        <div className="flex items-center justify-between mb-4">
          <h1 className="ds-title">ItreAI Expense</h1>
          <CancelButton onClick={onCancel} />
        </div>

        {/* Group + who we're assigning for */}
        <section
          ref={pickerRef}
          key={nudge}
          className={`ds-card p-4 pb-2 mb-3 relative z-10 scroll-mt-4 ${active ? "" : "ds-needs"} ${nudge ? "ds-nudge" : ""}`}
        >
          <div className="flex items-center gap-4 pb-3 border-b border-[var(--ds-field-stroke)]">
            <div className="flex-1 min-w-0">
              <GroupSelect groups={groups} value={groupId} onChange={onGroupChange} variant="inline" menuClassName="left-[-8px] top-[calc(100%+8px)] w-[250px]" />
            </div>
            <div className="w-px self-stretch bg-[var(--ds-field-stroke)]" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-[var(--ds-muted)]">Assigning for</p>
                {active && (
                  <button
                    type="button"
                    onClick={() => { tapLight(); setSelected([]); }}
                    className="text-[11px] font-bold text-[var(--ds-muted)] underline-offset-2 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="text-[14px] font-bold truncate" title={selectedNames.join(", ")}>
                {active ? selectedNames.join(", ") : "Tap names below"}
              </p>
            </div>
          </div>
          {!active && (
            <p className="flex items-center gap-2 text-[12.5px] font-bold pt-3">
              <span className="w-5 h-5 rounded-full bg-[var(--ds-primary)] text-[var(--ds-on-primary)] text-[11px] flex items-center justify-center">1</span>
              Choose who you&apos;re assigning for (pick several to share)
            </p>
          )}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-2 pb-2 -mx-2 px-1">
            {people.map((p) => {
              const on = selected.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggleSelected(p.id)}
                  aria-pressed={on}
                  className="shrink-0 min-w-[78px] px-2 py-1.5 rounded-[12px] text-center border"
                  style={
                    on
                      ? { background: "#1f1f1f", color: "#f5f4f7", borderColor: "#1f1f1f" }
                      : { background: "var(--ds-field)", borderColor: "var(--ds-field-stroke)" }
                  }
                >
                  <span className="flex items-center justify-center gap-1 text-[12px] font-bold">
                    {on && <CheckIcon size={12} strokeWidth={3} />}
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className={`block text-[11px] tabular ${on ? "" : "text-[var(--ds-muted)]"}`}>{money(alloc.totals[p.id] ?? 0)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Items */}
        <section className="ds-card px-4 py-1 mb-3">
          <div className="flex items-center justify-between gap-3 pt-3">
            <span className="text-[13px] font-bold">Items</span>
            <button
              type="button"
              onClick={restore}
              disabled={!edited}
              title={edited ? "Put prices, tax, discounts and the receipt total back to what ItreAI scanned" : "Nothing changed yet"}
              className="ds-btn ds-btn-ghost !h-8 !px-3 !text-[12px] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Reset to default
            </button>
          </div>
          <div className="pt-2 -mb-1 space-y-1">
            <p className="text-[11.5px] text-[var(--ds-muted)]">
              {selected.length > 1 ? (
                <>
                  One tap splits an item evenly between{" "}
                  <span className="font-bold text-[var(--ds-ink)]">{joinNames(selectedNames)}</span>. Tap again to take them off.
                </>
              ) : active ? (
                <>
                  Tap what <span className="font-bold text-[var(--ds-ink)]">{selectedNames[0]}</span> had. Pick more names above to share an item.
                </>
              ) : (
                <>
                  <span className="font-bold text-[var(--ds-ink)]">2.</span> Then tap the items they had.
                </>
              )}
            </p>
            {hasAdjustment && (
              <p className="text-[11.5px] text-[var(--ds-muted)]">
                <span className="font-bold text-[var(--ds-ink)]">Bold prices include tax and discounts.</span> Base is the price on the receipt; tap it to fix.
              </p>
            )}
          </div>
          <ul>
            {items.map((it, i) => {
              const cnt = it.cnt ?? 1;
              const claimed = claimedUnits(i);
              const free = isFree(it);
              const mine = active && Array.from({ length: cnt }, (_, u) => units[unitKey(i, u)] ?? []).some((a) => selected.every((id) => a.includes(id)));
              const pill =
                free && claimed === 0
                  ? "bg-[rgb(31_31_31/0.05)] text-[var(--ds-faint)]"
                  : claimed === 0
                  ? "bg-[rgb(31_31_31/0.08)] text-[var(--ds-muted)]"
                  : claimed === cnt
                    ? "bg-[rgb(47_107_79/0.15)] text-[#2F6B4F]"
                    : "bg-[rgb(208_190_163/0.6)] text-[#1f1f1f]";
              const isOpen = expanded.has(i);
              const shown = round2(it.price + (alloc.itemAdjustments[i] ?? 0));
              return (
                <li key={i} className="border-b border-[var(--ds-field-stroke)] last:border-b-0">
                  <div className="relative flex items-start gap-2 py-3">
                    {mine && <span className="absolute -left-4 top-3 bottom-3 w-[3px] rounded-full bg-[#BAC8E0]" />}
                    <button type="button" onClick={() => toggleItem(i)} className="flex-1 min-w-0 text-left">
                      <span className="block text-[14px] font-bold truncate">{it.nm}</span>
                      <span className="block text-[11px] text-[var(--ds-muted)]">Qty {cnt}</span>
                      <span className="flex flex-wrap gap-1 mt-1.5">
                        {free && claimed === 0 ? (
                          <span className="h-5 px-2 rounded-full text-[10.5px] flex items-center text-[var(--ds-muted)] bg-[rgb(31_31_31/0.05)]">Free · no need to assign</span>
                        ) : (
                          claimChips(i).map((c) => (
                            <span key={c} className="h-5 px-2 rounded-full border border-[rgb(31_31_31/0.25)] bg-white/70 text-[10.5px] flex items-center text-[#1f1f1f]">{c}</span>
                          ))
                        )}
                      </span>
                    </button>
                    <button type="button" onClick={() => toggleItem(i)} className={`mt-1 h-6 px-3 rounded-full text-[11px] font-bold ${pill}`}>
                      {free && claimed === 0 ? "Free" : `${claimed}/${cnt} claimed`}
                    </button>
                    <div className="w-[78px] text-right shrink-0">
                      <p className="text-[15px] font-bold tabular leading-tight">{money(shown)}</p>
                      {hasAdjustment && <p className="text-[9.5px] font-bold text-[var(--ds-muted)] leading-tight mb-0.5">incl. tax &amp; disc.</p>}
                      <button
                        type="button"
                        onClick={() => setEditing({ kind: "item", index: i })}
                        aria-label={`Edit ${it.nm} price`}
                        className="inline-flex items-center gap-1 text-[10.5px] text-[var(--ds-muted)] tabular underline decoration-dotted underline-offset-2"
                      >
                        <PencilIcon size={10} />
                        Base {money(it.price)}
                      </button>
                      {cnt > 1 && (
                        <button
                          type="button"
                          aria-label={isOpen ? "Hide units" : "Show units"}
                          onClick={() => setExpanded((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })}
                          className="mt-1 inline-flex"
                        >
                          {isOpen ? <ChevronUp size={18} strokeWidth={2.4} /> : <ChevronDown size={18} strokeWidth={2.4} />}
                        </button>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <ul className="pl-4 pb-1">
                      {Array.from({ length: cnt }, (_, u) => (
                        <li key={u} className="border-t border-[var(--ds-field-stroke)]">
                          <button type="button" onClick={() => toggleUnit(i, u)} className="w-full flex items-start gap-2 py-2.5 text-left">
                            <span className="flex-1 min-w-0">
                              <span className="block text-[13px] font-bold">{it.nm} #{u + 1}</span>
                              <span className="block text-[10.5px] text-[var(--ds-muted)]">Qty 1</span>
                              <span className="flex flex-wrap gap-1 mt-1">
                                {claimChips(i, u).map((c) => (
                                  <span key={c} className="h-5 px-2 rounded-full border border-[rgb(31_31_31/0.25)] bg-white/70 text-[10px] flex items-center text-[#1f1f1f]">{c}</span>
                                ))}
                              </span>
                            </span>
                            <span className="w-[78px] text-right">
                              <span className="block text-[13px] font-bold tabular">{money(shown / cnt)}</span>
                              {hasAdjustment && <span className="block text-[9px] font-bold text-[var(--ds-muted)]">incl. tax &amp; disc.</span>}
                              <span className="block text-[10px] text-[var(--ds-muted)] tabular">Base {money(it.price / cnt)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {/* Totals */}
        <section className="ds-card p-4 mb-4">
          <div className="flex justify-between text-[13px] mb-3">
            <span className="text-[var(--ds-muted)]">Receipt sub-total</span>
            <span className="font-bold tabular">{money(subtotal)}</span>
          </div>
          <div className="grid grid-cols-3 gap-3 pb-3 border-b border-[var(--ds-field-stroke)]">
            {ADJ.map(({ key, label, sign }) => {
              const v = lineAmount(adjustments[key], subtotal);
              return (
                <button key={key} type="button" onClick={() => setEditing({ kind: "adj", key })} className="text-left">
                  <span className="block text-[11px] font-bold mb-2">{label}</span>
                  <span className="flex items-center justify-between border-b border-[rgb(31_31_31/0.3)] pb-1.5">
                    <PencilIcon size={13} />
                    <span className="text-[13px] font-bold tabular">
                      {sign < 0 && v > 0 ? "-" : ""}
                      {money(v)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-between items-center pt-3">
            <span className="text-[15px] font-bold">Grand total</span>
            <span className="text-[22px] font-bold tabular">{money(grand)}</span>
          </div>
          {receiptTotal !== null && (
            <>
              <button
                type="button"
                onClick={() => setEditing({ kind: "receipt" })}
                className="w-full flex justify-between items-center mt-2 text-[13px]"
              >
                <span className="text-[var(--ds-muted)]">Total on receipt</span>
                <span className="flex items-center gap-1.5 font-bold tabular border-b border-[rgb(31_31_31/0.3)] pb-0.5">
                  <PencilIcon size={12} />
                  {money(receiptTotal)}
                </span>
              </button>
              {tallies ? (
                <p className="flex items-center gap-1.5 text-[12px] font-bold ds-pos mt-3">
                  <CheckIcon size={14} strokeWidth={2.6} />
                  Items, tax and discounts add up to the receipt total
                </p>
              ) : (
                <div role="alert" className="mt-3 rounded-[12px] border-[1.5px] border-[#9E3B32] px-3 py-2.5 text-[12px]">
                  <p className="font-bold ds-neg">
                    {money(Math.abs(tallyGap))} {tallyGap > 0 ? "more" : "less"} than the receipt total
                  </p>
                  <p className="text-[var(--ds-muted)] mt-0.5">
                    Tap a price, tax or discount to fix a misread, or correct the receipt total if that&apos;s what&apos;s wrong.
                  </p>
                </div>
              )}
            </>
          )}
        </section>

        <button type="button" onClick={done} disabled={!!blocker} aria-label={blocker ?? "Done"} className="ds-btn ds-btn-primary w-full">
          {blocker ?? <CheckIcon size={24} strokeWidth={2.4} />}
        </button>
      </div>

      <Calculator open={!!editing} title={calc.title} value={calc.value} onClose={() => setEditing(null)} onDone={applyCalc} />
    </div>
  );
}
