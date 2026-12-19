"use client";

import { useEffect, useRef, useState } from "react";
import { CameraIcon, FlashIcon, ImageIcon, SparkleIcon } from "../ui/icons";

/** Full-screen ItreAI step: page title + content, no nav (it covers it). */
function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="ds-canvas fixed inset-0 z-[55] overflow-y-auto">
      <div className="ds-page min-h-full flex flex-col" style={{ paddingTop: "calc(var(--top-clearance) + 24px)", paddingBottom: "calc(24px + env(safe-area-inset-bottom, 0px))" }}>
        <h1 className="ds-title mb-6">ItreAI Expense</h1>
        {children}
      </div>
    </div>
  );
}

type Torch = MediaTrackCapabilities & { torch?: boolean };

/**
 * Camera step. Shows a live preview where the browser allows it (shutter
 * grabs a frame), and falls back to the system camera / file picker where it
 * doesn't. Album always opens the picker. Flash drives the torch on devices
 * that expose one, and is hidden otherwise.
 */
/** A drawn stand-in receipt, so mock scans work where there's no camera. */
function sampleReceipt(): Promise<File> {
  const c = document.createElement("canvas");
  c.width = 600;
  c.height = 900;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fbfaf7";
  g.fillRect(0, 0, 600, 900);
  g.fillStyle = "#1f1f1f";
  g.font = "bold 40px monospace";
  g.textAlign = "center";
  g.fillText("DINNER", 300, 90);
  g.font = "26px monospace";
  g.textAlign = "left";
  const rows: [string, string][] = [
    ["1 Burger Deluxe", "14.00"],
    ["1 Caesar Salad", "10.00"],
    ["2 Soft Drink", "6.00"],
    ["7 Chicken Wings", "14.00"],
    ["1 Cheesecake", "8.00"],
    ["", ""],
    ["Subtotal", "52.00"],
    ["Tax", "5.20"],
    ["Service", "5.20"],
    ["Discount", "-2.60"],
    ["TOTAL", "59.80"],
  ];
  rows.forEach(([l, r], i) => {
    g.fillText(l, 60, 180 + i * 56);
    g.textAlign = "right";
    g.fillText(r, 540, 180 + i * 56);
    g.textAlign = "left";
  });
  return new Promise((resolve) => c.toBlob((b) => resolve(new File([b!], "sample-receipt.png", { type: "image/png" }))));
}

export function ScanScreen({ onCancel, onNext, sample = false }: { onCancel: () => void; onNext: (file: File) => void; sample?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const albumInput = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(false);
  const [torchable, setTorchable] = useState(false);
  const [torch, setTorch] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setLive(true);
        const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as Torch | undefined;
        setTorchable(!!caps?.torch);
      })
      .catch(() => setLive(false));
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  const takeFile = (file: File | undefined) => {
    if (!file) return;
    setPhoto({ file, url: URL.createObjectURL(file) });
  };

  const shutter = () => {
    const video = videoRef.current;
    if (!live || !video || !video.videoWidth) {
      if (sample) return void sampleReceipt().then(takeFile);
      return cameraInput.current?.click();
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => blob && takeFile(new File([blob], "receipt.jpg", { type: "image/jpeg" })), "image/jpeg", 0.9);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch {
      setTorchable(false);
    }
  };

  const retake = () => {
    setPhoto(null);
    if (!live && !sample) cameraInput.current?.click();
  };

  const corner = "absolute w-10 h-10 border-white";

  return (
    <Screen>
      <div className="relative rounded-[24px] bg-[#2b2b2b] overflow-hidden aspect-[350/455] w-full">
        <video ref={videoRef} playsInline muted className={`absolute inset-0 w-full h-full object-cover ${live && !photo ? "" : "hidden"}`} />
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.url} alt="Your receipt" className="absolute inset-0 w-full h-full object-contain bg-black" />
        )}
        {!live && !photo && (
          <button type="button" onClick={shutter} className="no-hover absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <CameraIcon size={64} strokeWidth={1.4} className="text-[#BAC8E0]" />
            <span className="text-[14px] font-bold">Camera preview</span>
            {sample && <span className="text-[11px] text-white/60">Demo: the shutter takes a sample receipt</span>}
          </button>
        )}
        <span className={`${corner} top-7 left-9 border-t-[3px] border-l-[3px] rounded-tl-[12px]`} />
        <span className={`${corner} top-7 right-9 border-t-[3px] border-r-[3px] rounded-tr-[12px]`} />
        <span className={`${corner} bottom-14 left-9 border-b-[3px] border-l-[3px] rounded-bl-[12px]`} />
        <span className={`${corner} bottom-14 right-9 border-b-[3px] border-r-[3px] rounded-br-[12px]`} />
        <p className="absolute bottom-4 inset-x-0 text-center text-[11.5px] text-white/75">Fit the whole receipt inside the frame</p>
      </div>

      <div className="flex items-center justify-between px-8 mt-6">
        <button type="button" onClick={() => albumInput.current?.click()} className="flex flex-col items-center gap-1.5">
          <span className="w-[54px] h-[54px] rounded-full bg-white/80 border border-white flex items-center justify-center text-[#1f1f1f]">
            <ImageIcon size={22} />
          </span>
          <span className="text-[10.5px] font-bold text-[var(--ds-muted)]">Album</span>
        </button>
        <button type="button" onClick={shutter} aria-label="Take photo" className="w-[76px] h-[76px] rounded-full bg-white p-[5px] shadow-md">
          <span className="block w-full h-full rounded-full bg-[#1f1f1f] border-[3px] border-white outline outline-[3px] outline-[#1f1f1f]" />
        </button>
        <button
          type="button"
          onClick={toggleTorch}
          disabled={!torchable}
          className="flex flex-col items-center gap-1.5 disabled:opacity-40"
          aria-pressed={torch}
          title={torchable ? undefined : "No flash on this camera"}
        >
          <span className={`w-[54px] h-[54px] rounded-full border border-white flex items-center justify-center ${torch ? "bg-[#1f1f1f] text-white" : "bg-white/80 text-[#1f1f1f]"}`}>
            <FlashIcon size={22} />
          </span>
          <span className="text-[10.5px] font-bold text-[var(--ds-muted)]">Flash</span>
        </button>
      </div>

      <div className="mt-auto pt-8 grid grid-cols-3 gap-2.5">
        <button type="button" onClick={onCancel} className="ds-btn ds-btn-pill !h-[56px] !rounded-[28px] !text-[14px] !bg-white/80">Cancel</button>
        <button type="button" onClick={retake} disabled={!photo} className="ds-btn ds-btn-pill !h-[56px] !rounded-[28px] !text-[14px] !bg-white/80 disabled:opacity-50">Take again</button>
        <button type="button" onClick={() => photo && onNext(photo.file)} disabled={!photo} className="ds-btn ds-btn-primary !text-[14px]">Next</button>
      </div>

      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => takeFile(e.target.files?.[0])} />
      <input ref={albumInput} type="file" accept="image/*" hidden onChange={(e) => takeFile(e.target.files?.[0])} />
    </Screen>
  );
}

