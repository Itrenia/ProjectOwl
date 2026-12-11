import assert from "node:assert/strict";
import { afterEach, test, mock } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../src/lib/db/schema";
import { verifyHubSession } from "../src/lib/auth/hub-session";
import { visibleUsers } from "../src/lib/auth/user-directory";
import { resolveTelegramUser } from "../src/lib/auth/telegram-user";
import { appPath, appFetch, hubHomeUrl } from "../src/lib/app-path";
import { authMode } from "../src/lib/auth/mode";

const publicOf = ({ id, name, avatarUrl }: { id: string; name: string; avatarUrl: string | null }) => ({ id, name, avatarUrl });

const originalBase = process.env.NEXT_PUBLIC_BASE_PATH;
const originalMode = process.env.NEXT_PUBLIC_AUTH_MODE;
afterEach(() => {
  mock.restoreAll();
  if (originalBase === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
  else process.env.NEXT_PUBLIC_BASE_PATH = originalBase;
  if (originalMode === undefined) delete process.env.NEXT_PUBLIC_AUTH_MODE;
  else process.env.NEXT_PUBLIC_AUTH_MODE = originalMode;
});

test("missing/malformed cookie never calls Hub", async () => {
  const request = mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request"); });
  for (const token of [undefined, "forged", "a.b; injected=1"]) {
    assert.equal((await verifyHubSession(token, "https://hub.test")).user, null);
  }
  assert.equal(request.mock.callCount(), 0);
});

test("Hub verifies identity without exposing secrets or following redirects", async () => {
  const request = mock.method(globalThis, "fetch", async (url: RequestInfo | URL, options?: RequestInit) => {
    assert.equal(url, "https://hub.test/api/session");
    assert.deepEqual(options?.headers, { Cookie: "session=body.signature" });
    assert.equal(options?.redirect, "error");
    assert.equal(options?.cache, "no-store");
    return Response.json({ uid: 42, name: "Alice" }, { headers: { "Set-Cookie": "session=new.signature; HttpOnly; Secure; Path=/" } });
  });
  assert.deepEqual(await verifyHubSession("body.signature", "https://hub.test"), {
    user: { uid: 42, name: "Alice" }, renewedToken: "new.signature",
  });
  assert.equal(request.mock.callCount(), 1);
});

test("expired sessions and removed members clear the shared session", async () => {
  for (const status of [401, 403]) {
    mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    assert.deepEqual(await verifyHubSession("body.signature", "https://hub.test"), { user: null, renewedToken: "" });
    mock.restoreAll();
  }
});

test("upstream failure, invalid identity and insecure configuration fail closed", async () => {
  for (const response of [new Response(null, { status: 503 }), Response.json({ name: "Alice" }), Response.json({ uid: -1, name: "Alice" })]) {
    mock.method(globalThis, "fetch", async () => response);
    await assert.rejects(verifyHubSession("body.signature", "https://hub.test"));
    mock.restoreAll();
  }
  await assert.rejects(verifyHubSession("body.signature", "http://hub.test"));
  await assert.rejects(verifyHubSession("body.signature", undefined));
});

test("Owl URLs stay under its prefix; local development remains at root", async () => {
  process.env.NEXT_PUBLIC_BASE_PATH = "/projectowl";
  process.env.NEXT_PUBLIC_AUTH_MODE = "telegram";
  assert.equal(authMode(), "telegram");
  assert.equal(appPath("/join/token?x=1"), "/projectowl/join/token?x=1");
  mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
    assert.equal(url, "/projectowl/api/groups");
    return Response.json({});
  });
  await appFetch("/api/groups");
  assert.throws(() => appPath("//evil.test"));
  process.env.NEXT_PUBLIC_BASE_PATH = "";
  assert.equal(appPath("/api/groups"), "/api/groups");
});

test("Hub link points at the domain root only when Owl is mounted under Hub", () => {
  process.env.NEXT_PUBLIC_BASE_PATH = "/projectowl";
  assert.equal(hubHomeUrl(), "/");
  process.env.NEXT_PUBLIC_BASE_PATH = "";
  assert.equal(hubHomeUrl(), null);
  delete process.env.NEXT_PUBLIC_BASE_PATH;
  assert.equal(hubHomeUrl(), null);
});

