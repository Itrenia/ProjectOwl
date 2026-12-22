import { createHash } from "node:crypto";
import { z } from "zod";

const hubUser = z.object({
  uid: z.number().int().positive().safe(),
  name: z.string().min(1).max(256),
  photo: z.string().url().optional(),
});
export type HubUser = z.infer<typeof hubUser>;
export const HUB_SESSION_COOKIE = "session";
export const HUB_SESSION_MAX_AGE = 60 * 60 * 24 * 30;

/** How long a verified session is trusted before asking Hub again. */
export const HUB_SESSION_CACHE_MS = 60_000;

/** Verified users keyed by SHA-256 of the cookie, so the map holds no usable
 * tokens. On globalThis so every route bundle in an instance shares one map.
 * Only Hub-approved sessions get in: a guessed cookie can neither hit nor fill it.
 */
const globalCache = globalThis as typeof globalThis & {
  __owlHubSessions?: Map<string, { user: HubUser; expiresAt: number }>;
};
const verifiedSessions = (globalCache.__owlHubSessions ??= new Map());

/** Hub verifies signatures, expiry and Telegram membership. Never decode a
 * client-supplied cookie as identity, or follow a redirect carrying the cookie.
 */
export async function verifyHubSession(token: string | undefined, origin: string | undefined) {
  if (!token) return { user: null, renewedToken: undefined };
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    return { user: null, renewedToken: "" };
  }
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith("https://")) {
    throw new Error("ITRENIA_HUB_ORIGIN must be a direct HTTPS Hub origin");
  }
  const now = Date.now();
  const key = createHash("sha256").update(token).digest("hex");
  const cached = verifiedSessions.get(key);
  if (cached && cached.expiresAt > now) return { user: cached.user, renewedToken: undefined };

  const response = await fetch(`${origin}/api/session`, {
    headers: { Cookie: `${HUB_SESSION_COOKIE}=${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 401 || response.status === 403) {
    return { user: null, renewedToken: "" };
  }
  if (!response.ok) throw new Error("Itrenia Hub session verification unavailable");
  const user = hubUser.parse(await response.json());
  // Only propagate Hub's session renewal, never arbitrary upstream cookies.
  const renewedToken = response.headers.get("set-cookie")?.match(/^session=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+);/)?.[1];
  // A renewal replaces this cookie, so leave the old one uncached: requests
  // still carrying it keep getting the new cookie, exactly as without a cache.
  if (!renewedToken) {
    for (const [oldKey, entry] of verifiedSessions) {
      if (entry.expiresAt <= now) verifiedSessions.delete(oldKey);
    }
    verifiedSessions.set(key, { user, expiresAt: now + HUB_SESSION_CACHE_MS });
  }
  return { user, renewedToken };
}
