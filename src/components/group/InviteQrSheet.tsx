"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Sheet } from "../ui/kit";

/**
 * QR code for a group invite link, so someone nearby can scan it to join
 * instead of being sent the link. Encoded in the browser: the link is a
 * join credential, so it never goes to a third-party QR service.
 */
export default function InviteQrSheet({
  open,
  onClose,
  url,
  groupName,
}: {
  open: boolean;
  onClose: () => void;
  url: string | null;
  groupName: string;
}) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!url) return setImage(null);
    let cancelled = false;
    setFailed(false);
    QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: "M" })
      .then((data) => !cancelled && setImage(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [url]);

  const fileName = `join-${groupName.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "group"}.png`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Scan to join"
      subtitle={`${groupName} · expires in 7 days`}
      tall={false}
      closeStyle="round"
      footer={
        image && (
          <a href={image} download={fileName} className="ds-btn ds-btn-primary w-full">
            Save image
          </a>
        )
      }
    >
      <div className="flex flex-col items-center gap-3 pt-2">
        <div className="w-full max-w-[280px] aspect-square rounded-[18px] bg-white p-3 flex items-center justify-center border border-[var(--ds-field-stroke)]">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing for next/image to optimise
            <img src={image} alt={`QR code to join ${groupName}`} className="w-full h-full" />
          ) : failed ? (
            <p className="text-[12.5px] ds-neg text-center">Couldn&apos;t make the QR code. Use Copy link instead.</p>
          ) : (
            <span className="text-[12px] text-[var(--ds-muted)]">Making QR code…</span>
          )}
        </div>
        <p className="text-[11.5px] text-[var(--ds-muted)] text-center leading-snug">
          Anyone who scans this can join the group.
        </p>
      </div>
    </Sheet>
  );
}
