import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { NextRequest } from "next/server";
import { owlAccessMode } from "../src/lib/auth/access-mode";
import { telegramIdentity } from "../src/lib/auth/telegram-identity";
import { createTelegramSession, type TelegramConfig } from "../src/lib/auth/telegram-oidc";
import { GET as startLogin } from "../src/app/api/auth/telegram/start/route";
import { GET as callback } from "../src/app/api/auth/telegram/callback/route";

const config: TelegramConfig = {
  origin: "https://itrenia.com", basePath: "/projectowl", clientId: "123456",
  clientSecret: "test-client-secret", sessionSecret: "test-only-session-secret-at-least-32-characters",
};
const keys = ["OWL_ACCESS_MODE", "NEXT_PUBLIC_AUTH_MODE", "NEXT_PUBLIC_BASE_PATH", "APP_ORIGIN", "ITRENIA_HUB_ORIGIN", "TELEGRAM_CLIENT_ID", "TELEGRAM_CLIENT_SECRET", "TELEGRAM_SESSION_SECRET"];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
beforeEach(() => {
  Object.assign(process.env, {
    OWL_ACCESS_MODE: "public", NEXT_PUBLIC_AUTH_MODE: "telegram", NEXT_PUBLIC_BASE_PATH: config.basePath,
    APP_ORIGIN: config.origin, ITRENIA_HUB_ORIGIN: "https://itreniahub.pages.dev",
    TELEGRAM_CLIENT_ID: config.clientId, TELEGRAM_CLIENT_SECRET: config.clientSecret,
    TELEGRAM_SESSION_SECRET: config.sessionSecret,
  });
});
afterEach(() => {
  mock.restoreAll();
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

test("unset mode preserves public access; invalid settings never permit login", async () => {
  delete process.env.OWL_ACCESS_MODE;
  assert.equal(owlAccessMode(), "public");
  for (const value of ["", "PRIVATE", "privte"]) {
    process.env.OWL_ACCESS_MODE = value;
    assert.throws(owlAccessMode);
    await assert.rejects(telegramIdentity());
  }
});

test("public mode accepts a verified standalone identity without requiring Hub membership", async () => {
  const user = { uid: 42, name: "Public user" };
  const token = await createTelegramSession(user, config);
  const fetch = mock.method(globalThis, "fetch", async () => { throw new Error("Hub should not be contacted"); });
  assert.deepEqual((await telegramIdentity(token, "hub.cookie")).user, user);
  assert.equal(fetch.mock.callCount(), 0);
  const response = await startLogin(new NextRequest("https://vercel.test/projectowl/api/auth/telegram/start?next=/projectowl/groups"));
  assert.equal(new URL(response.headers.get("location")!).origin, "https://oauth.telegram.org");
});

test("switching to private rejects the same standalone session until Hub verifies membership", async () => {
  const token = await createTelegramSession({ uid: 42, name: "Public user" }, config);
  assert.equal((await telegramIdentity(token)).user?.uid, 42);
  process.env.OWL_ACCESS_MODE = "private";
  assert.equal((await telegramIdentity(token)).user, null);
  mock.method(globalThis, "fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    assert.deepEqual(init?.headers, { Cookie: "session=hub.cookie" });
    return Response.json({ uid: 43, name: "Hub member" }, { headers: { "Set-Cookie": "session=renewed.cookie; Path=/; Secure" } });
  });
  assert.deepEqual(await telegramIdentity(token, "hub.cookie"), {
    user: { uid: 43, name: "Hub member" }, renewedToken: "renewed.cookie",
  });
  process.env.OWL_ACCESS_MODE = "public";
  assert.equal((await telegramIdentity(token)).user?.uid, 42);
});

test("private mode cannot fall back to standalone for denied, unavailable or unconfigured Hub", async () => {
  const token = await createTelegramSession({ uid: 42, name: "Public user" }, config);
  process.env.OWL_ACCESS_MODE = "private";
  for (const status of [401, 403, 503]) {
    mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    if (status === 503) await assert.rejects(telegramIdentity(token, "hub.cookie"));
    else assert.equal((await telegramIdentity(token, "hub.cookie")).user, null);
    mock.restoreAll();
  }
  delete process.env.ITRENIA_HUB_ORIGIN;
  assert.equal((await telegramIdentity(token, "hub.cookie")).user, null);
});

test("private login uses Hub even with standalone credentials and preserves safe return paths", async () => {
  process.env.OWL_ACCESS_MODE = "private";
  for (const next of ["/projectowl/join/invite?x=1", "https://evil.test", "/projectowl/api/auth/telegram/start"]) {
    const response = await startLogin(new NextRequest("https://vercel.test/projectowl/api/auth/telegram/start?next=" + encodeURIComponent(next)));
    const location = new URL(response.headers.get("location")!);
    assert.equal(location.origin, config.origin);
    assert.equal(location.pathname, "/auth/login");
    assert.equal(location.searchParams.get("return_to"), next.startsWith("/projectowl/join") ? next : "/projectowl");
    assert.equal(response.headers.get("set-cookie"), null);
  }
});

test("private mode rejects an in-flight standalone callback before exchanging its code", async () => {
  process.env.OWL_ACCESS_MODE = "private";
  const fetch = mock.method(globalThis, "fetch", async () => { throw new Error("Must not exchange code"); });
  const response = await callback(new NextRequest("https://itrenia.com/projectowl/api/auth/telegram/callback?code=test&state=test"));
  assert.equal(response.status, 403);
  assert.match(response.headers.get("set-cookie")!, /owl_telegram_login=;.*Max-Age=0/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(fetch.mock.callCount(), 0);
});

test("private login reports configuration failure instead of using standalone credentials", async () => {
  process.env.OWL_ACCESS_MODE = "private";
  delete process.env.ITRENIA_HUB_ORIGIN;
  const response = await startLogin(new NextRequest("https://itrenia.com/projectowl/api/auth/telegram/start"));
  const location = new URL(response.headers.get("location")!);
  assert.equal(location.pathname, "/projectowl/");
  assert.equal(location.searchParams.get("auth_error"), "configuration");
});
