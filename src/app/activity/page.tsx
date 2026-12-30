"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { ActivityWithDetails } from "@/lib/actions/activities";
import { useLoadOnEnter } from "@/lib/groups-view";
import { usePageData } from "@/lib/use-page-data";
import { ErrorNote, PageHeader, Spinner, usd } from "@/components/ui/kit";
import { ArrowRight, CloseIcon, DollarIcon, PencilIcon, PlusIcon } from "@/components/ui/icons";

/** "2026-12-06 10:12:00" → local Date (stored as local wall-clock time). */
const parse = (s: string) => new Date(s.replace(" ", "T"));

function bucketOf(d: Date, now: Date): "Today" | "This week" | "Earlier" {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= start) return "Today";
  if (d >= new Date(start.getTime() - 6 * 86400000)) return "This week";
  return "Earlier";
}

function whenLabel(d: Date, bucket: string) {
  if (bucket === "Today") return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (bucket === "This week") return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type Look = { icon: ReactNode; bg: string; tone?: "ds-pos" | "ds-neg"; text: string; muted?: boolean; href: string };

function lookOf(a: ActivityWithDetails, meId: string): Look {
  const actor = a.userId === meId ? "You" : a.userName;
  const other = a.relatedUserId === meId ? "you" : a.relatedUserName ?? "someone";
  const title = a.transactionTitle ?? "an expense";
  const toTx = a.transactionId ? `/transactions/${a.transactionId}` : `/groups/${a.groupId}`;
  const toGroup = `/groups/${a.groupId}`;
  if (a.type === "payment_reversed" || (a.type === "payment" && a.reversed)) {
    const text = a.type === "payment_reversed" ? `${actor} reversed ${title}` : `${title} (reversed)`;
    return { icon: <CloseIcon size={16} />, bg: "#E4E2EA", text, muted: true, href: toGroup };
  }
  switch (a.type) {
    case "transaction":
      return { icon: <PlusIcon size={18} />, bg: "#BAC8E0", text: `${actor} added ${title}`, href: toTx };
    case "payment":
    case "settlement":
      return { icon: <DollarIcon size={18} />, bg: "rgb(47 107 79 / 0.16)", tone: "ds-pos", text: `${actor} paid ${other}`, href: a.type === "payment" ? toTx : toGroup };
    case "transaction_edited":
      return { icon: <PencilIcon size={16} />, bg: "#E4E2EA", text: `${actor} edited ${title}`, href: toTx };
    case "transaction_deleted":
      return { icon: <CloseIcon size={16} />, bg: "rgb(158 59 50 / 0.14)", tone: "ds-neg", text: `${actor} deleted ${title}`, muted: true, href: toGroup };
    case "group_created":
      return { icon: <PlusIcon size={18} />, bg: "#E6DCDA", text: `${actor} created ${a.groupName}`, href: toGroup };
    case "member_removed":
      return { icon: <CloseIcon size={16} />, bg: "#E6DCDA", text: `${actor} removed ${other}`, href: toGroup };
    case "member_added":
      return { icon: <ArrowRight size={16} />, bg: "#E6DCDA", text: `${actor} added ${other}`, href: toGroup };
    case "member_joined":
    default:
      return { icon: <ArrowRight size={16} />, bg: "#E6DCDA", text: `${actor} joined ${a.groupName}`, href: toGroup };
  }
}

/** Everything that changed across your groups, newest first. */
export default function ActivityPage() {
  const router = useRouter();
  const [user] = useState<SessionUser | null>(getSessionUser);
  const { data: items = [], error, loading, refresh } = usePageData<ActivityWithDetails[]>(
    user && `/api/activities?userId=${user.id}`,
    "Couldn't load activity"
  );

  useLoadOnEnter("/activity", refresh);

  if (loading) return <Spinner />;
  if (!user) return null;

  const now = new Date();
  const sections: [string, ActivityWithDetails[]][] = [];
  for (const a of items) {
    const b = bucketOf(parse(a.createdAt), now);
    const last = sections[sections.length - 1];
    if (last && last[0] === b) last[1].push(a);
    else sections.push([b, [a]]);
  }

  return (
    <main className="ds-page">
      <PageHeader title="Activity" subtitle="Everything that changed in your groups" />
      {error && <ErrorNote>{error}</ErrorNote>}
      {items.length === 0 && !error && (
        <p className="text-center text-[14px] text-[var(--ds-muted)] py-10">Nothing yet. Add an expense and it&apos;ll show up here.</p>
      )}
      {sections.map(([label, list]) => (
        <section key={label} className="mb-5">
          <h2 className="text-[13px] font-bold text-[var(--ds-muted)] mb-2 px-1">{label}</h2>
          <ul className="ds-card !rounded-[20px] overflow-hidden">
            {list.map((a, i) => {
              const look = lookOf(a, user.id);
              const showAmount = a.amount != null && ["transaction", "payment", "settlement", "transaction_edited", "transaction_deleted", "payment_reversed"].includes(a.type);
              return (
                <li key={a.id} className={i ? "border-t border-[rgb(31_31_31/0.07)]" : ""}>
                  <button type="button" onClick={() => router.push(look.href)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                    <span className={`w-10 h-10 shrink-0 rounded-[12px] flex items-center justify-center ${look.tone ?? "text-[#1f1f1f]"}`} style={{ background: look.bg }}>
                      {look.icon}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-bold truncate">{look.text}</span>
                      <span className="block text-[11.5px] text-[var(--ds-muted)] truncate">
                        {a.groupName} · {whenLabel(parse(a.createdAt), label)}
                      </span>
                    </span>
                    {showAmount && (
                      <span className={`text-[14px] font-bold tabular shrink-0 ${look.muted ? "line-through text-[var(--ds-muted)]" : ""}`}>{usd(a.amount!)}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
