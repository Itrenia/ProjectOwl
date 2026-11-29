# Itrenia Hub and Project Owl shared login

For the selected deployment with Hub directly on Cloudflare Pages and Owl behind
a Cloudflare Worker, use the [Cloudflare cutover steps](../cloudflare/projectowl-proxy/README.md).
The Vercel-fronted routing below is an alternative, not that cutover sequence.

For Owl running independently at `https://itrenia.com` today, follow
[the standalone Telegram setup](./telegram-standalone-setup.md). The shared-host
layout below is optional and can be enabled later.

Prepared for `https://itrenia.com/` (Hub) and
`https://itrenia.com/projectowl` (Owl / ItreSplit). These remain separate repos,
deployments and databases. The code is opt-in through build configuration;
production settings have not been changed.

## Routing

This section describes the optional Vercel-fronted layout. For Hub hosted
directly on Cloudflare Pages with a Worker routing `/projectowl` to Vercel,
follow the Cloudflare section of [the standalone guide](./telegram-standalone-setup.md#deploy-owl-at-projectowl-with-cloudflare-in-front).

Keep `itrenia.com` attached to the existing Owl Vercel project. Build Owl with
`NEXT_PUBLIC_BASE_PATH=/projectowl`. Its Next.js rewrite proxies every path
outside `/projectowl` to the independently deployed Hub on Cloudflare Pages.
Unknown paths inside `/projectowl` remain Owl 404s.

Hub continues to deploy from `Itrenia/itreniahub`; Owl continues to deploy from
its own repository. Updating Hub does not require rebuilding Owl. Owl's API,
Next assets, images, manifest and invitation URLs live under `/projectowl`.

`ITRENIA_HUB_ORIGIN` must be the direct HTTPS Hub deployment origin (currently
expected to be `https://itreniahub.pages.dev`), not `https://itrenia.com`, to avoid
a proxy loop. The origin must not have a trailing slash or path.

## Session and identity

Hub owns Telegram OIDC, the `session` cookie and Telegram group membership
checks. The cookie already uses `HttpOnly; Secure; SameSite=Lax; Path=/`, so it
covers both apps on the exact same host; no Domain attribute is required.

On each protected Owl request, its backend forwards only that cookie to Hub's
`GET /api/session`. Hub verifies it with its existing middleware and returns
`{ uid, name, photo? }`. Owl validates this response and maps the numeric Telegram
ID to an explicitly linked existing account via `users.telegram_id`. Unlinked
Hub members are denied; Telegram login never creates an Owl account. Hub's
renewed cookie is propagated back to the browser. Invalid sessions and denied membership clear it. Network errors and
invalid responses fail closed. Tokens are not accepted from query strings,
request bodies, display names or browser storage.

Hub-only login needs no Telegram credentials in Owl or Hub signing secret.
Optional standalone Telegram login uses Owl's own client credentials and session
secret, as described in the standalone guide. Owl keeps its own
user IDs, ledger, groups and API authorization. Hub's membership policy still
rechecks after 24 hours; this integration does not promise instant revocation
when someone leaves Telegram. The updated logout handlers clear both apps' cookies on the shared host. Existing stateless cookies do not provide server-side revocation of
copies stolen before logout.

Owl remains invite-only. An administrator links only users already approved
under the existing Gmail invitation policy. Telegram does not supply their Gmail
address, so a Hub login cannot establish that approval on its own. This flow
keeps the existing Owl email and profile and does not create placeholder emails
or merge accounts by display name or Telegram username. A group invite link
also requires an approved linked account; it cannot grant access to Owl itself.

## Preserve existing expense history

Apply `0006_telegram_identity` first. It adds a nullable unique column and leaves
all existing IDs and references untouched. Before enabling Telegram login,
explicitly link only invited users' existing Owl accounts. Obtain the verified
Telegram numeric ID from Hub's owner-only `/api/members` endpoint (the current
Members page does not display IDs), confirm the person owns the invited Gmail
account, and check which existing Owl row belongs to them. A newly invited user
should complete the existing approved Google sign-in first, while Google mode
is available, to establish their Owl row before linking. Sending a Supabase
invitation alone does not create a row in Owl's `public.users` table. Example,
with real verified values substituted by an administrator:

