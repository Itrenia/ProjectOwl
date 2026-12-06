"use client";

import { appFetch } from "@/lib/app-path";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { InvitePreview } from "@/lib/actions/invites";
import { GroupAvatar, PersonAvatar, groupTone } from "@/components/ui/kit";
import { LinkIcon } from "@/components/ui/icons";
import { nameList } from "@/lib/groups-view";

/**
 * Invite landing page. Signed-out visitors see the LoginScreen (AppShell)
 * first — the URL survives sign-in in both auth modes — then land here to
 * preview the group and join with one tap.
 */
export default function JoinPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    appFetch(`/api/invites/${token}`)
      .then((r) => r.json())
      .then((json) => (json.success ? setPreview(json.data) : setError(json.error || "This invite link is invalid or has expired.")))
      .catch(() => setError("Couldn't reach the server."))
      .finally(() => setLoading(false));
  }, [token]);

  const join = async () => {
    if (!preview) return;
    if (preview.alreadyMember) return router.push(`/groups/${preview.group.id}`);
    setJoining(true);
    setError(null);
    try {
      const json = await appFetch(`/api/invites/${token}`, { method: "POST" }).then((r) => r.json());
      if (json.success) return router.push(`/groups/${json.data.groupId}`);
      setError(json.error || "Couldn't join the group");
    } catch {
      setError("Couldn't reach the server.");
    }
    setJoining(false);
  };

  if (loading) return <main className="min-h-dvh" />;

  return (
    <main className="ds-page min-h-dvh flex flex-col justify-center" style={{ paddingBottom: "var(--nav-clearance)" }}>
      {preview ? (
        <section className="ds-card !rounded-[28px] px-6 py-8 text-center">
          <p className="text-[13px] text-[var(--ds-muted)]">{preview.invitedBy} invited you to join</p>
          <div className="flex justify-center mt-5">
            <GroupAvatar name={preview.group.name} tone={groupTone(preview.group)} size={72} ring />
          </div>
          <h1 className="text-[26px] font-bold mt-4 leading-tight">{preview.group.name}</h1>
          <div className="flex justify-center mt-5 -space-x-2">
            {preview.memberNames.slice(0, 5).map((n) => (
              <PersonAvatar key={n} name={n} size={36} ring />
            ))}
          </div>
          <p className="text-[12.5px] text-[var(--ds-muted)] mt-3">
            {preview.memberCount} member{preview.memberCount === 1 ? "" : "s"} · {nameList(preview.memberNames.map((n) => n.split(" ")[0]))}
          </p>
          <div className="mt-7 space-y-3">
            <button type="button" onClick={join} disabled={joining} className="ds-btn ds-btn-primary w-full">
              {preview.alreadyMember ? "You're in, open group" : joining ? "Joining…" : "Join group"}
            </button>
            <button type="button" onClick={() => router.push("/groups")} className="ds-btn ds-btn-pill w-full !h-[50px] !rounded-[25px] !text-[15px] !bg-white/80">
              Not now
            </button>
          </div>
          {error && <p role="alert" className="mt-4 text-[13px] ds-neg">{error}</p>}
        </section>
      ) : (
        <section className="ds-card !rounded-[28px] px-6 py-10 text-center">
          <div className="w-[72px] h-[72px] mx-auto rounded-full bg-[rgb(158_59_50/0.1)] ds-neg flex items-center justify-center">
            <LinkIcon size={30} />
          </div>
          <h1 className="text-[22px] font-bold mt-5">Invite not found</h1>
          <p className="text-[13px] text-[var(--ds-muted)] mt-2 leading-snug">
            {error ?? "This invite link is invalid or has expired."}
            <br />
            Ask for a fresh link.
          </p>
          <button type="button" onClick={() => router.push("/groups")} className="ds-btn ds-btn-primary w-full mt-7">
            Go to my groups
          </button>
        </section>
      )}
    </main>
  );
}
