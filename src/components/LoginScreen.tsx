"use client";

import { appFetch, appPath } from "@/lib/app-path";

import { useState, useEffect } from "react";
import { PersonAvatar } from "@/components/ui/kit";
import { authMode } from "@/lib/auth/mode";

/**
 * Signed-out screen. Mode-aware:
 * - mock (local dev): pick a seeded user (or create one) — sets the dev
 *   session cookie via POST /api/auth/session.
 * - telegram: standalone Telegram login or shared Hub session; open registration.
 * - supabase (staging/prod): "Continue with Google" via Supabase OAuth.
 */
export default function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <main className="ds-canvas min-h-dvh">
      <div className="ds-page min-h-dvh flex flex-col" style={{ paddingTop: "calc(var(--top-clearance) + 24px)", paddingBottom: "calc(28px + env(safe-area-inset-bottom, 0px))" }}>
        <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
          <div className="w-[88px] h-[88px] rounded-[26px] bg-[#1f1f1f] text-[#f5f4f7] flex items-center justify-center text-[34px] font-bold shadow-lg">IS</div>
          <h1 className="text-[34px] font-bold mt-6 leading-tight">ItreSplit</h1>
          <p className="text-[15px] text-[var(--ds-muted)] mt-2 max-w-[300px] leading-snug">Split receipts with friends, without the math.</p>
          <p className="text-[11.5px] text-[var(--ds-muted)] mt-4 opacity-80">an ItreApps product</p>
        </div>
        <div className="w-full">
          {authMode() === "telegram" ? (
            <TelegramLogin />
          ) : authMode() === "supabase" ? (
            <GoogleLogin />
          ) : (
            <MockUserPicker onSignedIn={onSignedIn} />
          )}
          <p className="text-center text-[11px] text-[var(--ds-muted)] mt-5 px-6 leading-snug">
            By continuing you agree to the Terms of Service and Privacy Policy.
          </p>
        </div>
      </div>
    </main>
  );
}

function TelegramLogin() {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("auth_error");
    if (code === "not_invited") setError("Sign-ups are now open. Please try signing in again.");
    else if (code === "configuration") setError("Telegram sign-in is not configured yet. Please contact the owner.");
    else if (code) setError("Telegram sign-in could not be completed. Please try again.");
  }, []);
  const signIn = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("auth_error");
    const returnTo = url.pathname + url.search;
    window.location.href = `${appPath("/api/auth/telegram/start")}?next=${encodeURIComponent(returnTo)}`;
  };
  return (
    <>
      <button type="button" onClick={signIn} className="ds-btn w-full !h-[56px] !rounded-[28px] !text-[16px] gap-3 text-[#1f1f1f]" style={{ background: "#BAC8E0", border: "1.5px solid #1f1f1f" }}>
        <TelegramIcon />
        Continue with Telegram
      </button>
      {error && <p role="alert" className="mt-4 text-center text-[13px] ds-neg">{error}</p>}
    </>
  );
}

function GoogleLogin() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
      const supabase = createSupabaseBrowserClient();
      // Carry the current path through the OAuth round-trip so deep links
      // (e.g. /join/[token] invites) land back where the user started.
      const next = window.location.pathname + window.location.search;
      const redirectTo =
        `${window.location.origin}${appPath("/auth/callback")}` +
        (next !== "/" ? `?next=${encodeURIComponent(next)}` : "");
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (error) setError(error.message);
      // On success the browser navigates away to Google — no state to reset.
    } catch {
      setError("Could not start sign-in. Please try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={signIn} disabled={busy} className="ds-btn w-full !h-[56px] !rounded-[28px] !text-[16px] gap-3 bg-white text-[#1f1f1f] border border-[rgb(31_31_31/0.12)] disabled:opacity-50">
        <GoogleIcon />
        {busy ? "Redirecting…" : "Continue with Google"}
      </button>
      {error && <p role="alert" className="mt-4 text-center text-[13px] ds-neg">{error}</p>}
    </>
  );
}

function TelegramIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M21.4 3.6 2.9 10.8c-1.3.5-1.3 1.2-.2 1.6l4.7 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.5-1.5Zm-3.6 3.6-8.6 7.8-.3 3.6-1.5-4.8 10-6.3c.5-.3.9 0 .4.3Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function MockUserPicker({ onSignedIn }: { onSignedIn: () => void }) {
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    appFetch("/api/users")
      .then((r) => r.json())
      .then((json) => {
        if (json.success) setUsers(json.data);
        else setError(json.error || "Failed to load users");
      })
      .catch(() => setError("Failed to connect to the server"));
  }, []);

  const selectUser = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await appFetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const json = await res.json();
      if (json.success) onSignedIn();
      else setError(json.error || "Failed to sign in");
    } catch {
      setError("Failed to connect to the server");
    } finally {
      setBusy(false);
    }
  };

  const createUser = async () => {
    if (!newName.trim() || !newEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await appFetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), email: newEmail.trim() }),
      });
      const json = await res.json();
      if (json.success) await selectUser(json.data.id);
      else {
        setError(json.error || "Failed to create user");
        setBusy(false);
      }
    } catch {
      setError("Failed to connect to the server");
      setBusy(false);
    }
  };

  return (
    <>
      <p className="text-[13px] font-bold mb-2 px-1">Sign in as (demo)</p>

      {error && <p role="alert" className="mb-3 text-[13px] ds-neg">{error}</p>}

      <div className="ds-card !rounded-[20px] p-2 max-h-[38dvh] overflow-y-auto">
        {users.map((user: { id: string; name: string }) => (
          <button
            key={user.id}
            type="button"
            onClick={() => selectUser(user.id)}
            disabled={busy}
            className="w-full flex items-center gap-3 px-2.5 h-[52px] rounded-[14px] text-left hover:bg-black/5 disabled:opacity-50"
          >
            <PersonAvatar name={user.name} size={34} />
            <span className="text-[14px] font-bold">{user.name}</span>
          </button>
        ))}
      </div>

      <button type="button" onClick={() => setShowCreate(!showCreate)} className="mt-3 w-full text-center text-[13px] font-bold underline">
        {showCreate ? "Cancel" : "Create a new user"}
      </button>

      {showCreate && (
        <div className="mt-3 space-y-2">
          <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name" className="ds-field w-full !h-[48px] px-4 text-[14px]" />
          <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="Email" className="ds-field w-full !h-[48px] px-4 text-[14px]" />
          <button type="button" onClick={createUser} disabled={busy || !newName.trim() || !newEmail.trim()} className="ds-btn ds-btn-primary w-full">
            {busy ? "Working…" : "Create & sign in"}
          </button>
        </div>
      )}
    </>
  );
}
