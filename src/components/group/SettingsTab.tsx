"use client";

import { useEffect, useState } from "react";
import { appFetch, appPath } from "@/lib/app-path";
import type { GroupPage } from "@/lib/actions/groups";
import MemberPickerSheet, { type Person } from "../MemberPickerSheet";
import InviteQrSheet from "./InviteQrSheet";
import { PersonAvatar, Popup } from "../ui/kit";
import { CheckIcon, CloseIcon, PencilIcon, TrashIcon } from "../ui/icons";

/**
 * Group settings: rename, members (+ Add, remove), invite link (copy or QR
 * code), delete.
 * Only the creator can manage payment bots, remove members or delete the group.
 */
export default function SettingsTab({
  group,
  meId,
  onChanged,
  onDeleted,
}: {
  group: GroupPage;
  meId: string;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const isAdmin = group.createdByUserId === meId;
  const [name, setName] = useState(group.name);
  const [editing, setEditing] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [pendingBot, setPendingBot] = useState<{ appId: string; restore: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => setName(group.name), [group.name]);
  useEffect(() => {
    appFetch("/api/users")
      .then((r) => r.json())
      .then((j) => j.success && setPeople((j.data as Person[]).filter((p) => p.id !== meId)))
      .catch(() => {});
  }, [meId]);

  const call = async (url: string, init: RequestInit) => {
    setBusy(true);
    setNote(null);
    try {
      const res = await appFetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Something went wrong");
      return json;
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Something went wrong");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const saveName = async () => {
    setEditing(false);
    const next = name.trim();
    if (!next || next === group.name) return setName(group.name);
    if (await call(`/api/groups/${group.id}`, { method: "PATCH", body: JSON.stringify({ name: next }) })) onChanged();
    else setName(group.name);
  };

  const addMembers = async (ids: string[]) => {
    if (await call(`/api/groups/${group.id}/members`, { method: "POST", body: JSON.stringify({ userIds: ids }) })) {
      setAdding(false);
      onChanged();
    }
  };

  const addBot = async () => {
    if (!pendingBot) return;
    const ok = await call(`/api/groups/${group.id}/bots`, {
      method: "POST", body: JSON.stringify({ appId: pendingBot.appId }),
    });
    setPendingBot(null);
    if (ok) onChanged();
  };

  const removeMember = async () => {
    if (!removing) return;
    const ok = await call(`/api/groups/${group.id}/members?userId=${removing.id}`, { method: "DELETE" });
    setRemoving(null);
    if (ok) { setCopied(false); setQrUrl(null); onChanged(); }
  };

  const deleteGroup = async () => {
    const ok = await call(`/api/groups/${group.id}`, { method: "DELETE" });
    setDeleting(false);
    if (ok) onDeleted();
  };

  const newInviteUrl = async (): Promise<string | null> => {
    const json = await call(`/api/groups/${group.id}/invites`, { method: "POST" });
    return json ? `${window.location.origin}${appPath(json.data.path)}` : null;
  };

  const showInviteQr = async () => {
    const url = await newInviteUrl();
    if (url) setQrUrl(url);
  };

  const copyInvite = async () => {
    const url = await newInviteUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNote(`Copy this link: ${url}`);
    }
  };

  const members = [...group.members, ...group.removedMembers].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));

  return (
    <div className="space-y-3">
      <section className="ds-card p-3">
        <h2 className="text-[13px] font-bold mb-2 px-1">Group name</h2>
        <div className="ds-field flex items-center gap-2 !bg-white" data-open={editing}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={() => setEditing(true)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            maxLength={60}
            aria-label="Group name"
            className="flex-1 bg-transparent outline-none text-[14px] font-normal text-[#1f1f1f]"
          />
          <span className="text-[#1f1f1f]">{editing ? <CheckIcon size={18} /> : <PencilIcon size={16} />}</span>
        </div>
      </section>

      <section className="ds-card p-3">
        <div className="flex items-center justify-between mb-2 px-1">
          <h2 className="text-[13px] font-bold">Group members</h2>
          <button type="button" onClick={() => setAdding(true)} className="ds-btn ds-btn-dark-sm !h-[28px] !text-[11.5px] !px-5">
            + Add
          </button>
        </div>
        <ul className="space-y-1.5">
          {members.map((m) => (
            <li key={m.id} className="ds-row flex items-center gap-3 pl-2 pr-1.5 h-[38px] !rounded-[10px]">
              <PersonAvatar name={m.name} size={26} />
              <span className="flex-1 text-[13.5px]">{m.id === meId ? "You" : m.name}</span>
              {m.isBot && <span className="text-[11px] font-bold text-[var(--ds-muted)]">Bot</span>}
              {m.removedAt ? (
                <>
                  <span className="text-[11px] text-[var(--ds-muted)]">Removed</span>
                  {!m.isBot && <button type="button" disabled={busy} onClick={() => addMembers([m.id])}
                    aria-label={`Restore ${m.name}`} className="ds-btn ds-btn-dark-sm !h-[28px] !text-[11.5px]">
                    Restore
                  </button>}
                </>
              ) : m.id === group.createdByUserId ? (
                <span className="text-[10.5px] text-[var(--ds-muted)] pr-2">Admin</span>
              ) : (
                isAdmin && (
                  <button type="button" aria-label={`Remove ${m.name}`} onClick={() => setRemoving(m)} className="ds-icon-btn !w-7 !h-7 !rounded-[8px]">
                    <CloseIcon size={15} strokeWidth={2.4} />
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      </section>

      {isAdmin && (
        <section className="ds-card p-3" aria-label="Payment bots">
          <h2 className="text-[13px] font-bold px-1">Payment bots</h2>
          <p className="text-[12px] text-[var(--ds-muted)] mt-1 px-1">
            {group.paymentBots?.length
              ? "Bots can record and reverse payments for this group."
              : "No payment apps are configured. Set OWL_PAYMENT_APPS on the Owl server to enable bots."}
          </p>
          <ul className="space-y-1.5">
            {group.paymentBots?.map(({ appId, status }) => (
              <li key={appId} className="ds-row flex items-center gap-3 pl-2 pr-1.5 min-h-[44px] !rounded-[10px] first:mt-3">
                <PersonAvatar name={appId} size={26} />
                <span className="flex-1 min-w-0 truncate text-[13.5px]">{appId}</span>
                {status === "active" ? (
                  <span className="ds-pos text-[12px] font-semibold pr-2">Active</span>
                ) : (
                  <button type="button" className="ds-btn ds-btn-dark-sm !h-[32px] !text-[12px] !px-4"
                    disabled={busy} onClick={() => setPendingBot({ appId, restore: status === "removed" })}
                    aria-label={`${status === "removed" ? "Restore" : "Add"} ${appId} bot`}>
                    {status === "removed" ? "Restore bot" : "Add bot"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ds-card p-3 flex items-center gap-3">
        <div className="flex-1">
          <h2 className="text-[13px] font-bold">Invite link</h2>
          <p className="text-[11px] text-[var(--ds-muted)] leading-snug mt-0.5">Anyone with the link can join. Expires in 7 days.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <button type="button" onClick={copyInvite} disabled={busy} className="ds-btn ds-btn-pill !bg-white !text-[#1f1f1f] !h-[32px] !text-[11.5px] !w-[94px]">
            {copied ? "Copied" : "Copy link"}
          </button>
          <button type="button" onClick={showInviteQr} disabled={busy} className="ds-btn ds-btn-pill !bg-white !text-[#1f1f1f] !h-[32px] !text-[11.5px] !w-[94px]">
            QR code
          </button>
        </div>
      </section>

      {note && <p className="text-[12.5px] ds-neg px-1 break-all" role="alert">{note}</p>}

      {isAdmin && (
        <button type="button" onClick={() => setDeleting(true)} className="ds-btn ds-btn-danger-outline w-full !mt-4">
          <TrashIcon size={18} />
          Delete Group
        </button>
      )}

      <InviteQrSheet open={!!qrUrl} onClose={() => setQrUrl(null)} url={qrUrl} groupName={group.name} />
      <MemberPickerSheet open={adding} onClose={() => setAdding(false)} people={people} exclude={members.map((m) => m.id)} onDone={addMembers} busy={busy} />

      {isAdmin && pendingBot && (
        <Popup
          open
          onClose={() => setPendingBot(null)}
          icon={<CheckIcon size={22} />}
          title={`${pendingBot.restore ? "Restore" : "Add"} ${pendingBot.appId}?`}
          body={`Allow ${pendingBot.appId} to record and reverse payments in ${group.name}, including payments for removed members. Groups with payment bot history cannot be deleted.`}
          confirmLabel={pendingBot.restore ? "Restore bot" : "Add bot"}
          onConfirm={addBot}
          busy={busy}
        />
      )}

      <Popup
        open={!!removing}
        onClose={() => setRemoving(null)}
        icon={<CloseIcon size={24} strokeWidth={2.2} />}
        iconTone="negative"
        title={`Remove ${removing?.name ?? ""}?`}
        body={`${removing?.name ?? "They"} will lose access to ${group.name}. Their history and balances will stay. Existing invite links will expire.`}
        confirmLabel="Remove"
        danger
        busy={busy}
        onConfirm={removeMember}
      />
      <Popup
        open={deleting}
        onClose={() => setDeleting(false)}
        icon={<TrashIcon size={24} />}
        iconTone="negative"
        title="Delete group?"
        body={`${group.name} and all its expenses will be removed for everyone. This can't be undone.`}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={deleteGroup}
      />
    </div>
  );
}
