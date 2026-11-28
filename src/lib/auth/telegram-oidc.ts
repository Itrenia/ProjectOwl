import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import type { HubUser } from "./hub-session";

const TELEGRAM_ISSUER = "https://oauth.telegram.org";
const telegramKeys = createRemoteJWKSet(new URL(`${TELEGRAM_ISSUER}/.well-known/jwks.json`), { timeoutDuration: 5000 });
export const OWL_TELEGRAM_COOKIE = "owl_telegram_session";
export const OWL_LOGIN_COOKIE = "owl_telegram_login";
export const OWL_SESSION_SECONDS = 7 * 24 * 60 * 60;
export const LOGIN_SECONDS = 600;
export const telegramCookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export interface TelegramConfig {
  origin: string;
  basePath: string;
  clientId: string;
  clientSecret: string;
  sessionSecret: string;
}

export function telegramConfig(): TelegramConfig {
  const origin = process.env.APP_ORIGIN ?? "";
  const clientId = process.env.TELEGRAM_CLIENT_ID ?? "";
  const clientSecret = process.env.TELEGRAM_CLIENT_SECRET ?? "";
  const sessionSecret = process.env.TELEGRAM_SESSION_SECRET ?? "";
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith("https://") ||
      !/^[1-9]\d*$/.test(clientId) || !clientSecret || sessionSecret.length < 32 ||
      (basePath !== "" && basePath !== "/projectowl")) {
    throw new Error("Standalone Telegram login is not configured");
  }
  return { origin, basePath, clientId, clientSecret, sessionSecret };
}

export function telegramCallbackUrl(config: TelegramConfig): string {
  return `${config.origin}${config.basePath}/api/auth/telegram/callback`;
}

/** Return only to a page in this app, never an external URL or auth endpoint. */
export function telegramReturnTo(value: string | null, basePath: string): string {
  const fallback = basePath || "/";
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return fallback;
  const url = new URL(value, "https://return.invalid");
  if (url.origin !== "https://return.invalid" ||
      (basePath && url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`))) return fallback;
  // Decode for validation too, to reject encoded slash/backslash auth-loop tricks.
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return fallback; }
  if (/[\\\u0000-\u001f]/.test(path) || path.startsWith("//") ||
      (basePath && path !== basePath && !path.startsWith(`${basePath}/`)) ||
      path.startsWith(`${basePath}/api/`) || path.startsWith(`${basePath}/auth/`)) return fallback;
  return url.pathname + url.search;
}

async function sign(payload: Record<string, unknown>, config: TelegramConfig, audience: string, seconds: number) {
  return new SignJWT(payload).setProtectedHeader({ alg: "HS256" })
    .setIssuer(config.origin).setAudience(audience).setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .sign(new TextEncoder().encode(config.sessionSecret));
}

async function verify(token: string, config: TelegramConfig, audience: string) {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(config.sessionSecret), {
    issuer: config.origin, audience, algorithms: ["HS256"], requiredClaims: ["exp", "iat"],
  });
  return payload;
}

export async function startTelegramLogin(config: TelegramConfig, returnTo: string | null) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const transaction = await sign({ state, verifier, returnTo: telegramReturnTo(returnTo, config.basePath) }, config, "owl-login", LOGIN_SECONDS);
  const url = new URL(`${TELEGRAM_ISSUER}/auth`);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: telegramCallbackUrl(config),
    response_type: "code", scope: "openid profile", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.toString(), transaction };
}

const loginTransaction = z.object({ state: z.string().min(1), verifier: z.string().min(43), returnTo: z.string() });
const sessionIdentity = z.object({ uid: z.number().int().positive().safe(), name: z.string().min(1) });

/** Code exchange only after the browser-bound signed transaction and state match. */
export async function completeTelegramLogin(
  config: TelegramConfig, params: URLSearchParams, transaction: string | undefined,
  keys: CryptoKey | JWTVerifyGetKey = telegramKeys,
) {
  if (!transaction) throw new Error("Missing login transaction");
  const tx = loginTransaction.parse(await verify(transaction, config, "owl-login"));
  const state = params.get("state") ?? "";
  const code = params.get("code");
  const expected = Buffer.from(tx.state);
  const actual = Buffer.from(state);
  if (!code || params.has("error") || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new Error("Invalid login callback");
  }
  const response = await fetch(`${TELEGRAM_ISSUER}/token`, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: config.clientId,
      redirect_uri: telegramCallbackUrl(config), code_verifier: tx.verifier }),
  });
  if (!response.ok) throw new Error("Telegram code exchange failed");
  const { id_token } = z.object({ id_token: z.string() }).parse(await response.json());
  const { payload } = await jwtVerify(id_token, keys, {
    issuer: TELEGRAM_ISSUER, audience: config.clientId, algorithms: ["RS256"], requiredClaims: ["exp", "iat", "sub"],
  });
  // Telegram's `id` is the numeric Telegram identity; `sub` is a different ID.
  const id = payload.id;
  if ((typeof id !== "number" && typeof id !== "string") || !/^[1-9]\d*$/.test(String(id))) {
    throw new Error("Invalid Telegram user ID");
  }
  const user = sessionIdentity.parse({ uid: Number(id), name: typeof payload.name === "string" && payload.name ? payload.name : "Member" });
  return { user, returnTo: telegramReturnTo(tx.returnTo, config.basePath) };
}

export function createTelegramSession(user: HubUser, config: TelegramConfig) {
  return sign(sessionIdentity.parse(user), config, "owl-session", OWL_SESSION_SECONDS);
}

export async function readTelegramSession(token: string | undefined): Promise<HubUser | null> {
  if (!token) return null;
  try {
    return sessionIdentity.parse(await verify(token, telegramConfig(), "owl-session"));
  } catch { return null; }
}
