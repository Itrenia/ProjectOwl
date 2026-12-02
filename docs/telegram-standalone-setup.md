# Standalone Telegram login for Project Owl

To switch between public registration and Hub-group-only access, use
[`OWL_ACCESS_MODE`](./owl-access-mode.md). The setup below defaults to public mode.


Owl can remain the app at `https://itrenia.com` on its existing Vercel project.
It does not need a running Hub or Hub's Telegram credentials. This feature is
opt-in; adding the code does not change production routing or the selected
authentication mode.

## Deploy the code before enabling Telegram

First deploy this code with the existing production auth mode and routing
settings unchanged. `vercel.json` runs the database migrations before the build;
confirm the production logs show migrations applied, not skipped. Merely adding
the Telegram credentials does not change the active auth mode.

Link existing accounts whose expense history should be retained, then enable Telegram and
rebuild. This order keeps Google login available while the new identity column
and account mappings are prepared. A PR preview must use its own database if it
is configured to run migrations; the build applies migrations whenever database
credentials are present.

## Register Owl's Telegram login

1. Open the official `@BotFather` in Telegram. Create/select a bot you control;
   it can be a separate Owl bot if you do not have access to Hub's bot.
2. In the BotFather mini app, select that bot's Login Widget configuration.
3. Register these Allowed URLs:
   - Origin: `https://itrenia.com`
   - OIDC callback: `https://itrenia.com/api/auth/telegram/callback`
4. Keep the signing algorithm on RS256. Copy the Client ID and Client Secret
   into Vercel's server environment variables below. The bot token is not used
   by this login flow.

Official reference: https://core.telegram.org/bots/telegram-login

## Vercel configuration

Keep the existing `itrenia.com` custom domain on the Owl project. Set these
variables on the intended deployment environment:

```dotenv
NEXT_PUBLIC_AUTH_MODE=telegram
APP_ORIGIN=https://itrenia.com
TELEGRAM_CLIENT_ID=<Client ID from BotFather>
TELEGRAM_CLIENT_SECRET=<Client Secret from BotFather>
TELEGRAM_SESSION_SECRET=<a separately generated random secret>
NEXT_PUBLIC_DEBUG_UI=false
NEXT_PUBLIC_MOCK_SCAN=false
```

Generate the session secret locally with `openssl rand -hex 32` and save the
output privately in Vercel. Use different session secrets for local/staging and
production. Do not put a `NEXT_PUBLIC_` prefix on any secret.

Leave `NEXT_PUBLIC_BASE_PATH` and `ITRENIA_HUB_ORIGIN` unset for standalone Owl.
Keep `DATABASE_URL`, `DIRECT_URL` and receipt-extraction settings. Supabase
remains the existing database; no Supabase Telegram provider is required. The
existing Vercel build command applies migrations before building. Ensure the
production database has `0006_telegram_identity`; the local migration does not
update production.

Changing the public auth mode or base path requires a rebuild. Deploy the new
code with these settings after linking existing users who need their history.

## Public registration and existing accounts

Anyone with a verified Telegram identity can create an Owl account. No Telegram
group membership or manual approval is required for standalone sign-in. New
accounts have no group memberships; share a group invite link to let them join.
Hub continues to require membership of its configured Telegram group.