test("first Telegram sign-in creates one account even with concurrent requests", async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile("drizzle/0000_init.sql", "utf8"));
    await client.exec(await readFile("drizzle/0001_thick_sasquatch.sql", "utf8"));
    await client.exec(await readFile("drizzle/0003_wise_elektra.sql", "utf8"));
    await client.exec(await readFile("drizzle/0006_telegram_identity.sql", "utf8"));
    const db = drizzle(client, { schema });
    const identity = { uid: 42, name: "New member", photo: "https://example.com/avatar.jpg" };
    const accounts = await Promise.all(Array.from({ length: 5 }, () => resolveTelegramUser(db, identity)));
    assert.ok(accounts.every(account => account.id === accounts[0].id));
    assert.equal((await db.select().from(schema.users)).length, 1);
    assert.equal(accounts[0].telegramId, "42");
    assert.equal(accounts[0].name, identity.name);
    assert.equal(accounts[0].avatarUrl, identity.photo);
    assert.equal(accounts[0].authId, null);
    assert.match(accounts[0].email, /@telegram\.invalid$/);
    assert.deepEqual(await resolveTelegramUser(db, { uid: 42, name: "Changed name" }), accounts[0]);
    assert.deepEqual(await db.select().from(schema.groupMembers), []);
    assert.deepEqual(await db.select().from(schema.friendships), []);
  } finally { await client.close(); }
});

test("existing links preserve history and names never claim another account", async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile("drizzle/0000_init.sql", "utf8"));
    await client.exec(await readFile("drizzle/0001_thick_sasquatch.sql", "utf8"));
    await client.exec(await readFile("drizzle/0003_wise_elektra.sql", "utf8"));
    await client.exec(await readFile("drizzle/0006_telegram_identity.sql", "utf8"));
    await client.exec("INSERT INTO users (id,name,email,auth_id,telegram_id) VALUES ('legacy','Alice','alice@example.com','11111111-1111-4111-8111-111111111111','44')");
    await client.exec("INSERT INTO groups (id,name,created_by_user_id) VALUES ('private','Private','legacy'); INSERT INTO group_members (id,group_id,user_id) VALUES ('membership','private','legacy')");
    const db = drizzle(client, { schema });
    const [original] = await db.select().from(schema.users);
    assert.deepEqual(await resolveTelegramUser(db, { uid: 44, name: "New name" }), original);
    const stranger = await resolveTelegramUser(db, { uid: 45, name: "Alice" });
    assert.notEqual(stranger.id, original.id);
    assert.notEqual(stranger.email, original.email);
    assert.deepEqual(await visibleUsers(db, stranger.id), [publicOf(stranger)]);
    assert.deepEqual(await visibleUsers(db, stranger.id, original.id), []);
    assert.equal((await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.userId, stranger.id))).length, 0);
    // Unlinking is no longer an account ban, but must never grant old history.
    await db.update(schema.users).set({ telegramId: null }).where(eq(schema.users.id, "legacy"));
    const fresh = await resolveTelegramUser(db, { uid: 44, name: "Alice" });
    assert.notEqual(fresh.id, "legacy");
    assert.deepEqual(await visibleUsers(db, fresh.id), [publicOf(fresh)]);
  } finally { await client.close(); }
});

test("user directory allows self, friends and groupmates but not unrelated profiles", async () => {
  const client = new PGlite();
  try {
    await client.exec(await readFile("drizzle/0000_init.sql", "utf8"));
    await client.exec(await readFile("drizzle/0001_thick_sasquatch.sql", "utf8"));
    await client.exec(await readFile("drizzle/0003_wise_elektra.sql", "utf8"));
    await client.exec(await readFile("drizzle/0006_telegram_identity.sql", "utf8"));
    const db = drizzle(client, { schema });
    for (const id of ["self", "friend", "groupmate", "stranger"]) {
      await db.insert(schema.users).values({ id, name: id, email: `${id}@example.com` });
    }
    await db.insert(schema.friendships).values({ id: "edge", userId: "self", friendId: "friend" });
    await db.insert(schema.groups).values({ id: "group", name: "Group", createdByUserId: "self" });
    await db.insert(schema.groupMembers).values([
      { id: "m1", groupId: "group", userId: "self" },
      { id: "m2", groupId: "group", userId: "groupmate" },
    ]);
    assert.deepEqual((await visibleUsers(db, "self")).map(u => u.id).sort(), ["friend", "groupmate", "self"]);
    assert.equal((await visibleUsers(db, "self", "groupmate"))[0].id, "groupmate");
    assert.deepEqual(await visibleUsers(db, "self", "stranger"), []);
    assert.deepEqual(await visibleUsers(db, "self", "missing"), []);
  } finally { await client.close(); }
});
