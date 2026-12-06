"use client";

import { useState } from "react";
import { CalendarIcon, ChevronLeft, ChevronRight } from "../ui/icons";
import { Menu } from "../ui/kit";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const pad = (n: number) => String(n).padStart(2, "0");
export const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayYmd = () => toYmd(new Date());

function parse(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "Today" / "Friday" over "04 Dec 2026". */
export function dateLabel(ymd: string) {
  const d = parse(ymd);
  return {
    top: ymd === todayYmd() ? "Today" : WEEKDAYS[d.getDay()],
    bottom: `${pad(d.getDate())} ${SHORT[d.getMonth()]} ${d.getFullYear()}`,
  };
}

/**
 * Date field with the design's calendar popover: month paging, the chosen
 * day in ink, and a Today shortcut. `readOnly` renders the field alone.
 */
export default function DateField({ value, onChange, readOnly = false }: { value: string; onChange?: (ymd: string) => void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const d = parse(value);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const label = dateLabel(value);

  const openPicker = () => {
    const d = parse(value);
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setOpen(true);
  };
  const shift = (delta: number) =>
    setView(({ y, m }) => {
      const n = new Date(y, m + delta, 1);
      return { y: n.getFullYear(), m: n.getMonth() };
    });
  const pick = (ymd: string) => {
    onChange?.(ymd);
    setOpen(false);
  };

  const first = new Date(view.y, view.m, 1).getDay();
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];

  return (
    <div className="relative">
      <button
        type="button"
        disabled={readOnly}
        onClick={openPicker}
        data-open={open}
        className="ds-field w-full flex items-center gap-3 !px-4 text-left"
      >
        <CalendarIcon size={17} />
        <span>
          <span className="block text-[13px] font-bold leading-tight">{label.top}</span>
          <span className="block text-[10.5px] font-normal text-[var(--ds-muted)]">{label.bottom}</span>
        </span>
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="right-0 top-[calc(100%+6px)] w-[310px] !p-4 !rounded-[22px]">
        <div className="flex items-center justify-between mb-3">
          <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="ds-icon-btn !w-8 !h-8 !rounded-full">
            <ChevronLeft size={16} strokeWidth={2.4} />
          </button>
          <span className="text-[15px] font-bold">
            {MONTHS[view.m]} {view.y}
          </span>
          <button type="button" aria-label="Next month" onClick={() => shift(1)} className="ds-icon-btn !w-8 !h-8 !rounded-full">
            <ChevronRight size={16} strokeWidth={2.4} />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] text-[var(--ds-muted)] mb-1">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <span key={d} className="py-1">{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 text-center gap-y-1">
          {cells.map((d, i) => {
            if (d === null) return <span key={`b${i}`} />;
            const ymd = `${view.y}-${pad(view.m + 1)}-${pad(d)}`;
            const on = ymd === value;
            return (
              <button
                key={ymd}
                type="button"
                onClick={() => pick(ymd)}
                className="mx-auto w-8 h-8 rounded-full text-[13px] tabular"
                style={on ? { background: "var(--ds-primary)", color: "var(--ds-on-primary)", fontWeight: 700 } : undefined}
              >
                {d}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => pick(todayYmd())} className="ds-btn w-full h-10 rounded-[20px] mt-3 bg-[#BAC8E0] text-[#1f1f1f] text-[13px]">
          Today
        </button>
      </Menu>
    </div>
  );
}
