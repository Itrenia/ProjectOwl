/** Prefix browser URLs; Next Link/router already apply basePath themselves. */
export function appPath(path: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Expected an app-relative path");
  return `${base}${path}`;
}

/** Browser fetches must stay inside Owl when Hub occupies the domain root. */
export function appFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(appPath(path), init);
}
