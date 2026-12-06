"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const CENT = 0.005;

/**
 * A group is closed when it has history and every member's net is zero: all
 * debts settled. The design files these under "Closed Groups Archive" and
 * leaves them out of the Home pickers. Derived, never stored.
 */
export function isClosedGroup(g: { transactionCount: number; memberBalances: { net: number }[] }): boolean {
  return g.transactionCount > 0 && g.memberBalances.every((m) => Math.abs(m.net) < CENT);
}

/**
 * PageSlider keeps the main tabs mounted, so a tab's first fetch goes stale as
 * soon as something is added elsewhere. Re-run `load` whenever the route
 * lands on `path` (the first landing included).
 */
export function useLoadOnEnter(path: string, load: () => void) {
  const pathname = usePathname();
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (pathname === path) loadRef.current();
  }, [pathname, path]);
}

/** "Sam", "Sam and Priya", "Sam, Priya and 2 others" */
export function nameList(names: string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= max) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const rest = names.length - max;
  return `${names.slice(0, max).join(", ")} and ${rest} other${rest === 1 ? "" : "s"}`;
}
