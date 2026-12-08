"use client";

import { Popup } from "@/components/ui/kit";

/** Error notice for failed actions: what went wrong, one OK button. */
export default function ErrorDialog({
  open,
  title = "Something went wrong",
  message,
  dismissLabel = "OK",
  onDismiss,
}: {
  open: boolean;
  title?: string;
  message: string;
  dismissLabel?: string;
  onDismiss: () => void;
}) {
  return (
    <Popup
      open={open}
      onClose={onDismiss}
      icon={<span className="text-[26px] font-bold">!</span>}
      iconTone="negative"
      title={title}
      body={message}
      confirmLabel={dismissLabel}
      onConfirm={onDismiss}
      single
    />
  );
}
