"use client";

import { guardedNavigate } from "@/lib/draft-guard";
import { tapLight } from "@/lib/haptics";

/**
 * Where "Itrenia Hub" points, or null when ItreSplit isn't running under it.
 *
 * Under the shared domain ItreSplit lives at /projectowl and the Hub owns the
 * root, both on itrenia.com and on the Vercel alias (whose rewrite sends
 * non-/projectowl paths to the Hub). A standalone deployment has no Hub
 * behind "/", so the link hides there unless NEXT_PUBLIC_ITRENIA_HUB_URL
 * names one explicitly.
 */
export function hubHref(): string | null {
  const explicit = process.env.NEXT_PUBLIC_ITRENIA_HUB_URL;
  if (explicit) return explicit;
  return process.env.NEXT_PUBLIC_BASE_PATH === "/projectowl" ? "/" : null;
}

/**
 * The way back to the Hub, which links here from its own nav.
 *
 * A plain full-page navigation (the Hub is a different app), routed through
 * guardedNavigate so a half-entered expense asks before it's lost, the same
 * as every other exit. PageSlider keeps the composer mounted while you're on
 * Home, so that draft is live even when it isn't on screen.
 */
export default function HubLink() {
  const href = hubHref();
  if (!href) return null;

  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        tapLight();
        guardedNavigate(() => {
          window.location.href = href;
        });
      }}
      className="pressable-sm inline-flex items-center gap-1 -ml-1.5 text-subhead font-medium text-ink-muted"
      style={{ minHeight: 44 }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M15 18l-6-6 6-6" />
      </svg>
      Itrenia Hub
    </a>
  );
}