Existing `public.users.telegram_id` links retain the original profile, user ID
and expenses. Link existing users before their first Telegram login if they need
that history; see [the account linking instructions](./itrenia-hub-integration.md#preserve-existing-expense-history).
Unlinked identities get separate accounts, never a name- or email-based match.
Telegram supplies no verified email, so new accounts receive a unique internal
`@telegram.invalid` placeholder to satisfy the existing database schema.

Removing a Telegram link is no longer a ban: a later verified request creates a
new, empty account. Supabase bans do not restrict Telegram login. There is no
Telegram account suspension feature in this release.

## Login and logout

The button opens Owl's `/api/auth/telegram/start`. Owl stores a signed ten-minute
login transaction, redirects to Telegram with state and PKCE, then validates the
returned code using the matching browser transaction. The callback verifies the
Telegram token's signature, issuer, audience and expiration, and uses Telegram's
numeric `id` (not `sub`) to resolve or create the Owl account.

Successful sign-ins receive Owl's own secure, HttpOnly, SameSite=Lax session
cookie, lasting seven days. Every protected request verifies this cookie and
rechecks the account mapping. Sign-out clears Owl's login and session cookies.
A stateless cookie cannot revoke a stolen copy on logout; rotate the session
secret to invalidate all Owl sessions. Do not log tokens or put them in redirect URLs.

## Deploy Owl at /projectowl with Cloudflare in front

For Hub on Cloudflare Pages at `https://itrenia.com` and Owl on Vercel at
`https://itrenia.com/projectowl`, retain Owl's standalone Telegram credentials
and set:

```dotenv
APP_ORIGIN=https://itrenia.com
NEXT_PUBLIC_AUTH_MODE=telegram
NEXT_PUBLIC_BASE_PATH=/projectowl
```

Register `https://itrenia.com/projectowl/api/auth/telegram/callback` in the
Owl bot's Allowed URLs. Leave `ITRENIA_HUB_ORIGIN` unset while configuring Owl
independently; it also enables an optional Vercel-to-Hub rewrite, which this
Cloudflare-fronted setup does not require.

Rebuild after setting the base path. While the public domain still points to
Vercel, Owl can be tested at `/projectowl`; the root will no longer serve Owl.
Before attaching the domain to Hub on Pages, configure a Cloudflare Worker
to forward exactly `/projectowl` and its descendants to Owl's direct Vercel
origin, preserving the prefix, request bodies and cookies. Preserve response
cookies and public-domain redirects, and do not cache authenticated responses.
The origin must not be `itrenia.com` itself, which would create a proxy loop.

The Worker is provided in `cloudflare/projectowl-proxy`; configure its live route
using that directory's README. Verify
login, cancellation/error redirects, assets, API requests and logout through
the public route before switching DNS. Configure the Hub navigation link to
`/projectowl` during its separate deployment.

## Optional Hub sessions later

Hub sessions remain supported when a trusted Hub origin is configured and the
browser actually sends its root-scoped `session` cookie to Owl. A session cookie
on `itreniahub.pages.dev` is not automatically available on `itrenia.com`.

The future shared-host layout uses `NEXT_PUBLIC_BASE_PATH=/projectowl` and
`ITRENIA_HUB_ORIGIN=https://itreniahub.pages.dev`; root traffic then proxies to
Hub. Register the standalone callback's new prefixed URL too if keeping direct
Telegram login as a fallback:
`https://itrenia.com/projectowl/api/auth/telegram/callback`.

A valid Owl session works without contacting Hub. Without an Owl session, a valid
Hub session can resolve or create an Owl account. With no usable session, direct
Telegram login is available when Owl's credentials are configured. Hub-only
installations without Owl's client credentials retain their existing Hub login
redirect. On the same host, the updated logout handlers clear both apps' cookies.
Standalone login creates an Owl session only; it does not log someone into Hub.

Standalone sign-in is open to all Telegram users. Hub login continues to apply
Hub's group-membership policy. Both verified login paths create new Owl accounts
when there is no existing Telegram ID link. Keep the standalone credentials
configured to let people outside the Hub group sign in.

## Verification

Automated checks: `npm run test:telegram-login` and `npm run test:hub-auth`.
After configuring the live/test HTTPS origin, verify:

- Existing linked user: sign in from Owl, return to the original invite/page, keep the
  existing account and expense history, refresh successfully, then sign out.
- New Telegram user outside the Hub group: a new account is created, with no
  access to existing groups or unrelated user profiles. Repeat login reuses it.
- A group invite returns to the join page after registration. Joining is explicit.
- Cancel/retry login: no account/session is created and the UI explains failure.

For local development without Telegram setup, keep mock mode and use
`npm run testmode`. Real local Telegram testing needs an HTTPS test origin
registered in BotFather and an environment-specific APP_ORIGIN. Registering only
the production callback does not make a localhost callback work.