export function LoadingScreen({ onCancel, onDemoFail }: { onCancel: () => void; onDemoFail?: () => void }) {
  return (
    <Screen>
      <div className="flex-1 flex flex-col items-center justify-center -mt-10">
        <div className="w-[180px] h-[180px] rounded-full bg-white/50 border border-white/70 flex items-center justify-center">
          <div className="w-[128px] h-[128px] rounded-full flex items-center justify-center text-[#1f1f1f]" style={{ background: "linear-gradient(160deg, #BAC8E0, #E6DCDA)" }}>
            <SparkleIcon size={60} />
          </div>
        </div>
        <p className="text-[26px] font-bold mt-8">ItreAI</p>
        <p className="text-[14px] text-[var(--ds-muted)] mt-2">Reading Receipt…</p>
        <div className="flex gap-2.5 mt-5" aria-hidden>
          <span className="ds-dot w-2 h-2 rounded-full bg-[#1f1f1f]" />
          <span className="ds-dot w-2 h-2 rounded-full bg-[#1f1f1f]" />
          <span className="ds-dot w-2 h-2 rounded-full bg-[#1f1f1f]" />
        </div>
        <button type="button" onClick={onCancel} className="ds-btn ds-btn-pill !bg-white/80 !h-[50px] !w-[140px] !rounded-[25px] !text-[14px] mt-10">
          Cancel
        </button>
        {onDemoFail && (
          <button type="button" onClick={onDemoFail} className="mt-5 text-[12px] underline text-[var(--ds-muted)]">
            Demo: make this scan fail
          </button>
        )}
      </div>
    </Screen>
  );
}

export function ErrorScreen({
  message,
  onRetry,
  onManual,
  onRetake,
}: {
  message?: string;
  onRetry: () => void;
  onManual: () => void;
  onRetake: () => void;
}) {
  return (
    <Screen>
      <div className="flex-1 flex flex-col items-center justify-center text-center -mt-6">
        <div className="w-[180px] h-[180px] rounded-full bg-[rgb(158_59_50/0.08)] flex items-center justify-center">
          <div className="w-[128px] h-[128px] rounded-full bg-white/85 border border-[rgb(158_59_50/0.4)] flex items-center justify-center ds-neg text-[56px] font-bold">!</div>
        </div>
        <h2 className="text-[20px] font-bold mt-8">Couldn&apos;t read this receipt</h2>
        <p className="text-[13px] text-[var(--ds-muted)] mt-2 max-w-[300px] leading-snug">
          {message ?? "ItreAI is busy or the photo was unclear. Try again, or enter the expense yourself."}
        </p>
      </div>
      <div className="space-y-3 pt-6">
        <button type="button" onClick={onRetry} className="ds-btn ds-btn-primary w-full">Try again</button>
        <button type="button" onClick={onManual} className="ds-btn ds-btn-pill w-full !h-[56px] !rounded-[28px] !text-[16px] !bg-white">Enter manually</button>
        <div className="flex justify-center">
          <button type="button" onClick={onRetake} className="ds-btn ds-btn-pill !h-10 !px-8 !text-[13px]">Retake photo</button>
        </div>
      </div>
    </Screen>
  );
}