```sql
UPDATE users
SET telegram_id = '<verified Telegram numeric ID>'
WHERE id = '<existing Owl user ID>' AND telegram_id IS NULL
RETURNING id, name, telegram_id;
```

Verify exactly one expected row was linked. A duplicate Telegram ID fails the
unique constraint. Users without a link are denied, even with a valid Hub
session. Existing Supabase auth IDs, emails, profiles and ledger IDs are retained.
No additional schema migration beyond `0006_telegram_identity` is required for
this invite-only policy.

To revoke Telegram access, remove the explicit link:

```sql
UPDATE users
SET telegram_id = NULL
WHERE id = '<existing Owl user ID>'
RETURNING id, name, telegram_id;
```

Owl checks this mapping on every protected request, so removing the link denies
the next request and preserves expense history. This is a manually managed
allowlist: deleting/banning a Supabase Auth user or changing the Google email
allowlist alone does not remove the Telegram link. Revoke the link as part of
removing someone's Owl access. Hub's own session can remain valid for Hub.

Telegram mode relies on Owl's existing API membership checks and server database connection; it does not mint Supabase
Auth sessions or repair the pre-existing RLS limitation in `src/lib/db/rls.ts`.

## Deployment order

1. Deploy the Hub changes first: `/api/session`, session shape validation,
   `/projectowl` navigation links, and the public `/sw.js` cleanup script.
   The cleanup script lets old root-scoped Owl service workers uninstall after
   the root site switches to Hub.
2. Apply Owl's schema migration using the existing deployment migration process
   (`npm run db:migrate:deploy`), and explicitly link the approved accounts
   before switching from Google to Telegram mode.
3. Register `https://itrenia.com/auth/callback` as a Telegram OIDC redirect URI
   and `https://itrenia.com` as a trusted origin in BotFather. Keep the old
   registrations until cutover is verified.
4. Set Hub's `SITE_ORIGIN=https://itrenia.com`. Keep its existing bot, OIDC,
   group, database and session secrets. Do not rotate `SESSION_SECRET` merely
   for this integration. During cutover, changing SITE_ORIGIN means new login
   callbacks target the public domain; coordinate this with step 5.
5. To move Hub to the root and Owl to `/projectowl`, set these on the Owl
   Vercel production deployment and rebuild:

   ```dotenv
   NEXT_PUBLIC_AUTH_MODE=telegram
   NEXT_PUBLIC_BASE_PATH=/projectowl
   ITRENIA_HUB_ORIGIN=https://itreniahub.pages.dev
   ```

   If retaining direct Telegram login too, also register
   `https://itrenia.com/projectowl/api/auth/telegram/callback` in BotFather
   and retain the standalone environment variables.

   Keep Owl's existing `DATABASE_URL` / migration credentials and receipt
   extraction settings. Supabase Google login settings may remain configured;
   explicit Telegram mode takes precedence. Do not use production Hub sessions
   with a preview database containing private production user mappings.
6. Verify on the public HTTPS domain: root opens Hub; login returns to the
   requested page; opening Owl requires no second login; a group invite returns
   to its Owl join page; Owl API and assets use `/projectowl`; signing out from
   either app denies protected API requests in the other. Confirm cookies renew
   on `/projectowl/api/auth/me` after Hub's 24-hour recheck. Verify anonymous
   `/projectowl/api/users` is 401 and mock-session creation is 404. A valid Hub
   member without a link must also be denied, including when opening a group
   invite, and must not cause a new Owl user row to appear.

A cookie set on `itreniahub.pages.dev` cannot transfer to `itrenia.com`. Those
users sign in once on the new public domain, then both apps share that session.
Old root Owl deep links conflict with Hub paths; regenerate/share Owl links
under `/projectowl` rather than redirecting root paths such as `/` globally.

For rollback, restore Owl's previous build configuration (empty base path,
previous auth mode, no Hub origin) and rebuild. Keep the additive identity
column. Restore Hub's previous SITE_ORIGIN if reverting its login destination.

## Local verification

- Owl: `npm run test:hub-auth`, `npm run test:security`, `npm run test:settlement`.
- Hub (Node 24): `npm run typecheck` and `npm test`.
- Production shape: build with the three env vars above, then smoke-test routing.
- Normal local Owl development can keep its existing mock mode and empty base
  path. A real shared-cookie login requires the public HTTPS setup (or a separate
  HTTPS staging setup with its own bot/Hub configuration).
