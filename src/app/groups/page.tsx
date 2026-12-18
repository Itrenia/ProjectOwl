"use client";

import { appFetch } from "@/lib/app-path";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { GroupSummary } from "@/lib/actions/groups";
import { isClosedGroup, useLoadOnEnter } from "@/lib/groups-view";
import { ErrorNote, GroupAvatar, PersonAvatar, Sheet, Spinner, groupTone, signedUsd, toneClass } from "@/components/ui/kit";
import { CheckIcon, ChevronDown, ChevronUp, CloseIcon, PlusIcon, SearchIcon } from "@/components/ui/icons";
import SelectAllButton from "@/components/ui/SelectAllButton";
import MemberPickerSheet, { type Person } from "@/components/MemberPickerSheet";

/**
 * Groups tab: active groups with your balance in each, and the Closed Groups
 * Archive (groups where everyone has settled) folded underneath.
 */
export default function GroupsPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    const me = getSessionUser();
    if (!me) return setLoading(false);
    setUser(me);
    Promise.all([
      appFetch(`/api/groups?userId=${me.id}`).then((r) => r.json()),
      appFetch(`/api/users`).then((r) => r.json()),
    ])
      .then(([g, u]) => {
        if (g.success) setGroups(g.data);
        else setError(g.error || "Couldn't load your groups");
        if (u.success) setPeople((u.data as Person[]).filter((p) => p.id !== me.id));
      })
      .catch(() => setError("Couldn't reach the server"))
      .finally(() => setLoading(false));
  }, []);

  useLoadOnEnter("/groups", load);

  if (loading) return <Spinner />;
  if (!user) return null;

  const active = groups.filter((g) => !isClosedGroup(g));
  const closed = groups.filter(isClosedGroup);

  const row = (g: GroupSummary, settled: boolean) => (
    <li key={g.id}>
      <button type="button" onClick={() => router.push(`/groups/${g.id}`)} className="ds-row w-full flex items-center gap-3.5 p-2.5 text-left">
        <GroupAvatar name={g.name} tone={groupTone(g)} size={44} />
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-bold truncate">{g.name}</span>
          <span className="block text-[12px] text-[var(--ds-muted)] mt-0.5">{g.members.length} members</span>
        </span>
        {settled || Math.abs(g.yourNet) < 0.005 ? (
          <span className="text-[13px] font-bold text-[var(--ds-muted)] pr-1">Settled up</span>
        ) : (
          <span className="text-right pr-1">
            <span className="block text-[11px] text-[var(--ds-muted)]">Your balance</span>
            <span className={`block text-[16px] font-bold tabular ${toneClass(g.yourNet)}`}>{signedUsd(g.yourNet)}</span>
          </span>
        )}
      </button>
    </li>
  );

  return (
    <main className="ds-page">
      <div className="flex items-center justify-between mt-6 mb-5">
        <h1 className="ds-title">Your Groups</h1>
        <button type="button" onClick={() => setCreating(true)} className="ds-btn ds-btn-primary !h-10 !text-[13px] !px-4">
          <PlusIcon size={16} strokeWidth={2.4} />
          New Group
        </button>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="ds-card p-3 mb-4">
        <div className="flex items-center justify-between px-2 pt-1 pb-3">
          <h2 className="text-[15px] font-bold">Active Groups</h2>
          <span className="text-[12px] font-bold text-[var(--ds-muted)]">{active.length}</span>
        </div>
        {active.length === 0 ? (
          <p className="text-[13px] text-[var(--ds-muted)] text-center py-6">No open groups. Start one with New Group.</p>
        ) : (
          <ul className="space-y-2">{active.map((g) => row(g, false))}</ul>
        )}
      </section>

      <section className="ds-card p-3">
        <button type="button" onClick={() => setArchiveOpen((o) => !o)} aria-expanded={archiveOpen} className="w-full flex items-center justify-between px-2 py-2">
          <h2 className="text-[15px] font-bold">Closed Groups Archive</h2>
          <span className="flex items-center gap-4 text-[12px] font-bold text-[var(--ds-muted)]">
            {closed.length}
            {archiveOpen ? <ChevronUp size={16} strokeWidth={2.4} className="text-[var(--ds-ink)]" /> : <ChevronDown size={16} strokeWidth={2.4} className="text-[var(--ds-ink)]" />}
          </span>
        </button>
        {archiveOpen && (
          <ul className="space-y-2 mt-2">
            {closed.length === 0 ? (
              <li className="text-[13px] text-[var(--ds-muted)] text-center py-4">Groups move here once everyone has settled up.</li>
            ) : (
              closed.map((g) => row(g, true))
            )}
          </ul>
        )}
      </section>

      <NewGroupSheet
        open={creating}
        onClose={() => setCreating(false)}
        people={people}
        onCreated={(id) => {
          setCreating(false);
          router.push(`/groups/${id}`);
        }}
      />
    </main>
  );
}

