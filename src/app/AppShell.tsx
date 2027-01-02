"use client";

import BottomNav from "@/components/BottomNav";
import DebugMenu from "@/components/DebugMenu";
import DraftLeaveGuard from "@/components/DraftLeaveGuard";
import LoginScreen from "@/components/LoginScreen";
import PageSlider from "@/components/PageSlider";
import OfflineBanner from "@/components/OfflineBanner";
import { Fragment, useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { fetchSessionUser, getSessionUser, type SessionUser } from "@/lib/session";
import { startThemeSync } from "@/lib/theme";

/**
 * App shell wrapper: decides between the app and the login screen. With a user
 * already cached in sessionStorage, pages render straight away and the session
 * is verified in the background; with nothing cached, pages wait for that check
 * (which also warms the cache getSessionUser() reads).
 * Signed out → LoginScreen (seeded-user picker in mock mode, Google OAuth in
 * supabase mode). Shows BottomNav on all authenticated pages and DebugMenu
 * (🐛) when in test mode (NEXT_PUBLIC_DEBUG_UI=true).
 * Uses PageSlider for iOS-style horizontal page transitions.
 *
 * There is deliberately no app header. It carried a wordmark and a Sign out
 * button on all eight signed-in screens, which put the app's only
 * irreversible action one stray tap above the composer's Save. Screens own
 * their own titles; the account lives behind Home's profile circle
 * (`AccountButton`).
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    // Read in an effect, not in useState: the server has no sessionStorage, so
    // starting from the cached user would mismatch on hydration.
    const cached = getSessionUser();
    if (cached) {
      setUser(cached);
      setReady(true);
    }
    fetchSessionUser()
      .then(setUser)
      .finally(() => setReady(true));
  }, []);

  // layout.tsx's head script already chose the theme before first paint; this
  // syncs the browser chrome to it and follows the device until a choice is
  // saved from the account sheet.
  useEffect(() => startThemeSync(), []);

  // The service worker is disabled in every environment — see public/sw.js for
  // why. Nothing registers one any more; this actively removes any that a
  // previous build installed.
  //
  // Belt and braces with the self-uninstalling worker: that one only runs if
  // the browser gets as far as fetching the new sw.js, while this runs as soon
  // as the app boots. Between them, a browser holding a broken worker recovers
  // on its next load either way.
  /**
   * Make :active fire on iOS Safari.
   *
   * WebKit only applies :active to non-anchor elements when the document has
   * a touch listener — otherwise every press state in the app is dead on
   * iPhone, which is exactly where they matter. An empty listener is the
   * documented workaround. Passive, so it costs nothing on scroll.
   */
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});

    // Unregistering leaves Cache Storage behind, and it can be hundreds of MB.
    if (typeof caches !== "undefined") {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
  }, []);

  if (!ready) {
    return <div className="min-h-dvh" />;
  }

  if (!user) {
    return <LoginScreen onSignedIn={() => window.location.reload()} />;
  }

  // Only use PageSlider for main navigation pages
  const mainPages = ["/", "/groups", "/transactions/new", "/activity", "/settings"];
  const isMainPage = mainPages.includes(pathname);

  // Keyed by user: pages read the cached user once on mount, so if the check
  // finds a different account signed in, they have to start over as that one.
  return (
    <Fragment key={user.id}>
      <OfflineBanner />

      {isMainPage ? (
        <PageSlider />
      ) : (
        <div className="content-with-nav" style={{ position: 'relative', height: '100%' }}>{children}</div>
      )}
      <BottomNav />
      <DraftLeaveGuard />
      <DebugMenu />
    </Fragment>
  );
}
