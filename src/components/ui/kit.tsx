"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, CloseIcon } from "./icons";
import { BASE_CURRENCY, formatMoney } from "@/lib/currency";

/** Round X button for a screen header: leaves the flow (iOS-style Cancel). */
export function CancelButton({ onClick, label = "Cancel" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="ds-btn ds-btn-ghost !w-10 !h-10 !p-0 !rounded-full shrink-0">
      <CloseIcon size={18} strokeWidth={2.2} />
    </button>
  );
}

/* ── Money ───────────────────────────────────────────────────────── */

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** $1,234.50 — always positive. */
export const usd = (n: number) => `$${money.format(Math.abs(n))}`;
/** +$12.00 / -$12.00 (zero is unsigned). */
export const signedUsd = (n: number) => (Math.abs(n) < 0.005 ? usd(0) : `${n > 0 ? "+" : "-"}${usd(n)}`);

/**
 * The currency the amounts inside a subtree are in. The expense composer and
 * the expense view set it to the expense's own currency; everything else
 * (balances, settle-up, payments) is base currency and uses `usd()`.
 */
export const MoneyCurrency = createContext<string>(BASE_CURRENCY);
/** Formatter for the surrounding `MoneyCurrency`: "$12.00", "JP¥1,200". */
export function useMoney(): (n: number) => string {
  const currency = useContext(MoneyCurrency);
  return useCallback((n: number) => formatMoney(n, currency), [currency]);
}
export const toneClass = (n: number) => (n > 0.005 ? "ds-pos" : n < -0.005 ? "ds-neg" : "");

/* ── Avatars ─────────────────────────────────────────────────────── */

/** The design's four tones, plus two muted extras for larger groups. */
/** Rubble, Hudson, Penna, Sage, Farm, Periwinkle. The hash below spreads the
 *  demo names across them the way the Penpot boards colour them. */
const TONES = ["#D0BEA3", "#EBDBD3", "#BAC8E0", "#B9BBA4", "#8F917C", "#A7B4E8"];
const YOU_TONE = "#D0BEA3";

