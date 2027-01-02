import { appFetch } from "@/lib/app-path";
/**
 * Client-side session helpers.
 *
 * The server session (Hub, Supabase, or mock dev cookie) is the source of
 * truth — `fetchSessionUser()` resolves it via GET /api/auth/me and caches the
 * result in sessionStorage so pages can read it synchronously with
 * `getSessionUser()`. AppShell only renders pages once there is a cached user,
 * so the cache is always warm by the time page components mount. It may still be
 * unverified at that point: AppShell re-checks it in the background.
 *
 * The cached user is display data only. API routes never trust a client-sent
 * userId — identity is re-verified server-side on every request.
 */
import { authMode } from "@/lib/auth/mode";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

const CACHE_KEY = "projectowl_user";

/** Read the cached session user (synchronous; null when signed out). */
export function getSessionUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the server-verified session and refresh the cache.
 * Returns null when not signed in (cache is cleared). If the check itself fails
 * (offline, server error), that says nothing about the session, so the cached
 * user is kept.
 */
export async function fetchSessionUser(): Promise<SessionUser | null> {
  try {
    const res = await appFetch("/api/auth/me");
    const json = await res.json();
    if (!json.success) return getSessionUser();
    const user: SessionUser | null = json.data;
    if (typeof window !== "undefined") {
      if (user) sessionStorage.setItem(CACHE_KEY, JSON.stringify(user));
      else sessionStorage.removeItem(CACHE_KEY);
    }
    return user;
  } catch {
    return getSessionUser(); // network hiccup — fall back to the cache
  }
}

/** Sign out of whichever session is active, then clear the cache. */
export async function signOut(): Promise<void> {
  if (authMode() === "telegram") {
    // Clear Owl and any configured shared Hub session together.
    const response = await appFetch("/api/auth/telegram/logout", { method: "POST" });
    if (!response.ok) throw new Error("Could not sign out");
  } else if (authMode() === "supabase") {
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    await createSupabaseBrowserClient().auth.signOut();
  } else {
    await appFetch("/api/auth/session", { method: "DELETE" });
  }
  clearSession();
}

/** Clear the client-side cache (does not touch server cookies). */
export function clearSession(): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(CACHE_KEY);
}
