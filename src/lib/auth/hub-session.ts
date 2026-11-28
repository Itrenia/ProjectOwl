import { z } from "zod";

const hubUser = z.object({
  uid: z.number().int().positive().safe(),
  name: z.string().min(1).max(256),
  photo: z.string().url().optional(),
});
export type HubUser = z.infer<typeof hubUser>;
export const HUB_SESSION_COOKIE = "session";
export const HUB_SESSION_MAX_AGE = 60 * 60 * 24 * 30;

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
  return { user, renewedToken };
}
