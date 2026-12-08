"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { HomeIcon, GroupsIcon, PlusIcon, ActivityIcon, SettingsIcon } from "./ui/icons";
import { tapLight } from "@/lib/haptics";
import { guardedNavigate } from "@/lib/draft-guard";

type Tab = { href: string; label: string; Icon: typeof HomeIcon; match: (p: string) => boolean };

const LEFT: Tab[] = [
  { href: "/", label: "Home", Icon: HomeIcon, match: (p) => p === "/" || p === "/settle-up" || p === "/transactions" },
  {
    href: "/groups",
    label: "Groups",
    Icon: GroupsIcon,
    match: (p) => p.startsWith("/groups") || p.startsWith("/join") || p.startsWith("/payments") || /^\/transactions\/(?!new)/.test(p),
  },
];
const RIGHT: Tab[] = [
  { href: "/activity", label: "Activity", Icon: ActivityIcon, match: (p) => p.startsWith("/activity") },
  { href: "/settings", label: "Settings", Icon: SettingsIcon, match: (p) => p.startsWith("/settings") },
];

/**
 * Floating island nav from the design: four tabs and a raised ADD circle in
 * the middle. The active tab sits on a Penna pill. On a group page ADD carries
 * the group id, so the new expense starts in that group.
 */
export default function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();

  const groupMatch = pathname.match(/^\/groups\/([^/]+)/);
  const addHref = groupMatch ? `/transactions/new?groupId=${groupMatch[1]}` : "/transactions/new";
  const addActive = pathname === "/transactions/new";

  const go = (e: React.MouseEvent, href: string) => {
    e.preventDefault();
    tapLight();
    guardedNavigate(() => router.push(href));
  };

  const tab = (t: Tab) => {
    const active = t.match(pathname);
    return (
      <Link
        key={t.href}
        href={t.href}
        onClick={(e) => go(e, t.href)}
        aria-current={active ? "page" : undefined}
        className="flex-1 h-[56px] mx-0.5 rounded-[20px] flex flex-col items-center justify-center gap-1 transition-colors"
        style={{
          background: active ? "rgb(186 200 224 / 0.65)" : "transparent",
          color: "var(--ds-ink)",
          opacity: active ? 1 : 0.65,
        }}
      >
        <t.Icon size={22} strokeWidth={1.6} />
        <span className="text-[11px] leading-none" style={{ fontWeight: active ? 700 : 600 }}>
          {t.label}
        </span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 z-40 flex justify-center pointer-events-none"
      style={{ bottom: "calc(20px + env(safe-area-inset-bottom, 0px))" }}
    >
      <div
        className="pointer-events-auto relative flex items-center px-1.5 w-[calc(100vw-40px)] max-w-[350px] h-[72px] rounded-[28px]"
        style={{
          background: "color-mix(in srgb, var(--ds-sheet) 92%, transparent)",
          border: "1px solid var(--ds-card-stroke)",
          boxShadow: "0 10px 30px rgb(31 31 31 / 0.12)",
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
        }}
      >
        {LEFT.map(tab)}
        <div className="w-[68px] shrink-0 h-full flex flex-col items-center justify-end pb-[9px]">
          <span className="text-[11px] font-bold leading-none">ADD</span>
        </div>
        {RIGHT.map(tab)}

        <Link
          href={addHref}
          onClick={(e) => go(e, addHref)}
          aria-label="Add expense"
          aria-current={addActive ? "page" : undefined}
          className="ds-btn absolute left-1/2 -translate-x-1/2 -top-[18px] w-[64px] h-[64px] rounded-full"
          style={{
            background: "var(--ds-primary)",
            color: "var(--ds-on-primary)",
            border: "4px solid var(--ds-sheet)",
            boxShadow: "0 6px 16px rgb(31 31 31 / 0.25)",
          }}
        >
          <PlusIcon size={30} strokeWidth={2.4} />
        </Link>
      </div>
    </nav>
  );
}
