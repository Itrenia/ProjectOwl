"use client";

import { useRef, useState } from "react";
import { CalendarIcon, ChevronLeft, ChevronRight } from "../ui/icons";
import { Sheet } from "../ui/kit";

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

/** The date `n` days before today, as YYYY-MM-DD. */
function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toYmd(d);
}

/**
 * Date field that opens a bottom-sheet calendar, sized for thumbs: quick
 * chips for the last few days (most expenses are logged within a day or
 * two), 44px day cells, swipe left/right to change month, and today ringed.
 * Tapping a day picks it and closes. `readOnly` renders the field alone.
 */
export default function DateField({ value, onChange, readOnly = false }: { value: string; onChange?: (ymd: string) => void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const d = parse(value);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const swipeX = useRef<number | null>(null);
  const label = dateLabel(value);
  const today = todayYmd();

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

  const onTouchStart = (e: React.TouchEvent) => (swipeX.current = e.touches[0].clientX);
  const onTouchEnd = (e: React.TouchEvent) => {
    if (swipeX.current === null) return;
    const dx = e.changedTouches[0].clientX - swipeX.current;
    swipeX.current = null;
    if (Math.abs(dx) > 50) shift(dx < 0 ? 1 : -1);
  };

  const first = new Date(view.y, view.m, 1).getDay();
  const days = new Date(view.y, view.m + 1, 0).getDate();
  // Always six rows, so the sheet doesn't change height between months.
  const cells: (number | null)[] = Array.from({ length: 42 }, (_, i) => {
    const d = i - first + 1;
    return d >= 1 && d <= days ? d : null;
  });
  const quick = [0, 1, 2, 3].map((n) => {
    const ymd = daysAgo(n);
    return { ymd, text: n === 0 ? "Today" : n === 1 ? "Yesterday" : dateLabel(ymd).top };
  });

  return (
    <>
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

      <Sheet open={open} onClose={() => setOpen(false)} title="Date" subtitle={`${label.top}, ${label.bottom}`} tall={false}>
        <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1 mb-4">
          {quick.map((q) => {
            const on = q.ymd === value;
            return (
              <button
                key={q.ymd}
                type="button"
                onClick={() => pick(q.ymd)}
                aria-pressed={on}
                className="shrink-0 h-10 px-4 rounded-full text-[13px] font-bold border"
                style={
                  on
                    ? { background: "var(--ds-primary)", color: "var(--ds-on-primary)", borderColor: "transparent" }
                    : { background: "var(--ds-field)", borderColor: "var(--ds-field-stroke)" }
                }
              >
                {q.text}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between mb-2">
          <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="ds-icon-btn !w-11 !h-11 !rounded-full">
            <ChevronLeft size={20} strokeWidth={2.4} />
          </button>
          <span className="text-[17px] font-bold" aria-live="polite">
            {MONTHS[view.m]} {view.y}
          </span>
          <button type="button" aria-label="Next month" onClick={() => shift(1)} className="ds-icon-btn !w-11 !h-11 !rounded-full">
            <ChevronRight size={20} strokeWidth={2.4} />
          </button>
        </div>

        <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className="select-none">
          <div className="grid grid-cols-7 text-center text-[12px] font-bold text-[var(--ds-muted)] mb-1">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <span key={i} className="py-1.5">{d}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1">
            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} className="h-11" />;
              const ymd = `${view.y}-${pad(view.m + 1)}-${pad(d)}`;
              const on = ymd === value;
              const isToday = ymd === today;
              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => pick(ymd)}
                  aria-label={`${d} ${MONTHS[view.m]} ${view.y}`}
                  aria-pressed={on}
                  className="h-11 flex items-center justify-center"
                >
                  <span
                    className="w-11 h-11 rounded-full flex items-center justify-center text-[15px] tabular"
                    style={
                      on
                        ? { background: "var(--ds-primary)", color: "var(--ds-on-primary)", fontWeight: 700 }
                        : isToday
                          ? { boxShadow: "inset 0 0 0 1.5px var(--ds-primary)", fontWeight: 700 }
                          : undefined
                    }
                  >
                    {d}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-center text-[11px] text-[var(--ds-muted)] mt-3">Swipe the calendar to change month</p>
      </Sheet>
    </>
  );
}
