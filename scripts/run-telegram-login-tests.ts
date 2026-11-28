import assert from "node:assert/strict";
import { afterEach, test, mock } from "node:test";
import { createHash } from "node:crypto";
import { generateKeyPair, SignJWT, jwtVerify } from "jose";
import {
  completeTelegramLogin, createTelegramSession, readTelegramSession,
  startTelegramLogin, telegramCallbackUrl, telegramConfig, telegramReturnTo,
  type TelegramConfig,
} from "../src/lib/auth/telegram-oidc";
import { POST as logout } from "../src/app/api/auth/telegram/logout/route";

const config: TelegramConfig = {
  origin: "https://owl.test", basePath: "", clientId: "123456", clientSecret: "test-client-secret",
  sessionSecret: "a-test-only-signing-secret-at-least-32-chars",
};
const envKeys = ["APP_ORIGIN", "TELEGRAM_CLIENT_ID", "TELEGRAM_CLIENT_SECRET", "TELEGRAM_SESSION_SECRET", "NEXT_PUBLIC_BASE_PATH", "NEXT_PUBLIC_AUTH_MODE", "ITRENIA_HUB_ORIGIN"];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
function configure() {
  Object.assign(process.env, {
    APP_ORIGIN: config.origin, TELEGRAM_CLIENT_ID: config.clientId,
    TELEGRAM_CLIENT_SECRET: config.clientSecret, TELEGRAM_SESSION_SECRET: config.sessionSecret,
    NEXT_PUBLIC_BASE_PATH: "", NEXT_PUBLIC_AUTH_MODE: "telegram",
  });
}
afterEach(() => {
  mock.restoreAll();
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

async function transaction() {
  const result = await startTelegramLogin(config, "/join/test?from=invite");
  const params = new URLSearchParams({ state: new URL(result.url).searchParams.get("state")!, code: "one-use-code" });
  return { ...result, params };
}

async function idToken(overrides: Record<string, unknown> = {}) {
  const keys = await generateKeyPair("RS256");
  const token = await new SignJWT({ id: "966510001", name: "Test member", ...overrides })
    .setProtectedHeader({ alg: "RS256" }).setIssuer("https://oauth.telegram.org")
    .setAudience(config.clientId).setSubject("different-oidc-subject")
    .setIssuedAt().setExpirationTime("5m").sign(keys.privateKey);
  return { ...keys, token };
}

test("standalone configuration works at root and requires HTTPS plus server secrets", () => {
  configure();
  assert.deepEqual(telegramConfig(), config);
  assert.equal(telegramCallbackUrl(config), "https://owl.test/api/auth/telegram/callback");
  assert.equal(telegramCallbackUrl({ ...config, basePath: "/projectowl" }), "https://owl.test/projectowl/api/auth/telegram/callback");
  process.env.APP_ORIGIN = "http://owl.test";
  assert.throws(telegramConfig);
  configure();
  process.env.TELEGRAM_SESSION_SECRET = "short";
  assert.throws(telegramConfig);
});

test("authorization uses fresh browser-bound state and PKCE, preserving a safe return path", async () => {
  const first = await transaction();
  const second = await transaction();
  const url = new URL(first.url);
  assert.equal(url.origin, "https://oauth.telegram.org");
  assert.equal(url.searchParams.get("scope"), "openid profile");
  assert.equal(url.searchParams.get("redirect_uri"), telegramCallbackUrl(config));
  assert.notEqual(url.searchParams.get("state"), new URL(second.url).searchParams.get("state"));
  const { payload } = await jwtVerify(first.transaction, new TextEncoder().encode(config.sessionSecret));
  assert.equal(payload.returnTo, "/join/test?from=invite");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(String(payload.verifier)).digest("base64url"));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.has("client_secret"), false);
});

test("return paths cannot escape Owl or loop through its authentication endpoints", () => {
  for (const path of ["//evil.test", "/\\evil.test", "https://evil.test", "/api/auth/telegram/start", "/%61pi/auth/telegram/start", "/auth/callback", "/%5cevil", "/bad%", "/\n"]) {
    assert.equal(telegramReturnTo(path, ""), "/", path);
  }
  assert.equal(telegramReturnTo("/projectowl/../outside", "/projectowl"), "/projectowl");
  assert.equal(telegramReturnTo("/projectowl-evil", "/projectowl"), "/projectowl");
  assert.equal(telegramReturnTo("/projectowl/join/token?x=1", "/projectowl"), "/projectowl/join/token?x=1");
});

test("missing, forged, expired or mismatched transactions never exchange a code", async () => {
  const tx = await transaction();
  const request = mock.method(globalThis, "fetch", async () => { throw new Error("Must not fetch"); });
  const expired = await new SignJWT({ state: tx.params.get("state"), verifier: "a".repeat(43), returnTo: "/" })
    .setProtectedHeader({ alg: "HS256" }).setIssuer(config.origin).setAudience("owl-login")
    .setIssuedAt(0).setExpirationTime(1).sign(new TextEncoder().encode(config.sessionSecret));
  for (const token of [undefined, "forged", expired]) {
    await assert.rejects(completeTelegramLogin(config, tx.params, token));
  }
  await assert.rejects(completeTelegramLogin(config, new URLSearchParams({ code: "x", state: "wrong" }), tx.transaction));
  await assert.rejects(completeTelegramLogin(config, new URLSearchParams({ state: tx.params.get("state")!, error: "access_denied" }), tx.transaction));
  const session = await createTelegramSession({ uid: 42, name: "Member" }, config);
  await assert.rejects(completeTelegramLogin(config, tx.params, session));
  assert.equal(request.mock.callCount(), 0);
});