/** New Group drawer: name, quick-add the people you split with most, Create. */
function NewGroupSheet({
  open,
  onClose,
  people,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  people: Person[];
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setMembers([]);
    setError(null);
  };

  const toggle = (id: string) => setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const quickAdd = people.slice(0, 4);
  const byId = (id: string) => people.find((p) => p.id === id);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await appFetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), memberIds: members }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Couldn't create the group");
      reset();
      onCreated(json.data.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the group");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        open={open && !picking}
        onClose={onClose}
        title="New Group"
        tall={false}
        footer={
          <button type="button" disabled={busy || !name.trim()} onClick={create} className="ds-btn ds-btn-primary w-full">
            {busy ? "Creating…" : "Create Group"}
          </button>
        }
      >
        <label className="ds-label block mb-2">Group name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer Road Trip" className="ds-field mb-5" maxLength={60} />

        <label className="ds-label block mb-2">Add members</label>
        <button type="button" onClick={() => setPicking(true)} className="ds-field flex items-center gap-3 mb-4 text-left">
          <SearchIcon size={18} />
          <span className="text-[14px] font-normal text-[var(--ds-faint)]">Search friends</span>
        </button>

        {people.length > 0 && (
          <>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] text-[var(--ds-muted)]">Quick add</p>
              <SelectAllButton ids={quickAdd.map((p) => p.id)} selected={members} onChange={setMembers} />
            </div>
            <div className="grid grid-cols-4 gap-2 mb-5">
              {quickAdd.map((p) => {
                const on = members.includes(p.id);
                return (
                  <button key={p.id} type="button" onClick={() => toggle(p.id)} className="flex flex-col items-center gap-1.5" aria-pressed={on}>
                    <span className="relative">
                      <PersonAvatar name={p.name} size={48} />
                      <span
                        className="absolute -right-1 -bottom-1 w-[22px] h-[22px] rounded-full flex items-center justify-center text-white border-2 border-[var(--ds-sheet)]"
                        style={{ background: on ? "var(--color-positive)" : "#1f1f1f" }}
                      >
                        {on ? <CheckIcon size={12} strokeWidth={3} /> : <PlusIcon size={12} strokeWidth={3} />}
                      </span>
                    </span>
                    <span className={`text-[12px] ${on ? "font-bold" : ""}`}>{p.name}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        <p className="text-[11px] text-[var(--ds-muted)] mb-2">Members ({members.length + 1})</p>
        <div className="flex flex-wrap gap-2">
          <span className="h-8 px-5 rounded-full bg-[rgb(186_200_224/0.6)] text-[12px] font-bold flex items-center text-[#1f1f1f]">You</span>
          {members.map((id) => (
            <span key={id} className="h-8 pl-5 pr-2 rounded-full bg-[rgb(186_200_224/0.6)] text-[12px] font-bold flex items-center gap-2 text-[#1f1f1f]">
              {byId(id)?.name}
              <button type="button" aria-label={`Remove ${byId(id)?.name}`} onClick={() => toggle(id)}>
                <CloseIcon size={14} strokeWidth={2.6} />
              </button>
            </span>
          ))}
        </div>
        {error && <p className="text-[13px] ds-neg mt-4" role="alert">{error}</p>}
      </Sheet>

      <MemberPickerSheet
        open={open && picking}
        onClose={() => setPicking(false)}
        people={people}
        initial={members}
        onDone={(ids) => {
          setMembers(ids);
          setPicking(false);
        }}
      />
    </>
  );
}
