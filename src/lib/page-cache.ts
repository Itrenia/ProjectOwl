/**
 * Last known answer per GET URL, kept in memory so a tab you come back to
 * draws at once and refreshes behind it (#148). Pages use it through
 * `usePageData`; this file is the store alone, with no React or fetch.
 *
 * Memory only: a reload, which sign-in and sign-out both do, starts empty.
 * URLs carry `userId` so that if the account changes without a reload, one
 * account's answers are never shown to another. The server ignores it.
 */
type Listener = (data: unknown) => void;

const answers = new Map<string, unknown>();
const inFlight = new Map<string, Promise<unknown>>();
const listeners = new Map<string, Set<Listener>>();
/** Bumped by every drop, so an answer requested before one is never kept. */
let generation = 0;

/** The last answer for `url`, or undefined when there is none to trust. */
export function peekPageData<T>(url: string): T | undefined {
  return answers.get(url) as T | undefined;
}

/**
 * Fetch `url`, keep the answer and tell everyone showing it. Callers asking
 * while a request is already out share that request.
 */
export function refreshPageData<T>(url: string, get: (url: string) => Promise<T>): Promise<T> {
  const running = inFlight.get(url);
  if (running) return running as Promise<T>;

  const started = generation;
  const request: Promise<T> = get(url)
    .then((data) => {
      // Something was saved while this was out, so it may predate the save.
      if (generation !== started) return refreshPageData(url, get);
      answers.set(url, data);
      listeners.get(url)?.forEach((tell) => tell(data));
      return data;
    })
    .finally(() => {
      if (inFlight.get(url) === request) inFlight.delete(url);
    });
  inFlight.set(url, request);
  return request;
}

/** Hear about every new answer for `url`. Returns the unsubscribe. */
export function watchPageData(url: string, tell: Listener): () => void {
  const watching = listeners.get(url) ?? new Set<Listener>();
  listeners.set(url, watching.add(tell));
  return () => {
    watching.delete(tell);
  };
}

/**
 * Forget everything. Screens already up keep what they show until their next
 * refresh; anything opened from here on waits for real numbers.
 */
export function dropPageData(): void {
  generation++;
  answers.clear();
  inFlight.clear();
}

const MONEY_ROUTES = /^\/api\/(transactions|settlements|groups|invites)\b/;

/** Does this request change groups, balances or activity? */
export function changesPageData(path: string, method = "GET"): boolean {
  return method.toUpperCase() !== "GET" && MONEY_ROUTES.test(path);
}