test("verified Telegram code exchange resolves numeric id rather than sub", async () => {
  const tx = await transaction();
  const { token, publicKey } = await idToken();
  mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, "https://oauth.telegram.org/token");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    const body = init?.body as URLSearchParams;
    assert.equal(body.get("code"), "one-use-code");
    assert.equal(body.get("redirect_uri"), telegramCallbackUrl(config));
    assert.ok(body.get("code_verifier"));
    assert.equal(new Headers(init?.headers).get("Authorization"), `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`);
    return Response.json({ id_token: token });
  });
  assert.deepEqual(await completeTelegramLogin(config, tx.params, tx.transaction, publicKey), {
    user: { uid: 966510001, name: "Test member" }, returnTo: "/join/test?from=invite",
  });
});

test("invalid identities, wrong issuer/audience, expiry, signature and upstream errors are rejected", async () => {
  const tx = await transaction();
  const keys = await generateKeyPair("RS256");
  const differentKeys = await generateKeyPair("RS256");
  const now = Math.floor(Date.now() / 1000);
  for (const extra of [{ id: undefined }, { id: "not-an-id" }, { id: "9007199254740993" }, { aud: "other-app" }, { iss: "https://evil.test" }, { exp: now - 1 }]) {
    const token = await new SignJWT({ id: 42, sub: "s", name: "Member", iss: "https://oauth.telegram.org", aud: config.clientId, iat: now, exp: now + 60, ...extra })
      .setProtectedHeader({ alg: "RS256" }).sign(keys.privateKey);
    mock.method(globalThis, "fetch", async () => Response.json({ id_token: token }));
    await assert.rejects(completeTelegramLogin(config, tx.params, tx.transaction, keys.publicKey));
    mock.restoreAll();
  }
  const { token } = await idToken();
  mock.method(globalThis, "fetch", async () => Response.json({ id_token: token }));
  await assert.rejects(completeTelegramLogin(config, tx.params, tx.transaction, differentKeys.publicKey));
  mock.restoreAll();
  mock.method(globalThis, "fetch", async () => new Response(null, { status: 502 }));
  await assert.rejects(completeTelegramLogin(config, tx.params, tx.transaction, keys.publicKey));
});

test("Owl sessions verify signature, origin, audience and expiration", async () => {
  configure();
  const token = await createTelegramSession({ uid: 966510001, name: "Member" }, config);
  assert.deepEqual(await readTelegramSession(token), { uid: 966510001, name: "Member" });
  assert.equal(await readTelegramSession(undefined), null);
  assert.equal(await readTelegramSession(`${token.slice(0, -4)}xxxx`), null);
  assert.equal(await readTelegramSession((await transaction()).transaction), null);
  const expired = await new SignJWT({ uid: 966510001, name: "Member" })
    .setProtectedHeader({ alg: "HS256" }).setIssuer(config.origin).setAudience("owl-session")
    .setIssuedAt(0).setExpirationTime(1).sign(new TextEncoder().encode(config.sessionSecret));
  assert.equal(await readTelegramSession(expired), null);
  process.env.APP_ORIGIN = "https://other.test";
  assert.equal(await readTelegramSession(token), null);
});

test("logout clears both sessions when Hub is configured and rejects cross-origin requests", async () => {
  configure();
  process.env.ITRENIA_HUB_ORIGIN = "https://hub.test";
  const response = await logout(new Request("https://owl.test/api/auth/telegram/logout", { method: "POST", headers: { Origin: "https://owl.test" } }));
  assert.equal(response.status, 200);
  const cookies = response.headers.getSetCookie();
  for (const name of ["owl_telegram_session", "owl_telegram_login", "session"]) {
    assert.ok(cookies.some(cookie => cookie.startsWith(`${name}=`) && cookie.includes("Max-Age=0")));
  }
  assert.equal((await logout(new Request("https://owl.test/api/auth/telegram/logout", { method: "POST", headers: { Origin: "https://evil.test" } }))).status, 403);
  assert.equal((await logout(new Request("http://localhost:3000/api/auth/telegram/logout", { method: "POST", headers: { Origin: "https://owl.test" } }))).status, 200);
  delete process.env.APP_ORIGIN;
  assert.equal((await logout(new Request("http://localhost:3000/api/auth/telegram/logout", { method: "POST", headers: { Origin: "https://hub.test", Host: "hub.test" } }))).status, 200);
  assert.equal((await logout(new Request("http://localhost:3000/api/auth/telegram/logout", { method: "POST", headers: { Origin: "https://evil.test", Host: "hub.test" } }))).status, 403);
});
