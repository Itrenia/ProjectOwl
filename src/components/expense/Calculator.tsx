"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BackspaceIcon, CheckIcon } from "../ui/icons";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "9+52+-3" → 58. Empty, trailing "+" or bare "-" terms count as 0. */
export function evaluateSum(expr: string): number {
  return round2(
    expr
      .split("+")
      .map((t) => parseFloat(t))
      .filter((n) => Number.isFinite(n))
      .reduce((a, b) => a + b, 0)
  );
}

function initialExpr(value: number) {
  if (!value) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/**
 * The design's calculator popup: an amount you can build up as a sum
 * ("9+52+63" for three dishes), C clears the current term, +/- flips the sign of the current term (to
 * take off a discount), ⌫ deletes a digit, Clear wipes everything, Done
 * (full-width bottom row) confirms; a negative total is saved as 0. `unit` "%" shows
 * a percent instead of dollars.
 */
export default function Calculator({
  open,
  title = "Amount",
  value,
  unit = "$",
  onDone,
  onClose,
}: {
  open: boolean;
  title?: string;
  value: number;
  unit?: "$" | "%";
  onDone: (v: number) => void;
  onClose: () => void;
}) {
  const [expr, setExpr] = useState("");

  useEffect(() => {
    if (open) setExpr(initialExpr(value));
  }, [open, value]);

  if (!open || typeof document === "undefined") return null;

  const press = (k: string) => {
    setExpr((e) => {
      const term = e.split("+").pop() ?? "";
      if (k === "+") return e === "" || e.endsWith("+") ? e : e + "+";
      if (k === ".") return term.includes(".") ? e : e + (term === "" || term === "-" ? "0." : ".");
      // At most two decimals per term.
      if (/\.\d\d$/.test(term)) return e;
      if ((term === "0" || term === "-0") && k !== ".") return e.slice(0, -1) + k;
      return e + k;
    });
  };
  const back = () => setExpr((e) => e.slice(0, -1));
  const clearTerm = () =>
    setExpr((e) => {
      const i = e.lastIndexOf("+");
      return i === -1 ? "" : e.slice(0, i + 1);
    });
  const flipSign = () =>
    setExpr((e) => {
      const i = e.lastIndexOf("+") + 1;
      const term = e.slice(i);
      return e.slice(0, i) + (term.startsWith("-") ? term.slice(1) : "-" + term);
    });

  const result = evaluateSum(expr);
  const showSum = expr.includes("+") || expr.startsWith("-");

  const key = (label: React.ReactNode, onClick: () => void, style = "bg-white text-[#1f1f1f] border border-[rgb(31_31_31/0.12)]", extra = "", ariaLabel?: string) => (
    <button type="button" onClick={onClick} aria-label={ariaLabel} className={`ds-btn h-[60px] rounded-[16px] text-[20px] ${style} ${extra}`}>
      {label}
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="ds-backdrop" onClick={onClose} />
      <div className="relative w-[calc(100vw-50px)] max-w-[340px] rounded-[28px] bg-[var(--ds-sheet)] p-5 animate-fade-in">
        <h2 className="text-[16px] font-bold mb-4">{title}</h2>
        <div className="rounded-[20px] bg-[#EBDBD3] px-5 py-4 mb-4 text-right text-[#1f1f1f] min-h-[108px] flex flex-col justify-center">
          <p className="text-[34px] font-bold leading-tight break-all tabular">
            {expr === "" ? <span className="opacity-40">0</span> : expr.replace(/\+-/g, "−").replace(/^-/, "−")}
            {unit === "%" && expr !== "" && "%"}
          </p>
          {showSum && <p className="text-[13px] opacity-70 mt-1 tabular">= {result.toFixed(2)}</p>}
        </div>
        {/* Phone-style digit order (1 2 3 on top), like Splitwise's amount pad. */}
        <div className="grid grid-cols-4 gap-3">
          {key("1", () => press("1"))}
          {key("2", () => press("2"))}
          {key("3", () => press("3"))}
          {key("C", clearTerm, "bg-[#9E3B32] text-white")}
          {key("4", () => press("4"))}
          {key("5", () => press("5"))}
          {key("6", () => press("6"))}
          {key(<BackspaceIcon size={22} />, back, "bg-[#D0BEA3] text-[#1f1f1f]")}
          {key("7", () => press("7"))}
          {key("8", () => press("8"))}
          {key("9", () => press("9"))}
          {key("+", () => press("+"), "bg-[#1f1f1f] text-white")}
          {key("+/−", flipSign)}
          {key("0", () => press("0"))}
          {key(".", () => press("."))}
          {key("Clear", () => setExpr(""), "bg-[#E2D8CC] text-[#1f1f1f] !text-[15px]")}
          {/* Done spans the bottom, under the thumb. */}
          {key(<CheckIcon size={26} strokeWidth={2.4} />, () => onDone(Math.max(0, result)), "bg-[#2f6b4f] text-white", "col-span-4", "Done")}
        </div>
      </div>
    </div>,
    document.body
  );
}
