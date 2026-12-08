"use client";

import { useEffect, useState } from "react";
import { Popup } from "@/components/ui/kit";
import { TrashIcon } from "@/components/ui/icons";
import { cancelLeave, confirmLeave, subscribeDraftGuard } from "@/lib/draft-guard";

/**
 * Hosts the "leave without saving?" prompt. Lives in the app shell so the
 * popup isn't trapped inside PageSlider's transformed track.
 */
export default function DraftLeaveGuard() {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => subscribeDraftGuard(setBlocked), []);

  return (
    <Popup
      open={blocked}
      onClose={cancelLeave}
      icon={<TrashIcon size={24} />}
      iconTone="negative"
      title="Leave without saving?"
      body="This expense hasn't been saved. Leaving now discards the items and split you've entered."
      cancelLabel="Keep editing"
      confirmLabel="Discard"
      danger
      onConfirm={confirmLeave}
    />
  );
}
