"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckIcon } from "../ui/icons";
import { PersonAvatar, Sheet, useMoney } from "../ui/kit";
import SelectAllButton from "../ui/SelectAllButton";
import { evenShares, sharesSplit } from "@/lib/split";

export { evenShares, sharesSplit };

const round2 = (n: number) => Math.round(n * 100) / 100;

export type Member = { id: string; name: string };

/** How the custom tab reads its figures. "shares" is split-only. */
export type ShareUnit = "amount" | "percent" | "shares";

export type ShareResult = {
  /** "simple" = the first tab (one payer / even split), "custom" = the second. */
  mode: "simple" | "custom";
  selected: string[];
  /** Dollar amount per selected person; sums to the total. */
  values: Record<string, number>;
  /** Custom tab's unit, so the sheet reopens the way it was left. */
  unit?: ShareUnit;
  /** Whole-number share count per selected person when unit is "shares". */
  shares?: Record<string, number>;
};

/** Parse a share-count input: whole numbers only, blank counts as 0. */
const shareCount = (s: string | undefined) => {
  const n = parseInt(s ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Paid by / Split with drawer. Both distribute a total across people, so one
 * component serves both:
 *  - kind "payer": Single Person (pick one, they cover it) | Multiple People
 *  - kind "split": Even Split (tick people) | Custom Split
 * The custom tab takes Amount, % or (split only) Shares, where each person
 * gets a whole-number share count and pays total × shares ÷ all shares;
 * 0 shares leaves them out. The bar underneath shows what's accounted
 * for, and Done unlocks only when it all is. Until someone types a figure,
 * the custom tab keeps the total spread evenly over whoever is ticked.
 */
export default function ShareSheet({
  open,
  kind,
  members,
  meId,
  total,
  groupName,
  initial,
  onClose,
  onDone,
}: {
  open: boolean;
  kind: "payer" | "split";
  members: Member[];
  meId: string;
  total: number;
  groupName: string;
  initial: ShareResult;
  onClose: () => void;
  onDone: (r: ShareResult) => void;
}) {
  const money = useMoney();
  const [mode, setMode] = useState<"simple" | "custom">(initial.mode);
  const [selected, setSelected] = useState<string[]>(initial.selected);
  const [unit, setUnit] = useState<ShareUnit>("amount");
  const [raw, setRaw] = useState<Record<string, string>>({});
  // Has a figure been typed in the custom tab? Until then it follows an even split.
  const [typed, setTyped] = useState(false);

  // Reload the draft each time the sheet opens; closing with X discards it.
  useEffect(() => {
    if (!open) return;
    setMode(initial.mode);
    setSelected(initial.selected);
    const reopenShares = kind === "split" && initial.mode === "custom" && initial.unit === "shares" && !!initial.shares;
    setUnit(reopenShares ? "shares" : "amount");
    setTyped(initial.mode === "custom");
    setRaw(
      reopenShares
        ? Object.fromEntries(initial.selected.map((id) => [id, String(initial.shares![id] ?? 0)]))
        : Object.fromEntries(Object.entries(initial.values).map(([k, v]) => [k, v ? v.toFixed(2) : ""]))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const people = useMemo(
    () => [...members].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0)),
    [members, meId]
  );
  const nameOf = (m: Member) => (m.id === meId ? "You" : m.name);

  // Resolved dollars per selected person under the current mode.
  const values = useMemo<Record<string, number>>(() => {
    if (mode === "simple") {
      if (kind === "payer") return selected[0] ? { [selected[0]]: total } : {};
      return evenShares(selected, total);
    }
    if (unit === "shares") {
      return sharesSplit(Object.fromEntries(selected.map((id) => [id, shareCount(raw[id])])), total);
    }
    const out: Record<string, number> = {};
    for (const id of selected) {
      const n = parseFloat(raw[id] ?? "");
      const v = Number.isFinite(n) ? n : 0;
      out[id] = round2(unit === "percent" ? (total * v) / 100 : v);
    }
    // Percentages that add to 100 must land exactly on the total.
    if (unit === "percent" && selected.length) {
      const pct = selected.reduce((s, id) => s + (parseFloat(raw[id] ?? "") || 0), 0);
      if (Math.abs(pct - 100) < 0.001) {
        const last = selected[selected.length - 1];
        out[last] = round2(out[last] + total - Object.values(out).reduce((a, b) => a + b, 0));
      }
    }
    return out;
  }, [mode, kind, selected, total, raw, unit]);

  const accounted = round2(Object.values(values).reduce((a, b) => a + b, 0));
  const left = round2(total - accounted);
  // In shares, someone has to hold a share; the amounts then always balance.
  const balanced = Object.keys(values).length > 0 && Math.abs(left) < 0.01;

  /** Raw inputs for an even split of the total over `ids`, in the current unit. */
  const evenRaw = (ids: string[], u = unit) => {
    if (u === "shares") return Object.fromEntries(ids.map((id) => [id, "1"]));
    const even = evenShares(ids, total);
    return Object.fromEntries(ids.map((id) => [id, u === "percent" ? (total ? round2((even[id] / total) * 100).toString() : "") : even[id].toFixed(2)]));
  };

  const select = (next: string[]) => {
    setSelected(next);
    // With nobody left there are no typed figures to protect: start over evenly.
    const keepTyped = typed && next.length > 0;
    setTyped(keepTyped);
    if (mode === "custom" && !keepTyped) setRaw(evenRaw(next));
    // Someone ticked in shares starts on 1 share (0 would leave them out).
    else if (mode === "custom" && unit === "shares") {
      setRaw((r) => ({ ...r, ...Object.fromEntries(next.filter((id) => !selected.includes(id) && !shareCount(r[id])).map((id) => [id, "1"])) }));
    }
  };

  const toggle = (id: string) => {
    if (mode === "simple" && kind === "payer") return setSelected([id]);
    select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  const switchMode = (next: "simple" | "custom") => {
    if (next === mode) return;
    if (next === "custom") {
      // Start the custom tab from what the simple tab showed, so nothing jumps;
      // ticking more people from there keeps it even until a figure is typed.
      setUnit("amount");
      setTyped(false);
      setRaw(evenRaw(selected, "amount"));
    } else if (kind === "payer") {
      setSelected((s) => (s.length ? [s.reduce((a, b) => ((values[a] ?? 0) >= (values[b] ?? 0) ? a : b))] : [meId]));
    }
    setMode(next);
  };

  const switchUnit = (next: ShareUnit) => {
    if (next === unit) return;
    // Shares can't be read back from amounts: start everyone on 1 share.
    if (next === "shares") {
      setRaw(evenRaw(selected, "shares"));
      return setUnit(next);
    }
    setRaw(
      Object.fromEntries(
        selected.map((id) => {
          const v = values[id] ?? 0;
          return [id, next === "percent" ? (total ? round2((v / total) * 100).toString() : "") : v.toFixed(2)];
        })
      )
    );
    setUnit(next);
  };

  const result = (): ShareResult => {
    if (mode === "custom" && unit === "shares") {
      // 0 shares means not part of the split.
      const counted = selected.filter((id) => shareCount(raw[id]) > 0);
      return { mode, selected: counted, values, unit, shares: Object.fromEntries(counted.map((id) => [id, shareCount(raw[id])])) };
    }
    return { mode, selected, values, unit: mode === "custom" ? unit : undefined };
  };

  const units: ShareUnit[] = kind === "split" ? ["amount", "percent", "shares"] : ["amount", "percent"];
  const unitLabel = { amount: "Amount", percent: "%", shares: "Shares" } as const;
  const multi = !(mode === "simple" && kind === "payer");
  const tabs = kind === "payer" ? ["Single Person", "Multiple People"] : ["Even Split", "Custom Split"];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={kind === "payer" ? "Paid by" : "Split with"}
      footer={
        <button type="button" disabled={!balanced} onClick={() => onDone(result())} aria-label="Done" className="ds-btn ds-btn-primary w-full">
          <CheckIcon size={24} strokeWidth={2.4} />
        </button>
      }
    >
      <div className="ds-segment mb-4">
        {tabs.map((t, i) => {
          const m = i === 0 ? "simple" : "custom";
          return (
            <button key={t} type="button" aria-pressed={mode === m} onClick={() => switchMode(m)}>
              {t}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between mb-3 min-h-[36px]">
        <p className="text-[12px] text-[var(--ds-muted)]">
          {groupName} · Total {money(total)}
        </p>
        {mode === "custom" && (
          <div className={`ds-segment !p-[3px] !rounded-[12px] ${units.length > 2 ? "w-[200px]" : "w-[140px]"}`}>
            {units.map((u) => (
              <button key={u} type="button" aria-pressed={unit === u} onClick={() => switchUnit(u)} className="!h-[30px] !text-[11.5px] !rounded-[9px]">
                {unitLabel[u]}
              </button>
            ))}
          </div>
        )}
      </div>

      {multi && (
        <div className="flex items-center justify-between mb-2">
          <p className="text-[12px] text-[var(--ds-muted)]">
            {selected.length} of {people.length} selected
          </p>
          <SelectAllButton ids={people.map((m) => m.id)} selected={selected} onChange={select} />
        </div>
      )}
      <ul className="-mx-1.5 space-y-2">
        {people.map((m) => {
          const on = selected.includes(m.id);
          return (
            <li
              key={m.id}
              className={`flex items-center gap-3 px-3 h-[60px] rounded-[16px] border ds-option-row ${on ? "ds-row-selected" : ""}`}
            >
              {multi && (
                <button type="button" onClick={() => toggle(m.id)} aria-pressed={on} aria-label={`Include ${nameOf(m)}`} className="shrink-0">
                  <Box on={on} />
                </button>
              )}
              <button type="button" onClick={() => toggle(m.id)} className="flex-1 flex items-center gap-3 min-w-0 h-full text-left">
                <PersonAvatar name={m.name} size={38} />
                <span className={`flex-1 truncate text-[14px] ${on ? "font-bold" : ""}`}>{nameOf(m)}</span>
              </button>
              {!multi && on && <Box on />}
              {mode === "simple" && kind === "split" && on && (
                <span className="text-[15px] font-bold tabular">{money(values[m.id] ?? 0)}</span>
              )}
              {mode === "custom" && unit === "shares" && on && (
                <span className="text-[13px] font-bold tabular text-[var(--ds-muted)]">{money(values[m.id] ?? 0)}</span>
              )}
              {mode === "custom" && (
                <label className={unit === "shares" ? "w-[64px]" : "w-[96px]"}>
                  <span className="sr-only">{nameOf(m)}&apos;s {unit === "amount" ? "amount" : unit === "percent" ? "percent" : "shares"}</span>
                  <input
                    inputMode={unit === "shares" ? "numeric" : "decimal"}
                    disabled={!on}
                    value={on ? raw[m.id] ?? "" : ""}
                    placeholder={unit === "amount" ? money(0) : unit === "percent" ? "0%" : "0"}
                    onChange={(e) => {
                      setTyped(true);
                      setRaw((r) => ({ ...r, [m.id]: e.target.value.replace(unit === "shares" ? /\D/g : /[^\d.]/g, "").slice(0, unit === "shares" ? 3 : undefined) }));
                    }}
                    className="w-full h-10 rounded-[12px] border border-[var(--ds-field-stroke)] bg-[var(--ds-field)] px-3 text-right text-[14px] font-bold text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] disabled:opacity-40 outline-none focus:border-[var(--ds-ink)]"
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-6">
        <div className="h-[6px] rounded-full bg-[var(--ds-field-stroke)] overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{ width: `${total ? Math.min(100, (accounted / total) * 100) : 0}%`, background: left < -0.005 ? "var(--color-negative)" : "var(--color-positive)" }}
          />
        </div>
        <div className="flex justify-between mt-2 text-[12px] font-bold">
          <span className="ds-pos">{money(accounted)} accounted for</span>
          <span className={Math.abs(left) < 0.01 ? "text-[var(--ds-muted)]" : "ds-neg"}>
            {left < -0.005 ? `${money(left)} over` : `${money(left)} unaccounted`}
          </span>
        </div>
      </div>
    </Sheet>
  );
}

function Box({ on }: { on: boolean }) {
  return (
    <span
      className="w-6 h-6 rounded-[6px] flex items-center justify-center"
      style={on ? { background: "var(--ds-primary)", color: "var(--ds-on-primary)" } : { border: "1.5px solid var(--ds-disabled)", background: "var(--ds-field)" }}
    >
      {on && <CheckIcon size={15} strokeWidth={2.6} />}
    </span>
  );
}
