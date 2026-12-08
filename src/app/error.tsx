"use client";

import { appPath } from "@/lib/app-path";

import { useEffect } from "react";

/**
 * Route-level error boundary.
 *
 * Without this file a client-side render error unmounts the tree and React
 * renders nothing — the page goes blank with no message anywhere, and the
 * console entry is easy to miss on mobile where there is no console at all.
 * A whole day was lost to a "blank page" that was really an uncaught render
 * error wearing the same clothes as a caching bug.
 *
 * So this deliberately shows the error text rather than a friendly apology.
 * The audience for a crash screen is whoever has to fix it.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[render error]", error);
  }, [error]);

  return (
    <main className="ds-page min-h-dvh flex flex-col justify-center">
      <section className="ds-card !rounded-[28px] px-6 py-8 text-center">
        <div className="w-[60px] h-[60px] mx-auto rounded-[16px] bg-[rgb(158_59_50/0.12)] ds-neg flex items-center justify-center text-[28px] font-bold">!</div>
        <h1 className="text-[22px] font-bold mt-4">Something broke</h1>
        <p className="text-[13px] text-[var(--ds-muted)] mt-1.5">This screen failed to render. Here&apos;s what went wrong.</p>
        <pre className="mt-5 overflow-x-auto rounded-[14px] bg-white/80 border border-[rgb(31_31_31/0.1)] p-3 text-left text-[11.5px] text-[#1f1f1f] whitespace-pre-wrap break-words">
          {error.message || "No error message"}
          {error.digest ? `\n\ndigest: ${error.digest}` : ""}
        </pre>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button type="button" onClick={reset} className="ds-btn ds-btn-primary !h-12 !text-[14px]">Try again</button>
          <button
            type="button"
            onClick={() => {
              window.location.href = appPath("/");
            }}
            className="ds-btn ds-btn-pill !h-12 !rounded-3xl !text-[14px] !bg-white"
          >
            Go home
          </button>
        </div>
      </section>
    </main>
  );
}
