"use client";

import { useEffect, useState } from "react";
import { appPath, hubHomeUrl } from "@/lib/app-path";
import { getSessionUser, signOut, type SessionUser } from "@/lib/session";
import { currentTheme, setTheme } from "@/lib/theme";
import { isDraftDirty, setDraftDirty } from "@/lib/draft-guard";
import { tapLight } from "@/lib/haptics";
import { PageHeader, PersonAvatar, Popup } from "@/components/ui/kit";
import { ChevronLeft, LogoutIcon, MoonIcon } from "@/components/ui/icons";

/**
 * Settings tab. The Penpot file has the tab but no screen behind it, so this
 * holds what used to sit behind Home's avatar: who you are, Night mode
 * (shared with Itrenia Hub) and Sign out.
 */
export default function SettingsPage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [dark, setDark] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    setUser(getSessionUser());
    setDark(currentTheme() === "dark");
  }, []);

  const toggleTheme = () => {
    tapLight();
    const next = dark ? "light" : "dark";
    setTheme(next);
    setDark(next === "dark");
  };

  const performSignOut = async () => {
    setDraftDirty(false);
    setConfirmSignOut(false);
    await signOut();
    window.location.href = appPath("/");
  };

  // Ask first only when sign-out would throw away a half-entered expense.
  const requestSignOut = () => (isDraftDirty() ? setConfirmSignOut(true) : void performSignOut());

  if (!user) return null;
  const showEmail = user.email && !user.email.endsWith("@telegram.invalid");
  const hubHome = hubHomeUrl();

  return (
    <main className="ds-page">
      <PageHeader title="Settings" subtitle="ItreSplit, an ItreApps product" />

      <section className="ds-card p-4 flex items-center gap-3 mb-3">
        <PersonAvatar name={user.name} size={52} />
        <div className="min-w-0">
          <p className="text-[17px] font-bold truncate">{user.name}</p>
          {showEmail && <p className="text-[12px] text-[var(--ds-muted)] truncate">{user.email}</p>}
        </div>
      </section>

      <section className="ds-card p-2 mb-3">
        <button type="button" onClick={toggleTheme} className="w-full flex items-center gap-3 px-3 h-14 rounded-[14px]" role="switch" aria-checked={dark}>
          <MoonIcon size={20} />
          <span className="flex-1 text-left text-[15px] font-semibold">Night mode</span>
          <span
            className="w-[46px] h-[28px] rounded-full p-[3px] transition-colors"
            style={{ background: dark ? "var(--ds-primary)" : "rgb(31 31 31 / 0.15)" }}
          >
            <span
              className="block w-[22px] h-[22px] rounded-full bg-white transition-transform"
              style={{ transform: dark ? "translateX(18px)" : "none" }}
            />
          </span>
        </button>
      </section>

      {/* Plain <a>, not next/link: Link would prepend the base path and
          keep the user inside Owl instead of reaching Hub at the root. */}
      {hubHome && (
        <section className="ds-card p-2 mb-3">
          <a href={hubHome} className="w-full flex items-center gap-3 px-3 h-14 rounded-[14px]">
            <ChevronLeft size={20} />
            <span className="flex-1 text-left text-[15px] font-semibold">Back to ItreHub</span>
          </a>
        </section>
      )}

      <button type="button" onClick={requestSignOut} className="ds-btn ds-btn-danger-outline w-full mt-2">
        <LogoutIcon size={18} />
        Sign out
      </button>

      <Popup
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        icon={<LogoutIcon size={24} />}
        iconTone="negative"
        title="Sign out?"
        body="You have an expense you haven't saved. Signing out throws it away."
        confirmLabel="Sign out"
        danger
        onConfirm={performSignOut}
      />
    </main>
  );
}