export function toneFor(key: string): string {
  if (key === "You") return YOU_TONE;
  let h = 7;
  for (const c of key) h = (h * 61 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

const GROUP_TONES = ["#D0BEA3", "#BAC8E0", "#8F917C", "#EBDBD3"];

/**
 * The design drops per-group colour choice; a group's tile takes Rubble,
 * Penna, Farm, Hudson in list order. displayOrder is that order, so the tile
 * matches on every screen without passing the list around.
 */
export function groupTone(group: { id: string; displayOrder?: number | null }) {
  const i = group.displayOrder;
  if (typeof i === "number") return GROUP_TONES[((i % 4) + 4) % 4];
  return toneFor(group.id);
}

export function GroupAvatar({ name, tone, size = 44, ring = false }: { name: string; tone: string; size?: number; ring?: boolean }) {
  return (
    <div
      className="shrink-0 flex items-center justify-center font-bold text-[#1f1f1f]"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.27,
        background: tone,
        fontSize: size * 0.36,
        border: ring ? "3px solid #fff" : undefined,
      }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

export function PersonAvatar({
  name,
  size = 40,
  tone,
  initials = 1,
  ring = false,
}: {
  name: string;
  size?: number;
  tone?: string;
  initials?: 1 | 2;
  ring?: boolean;
}) {
  const letters =
    initials === 2
      ? name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2)
      : name.trim().charAt(0);
  return (
    <div
      className="shrink-0 rounded-full flex items-center justify-center font-bold text-[#1f1f1f]"
      style={{
        width: size,
        height: size,
        background: tone ?? toneFor(name),
        fontSize: Math.max(10, size * 0.36),
        border: ring ? "2px solid #fff" : undefined,
      }}
      title={name}
    >
      {letters.toUpperCase()}
    </div>
  );
}

/* ── Layout pieces ───────────────────────────────────────────────── */

export function BackPill({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="ds-btn ds-btn-ghost !h-[32px] !px-3 !text-[13px] !gap-1.5">
      <ChevronLeft size={16} strokeWidth={2.2} />
      {label}
    </button>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4 mt-6">
      <div className="min-w-0">
        <h1 className="ds-title">{title}</h1>
        {subtitle && <p className="text-[13px] mt-0.5 text-[var(--ds-muted)]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex justify-center py-16">
      <div className="w-7 h-7 rounded-full border-[3px] border-[var(--ds-field-stroke)] border-t-[var(--ds-ink)] animate-spin" />
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="ds-card px-4 py-3 mb-4 text-[13px] ds-neg" role="alert">
      {children}
    </div>
  );
}

/* ── Overlays ────────────────────────────────────────────────────── */

function useLockScroll(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

/**
 * Bottom drawer: 28px top radius, 48×5 handle, title row with a square close
 * button, scrolling body and an optional pinned footer (usually one primary
 * button).
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  tall = true,
  closeStyle = "square",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  tall?: boolean;
  closeStyle?: "square" | "round";
}) {
  useLockScroll(open);
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <div className="ds-backdrop animate-fade-in" onClick={onClose} />
      <div
        className="ds-sheet absolute inset-x-0 bottom-0 mx-auto max-w-[430px] flex flex-col animate-slide-up"
        style={{ maxHeight: tall ? "calc(100dvh - 96px)" : "80dvh", minHeight: tall ? "calc(100dvh - 96px)" : undefined }}
      >
        <div className="flex justify-center pt-3 pb-1">
          <span className="block w-12 h-[5px] rounded-full bg-[var(--ds-field-stroke)]" />
        </div>
        <div className="flex items-start justify-between px-5 pt-3 pb-3">
          <div>
            <h2 className="text-[22px] font-bold leading-tight">{title}</h2>
            {subtitle && <p className="text-[12px] text-[var(--ds-muted)] mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={closeStyle === "round" ? "w-9 h-9 rounded-full border border-[var(--ds-field-stroke)] flex items-center justify-center" : "ds-icon-btn"}
          >
            <CloseIcon size={18} strokeWidth={2.2} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && (
          <div className="px-5 pt-2" style={{ paddingBottom: "calc(20px + env(safe-area-inset-bottom, 0px))" }}>
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/** Centred confirm popup: icon tile, title, body, Cancel + action. */
export function Popup({
  open,
  onClose,
  icon,
  iconTone = "neutral",
  title,
  body,
  confirmLabel,
  onConfirm,
  danger = false,
  busy = false,
  cancelLabel = "Cancel",
  single = false,
}: {
  open: boolean;
  onClose: () => void;
  /** Label for the dismiss button. */
  cancelLabel?: string;
  /** One button only (confirmLabel), for notices like errors. */
  single?: boolean;
  icon: ReactNode;
  iconTone?: "positive" | "negative" | "neutral";
  title: string;
  body: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  danger?: boolean;
  busy?: boolean;
}) {
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  const tileBg =
    iconTone === "positive" ? "rgb(47 107 79 / 0.14)" : iconTone === "negative" ? "rgb(158 59 50 / 0.12)" : "rgb(31 31 31 / 0.06)";
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="ds-backdrop animate-fade-in" onClick={onClose} />
      <div className="ds-popup relative p-5 text-center animate-fade-in">
        <div
          className={`mx-auto w-[52px] h-[52px] rounded-[14px] flex items-center justify-center ${iconTone === "positive" ? "ds-pos" : iconTone === "negative" ? "ds-neg" : ""}`}
          style={{ background: tileBg }}
        >
          {icon}
        </div>
        <h2 className="text-[19px] font-bold mt-3">{title}</h2>
        <p className="text-[12.5px] text-[var(--ds-muted)] mt-1.5 leading-snug px-2">{body}</p>
        <div className={`grid gap-3 mt-5 ${single ? "grid-cols-1" : "grid-cols-2"}`}>
          {!single && (
            <button type="button" onClick={onClose} className="ds-btn ds-btn-pill !h-12 !rounded-3xl !text-[14px] !bg-white !text-[#1f1f1f]">
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`ds-btn !h-12 !rounded-3xl !text-[14px] ${danger ? "ds-btn-danger" : "ds-btn-primary"}`}
          >
            {busy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * Anchored dropdown (group pickers, Paid by, date). Closes on outside tap.
 *
 * Rendered into <body>, not in place: every .ds-card has backdrop-filter,
 * which makes it its own stacking context, so an in-place menu's z-index only
 * counted inside its card and the next card down painted over it. A fixed box
 * copies the anchor's (the menu's parent's) rect, so `className` offsets like
 * `top-[calc(100%+6px)] right-0` still position the menu against the anchor.
 */
export function Menu({ open, onClose, children, className = "" }: { open: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  useEscape(open, onClose);
  const marker = useRef<HTMLSpanElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const measure = useCallback(() => {
    const anchor = marker.current?.parentElement;
    if (anchor) setRect(anchor.getBoundingClientRect());
  }, []);

  useLayoutEffect(() => {
    if (!open) return setRect(null);
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  return (
    <>
      <span ref={marker} hidden />
      {open &&
        rect &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[74]" onClick={onClose} />
            <div className="fixed z-[75] pointer-events-none" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}>
              <div className={`ds-menu absolute p-2 pointer-events-auto ${className}`}>{children}</div>
            </div>
          </>,
          document.body
        )}
    </>
  );
}
