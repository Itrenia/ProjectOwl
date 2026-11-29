import assert from "node:assert/strict";
import { test } from "node:test";
import { proxyOwl } from "./worker.mjs";

const publicOrigin = "https://itrenia.com";
const owlOrigin = "https://project-owl-staging.vercel.app";

test("only the public Owl namespace is forwarded", async () => {
  for (const url of [publicOrigin + "/", publicOrigin + "/auth/login", publicOrigin + "/projectowl-other", "https://evil.test/projectowl", publicOrigin + "/projectowl/../api/session"]) {
    const response = await proxyOwl(new Request(url), () => { throw Error("must not fetch"); });
    assert.equal(response.status, 404);
  }
  const response = await proxyOwl(new Request("http://itrenia.com/projectowl?x=1"), () => { throw Error("must not fetch"); });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), publicOrigin + "/projectowl?x=1");
});

test("preserves prefix, query, method, cookies, Origin and upload body", async () => {
  const request = new Request(publicOrigin + "/projectowl/api/receipts/extract?mode=scan", {
    method: "POST", body: "upload-bytes", headers: {
      Cookie: "session=body.signature; owl_telegram_session=token",
      Origin: publicOrigin, "Content-Type": "application/octet-stream",
      Host: "itrenia.com", "X-Forwarded-Host": "evil.test", Forwarded: "host=evil.test",
    },
  });
  const response = await proxyOwl(request, async (upstream, options) => {
    assert.equal(upstream.url, owlOrigin + "/projectowl/api/receipts/extract?mode=scan");
    assert.equal(upstream.method, "POST");
    assert.equal(await upstream.text(), "upload-bytes");
    assert.equal(upstream.headers.get("cookie"), request.headers.get("cookie"));
    assert.equal(upstream.headers.get("origin"), publicOrigin);
    assert.equal(upstream.headers.get("x-forwarded-host"), "itrenia.com");
    assert.equal(upstream.headers.get("x-forwarded-proto"), "https");
    assert.equal(upstream.headers.has("host"), false);
    assert.equal(upstream.headers.has("forwarded"), false);
    assert.deepEqual(options, { redirect: "manual", cache: "no-store" });
    return new Response("ok", { status: 201 });
  });
  assert.equal(response.status, 201);
  assert.equal(await response.text(), "ok");
});

test("all Owl methods and static paths retain their namespace", async () => {
  for (const [method, path] of [["GET", "/projectowl"], ["HEAD", "/projectowl/_next/static/chunk.js"], ["DELETE", "/projectowl/api/transactions?id=1"], ["OPTIONS", "/projectowl/api/users"]]) {
    const response = await proxyOwl(new Request(publicOrigin + path, { method }), async upstream => {
      assert.equal(upstream.url, owlOrigin + path);
      assert.equal(upstream.method, method);
      return new Response(null, { status: 204 });
    });
    assert.equal(response.status, 204);
  }
});

test("redirects stay public and distinct Set-Cookie headers survive renewal/logout", async () => {
  for (const location of [owlOrigin + "/projectowl/groups?x=1", "/auth/login?return_to=%2Fprojectowl", "//project-owl-staging.vercel.app/projectowl"]) {
    const headers = new Headers({ location });
    const cookies = ["session=new.sig; Path=/; HttpOnly; Secure", "owl_telegram_session=; Path=/; Max-Age=0"];
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    const response = await proxyOwl(new Request(publicOrigin + "/projectowl"), async () => new Response(null, { status: 307, headers }));
    const expected = new URL(location, owlOrigin);
    assert.equal(response.headers.get("location"), publicOrigin + expected.pathname + expected.search);
    assert.deepEqual(response.headers.getSetCookie(), cookies);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("external redirects are returned to the browser without following or rewriting", async () => {
  const location = "https://oauth.telegram.org/auth?client_id=123&state=test";
  let calls = 0;
  const response = await proxyOwl(new Request(publicOrigin + "/projectowl/api/auth/telegram/start"), async (_, options) => {
    calls++;
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 302, headers: { location } });
  });
  assert.equal(calls, 1);
  assert.equal(response.headers.get("location"), location);
});

test("errors and authenticated responses are not shared-cacheable", async () => {
  for (const status of [200, 401, 403, 404, 500]) {
    const response = await proxyOwl(new Request(publicOrigin + "/projectowl/api/auth/me"), async () => new Response("body", { status, headers: { "Cache-Control": "public, max-age=3600" } }));
    assert.equal(response.status, status);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(response.headers.get("cloudflare-cdn-cache-control"), "no-store");
  }
  const response = await proxyOwl(new Request(publicOrigin + "/projectowl"), async () => { throw new Error("secret upstream detail"); });
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /secret/);
});
