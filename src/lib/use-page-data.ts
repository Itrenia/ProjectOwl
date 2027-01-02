"use client";

import { useCallback, useEffect, useState } from "react";
import { appFetch } from "@/lib/app-path";
import { dropPageData, peekPageData, refreshPageData, watchPageData } from "@/lib/page-cache";

/** The server answered, and said no. Its message is fit to show. */
class RefusedError extends Error {}

async function getData(url: string): Promise<unknown> {
  const res = await appFetch(url);
  // Signed out: don't leave the account's figures behind for the next screen.
  if (res.status === 401) dropPageData();
  const json = await res.json();
  if (!json.success) throw new RefusedError(json.error ?? "");
  return json.data;
}

/**
 * A page's data from `url`, shared between screens: the last known answer
 * straight away if there is one, then whatever each `refresh()` brings back.
 * Nothing is fetched until `refresh()` is called (see `useLoadOnEnter`).
 *
 * `loading` is only true while there is nothing to show. If a refresh fails,
 * `error` is set and the old data stays. `url` is null while signed out.
 */
export function usePageData<T>(url: string | null, failedMessage: string) {
  const [data, setData] = useState<T | undefined>(() => (url ? peekPageData<T>(url) : undefined));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!url) return;
    return watchPageData(url, (fresh) => {
      setData(fresh as T);
      setError(null);
    });
  }, [url]);

  const refresh = useCallback(() => {
    if (!url) return;
    refreshPageData(url, getData).catch((e) =>
      setError(e instanceof RefusedError ? e.message || failedMessage : "Couldn't reach the server")
    );
  }, [url, failedMessage]);

  return { data, error, loading: !!url && data === undefined && !error, refresh };
}
