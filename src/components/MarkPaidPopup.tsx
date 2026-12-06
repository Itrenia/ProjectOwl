"use client";

import { useState } from "react";
import { appFetch } from "@/lib/app-path";
import { Popup, usd } from "./ui/kit";
import { DollarIcon } from "./ui/icons";

export type PendingTransfer = {
  fromUser: { id: string; name: string };
  toUser: { id: string; name: string };
  amount: number;
  groupId?: string;
};

/**
 * "Mark as paid?" — records a payment that happened outside the app. Either
 * side of the transfer may record it (the API enforces that).
 */
export default function MarkPaidPopup({
  transfer,
  meId,
  onClose,
  onDone,
}: {
  transfer: PendingTransfer | null;
  meId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!transfer) return null;
  const iPay = transfer.fromUser.id === meId;
  const who = iPay ? transfer.toUser.name : transfer.fromUser.name;
  const sentence = iPay
    ? `Record that you paid ${who} ${usd(transfer.amount)} outside the app, e.g. by PayNow.`
    : `Record that ${who} paid you ${usd(transfer.amount)} outside the app, e.g. by PayNow.`;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await appFetch("/api/settlements/mark-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromUserId: transfer.fromUser.id,
          toUserId: transfer.toUser.id,
          amount: transfer.amount,
          groupId: transfer.groupId,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Couldn't record the payment");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't record the payment");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popup
      open
      onClose={() => {
        setError(null);
        onClose();
      }}
      icon={<DollarIcon size={24} strokeWidth={2.2} />}
      iconTone="positive"
      title="Mark as paid?"
      body={error ? <span className="ds-neg">{error}</span> : sentence}
      confirmLabel="Mark paid"
      onConfirm={confirm}
      busy={busy}
    />
  );
}
