import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/auth/telegram/start/route";

const original = { ...process.env };
afterEach(() => {
  for (const name of ["NEXT_PUBLIC_AUTH_MODE", "NEXT_PUBLIC_BASE_PATH", "APP_ORIGIN", "ITRENIA_HUB_ORIGIN", "TELEGRAM_CLIENT_ID", "TELEGRAM_CLIENT_SECRET"]) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
});

test("Hub-only login redirects to the public Hub despite the Vercel request host", async () => {
  process.env.NEXT_PUBLIC_AUTH_MODE = "telegram";
  process.env.NEXT_PUBLIC_BASE_PATH = "/projectowl";
  process.env.APP_ORIGIN = "https://itrenia.com";
  process.env.ITRENIA_HUB_ORIGIN = "https://itreniahub.pages.dev";
  delete process.env.TELEGRAM_CLIENT_ID;
  delete process.env.TELEGRAM_CLIENT_SECRET;
  for (const next of ["/projectowl/groups?groupId=123", "https://evil.test", "/projectowl/api/auth/telegram/start"]) {
    const request = new NextRequest("https://project-owl-staging.vercel.app/projectowl/api/auth/telegram/start?next=" + encodeURIComponent(next));
    const response = await GET(request);
    const location = new URL(response.headers.get("location")!);
    assert.equal(response.status, 307);
    assert.equal(location.origin, "https://itrenia.com");
    assert.equal(location.pathname, "/auth/login");
    assert.equal(location.searchParams.get("return_to"), next.startsWith("/projectowl/groups") ? next : "/projectowl");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});
