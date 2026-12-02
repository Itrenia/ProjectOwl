# Hub on Cloudflare, Owl on Vercel

To switch between public registration and Hub-group-only access, use
[`OWL_ACCESS_MODE`](../../docs/owl-access-mode.md). The setup below defaults to public mode.


Public addresses: `https://itrenia.com` (Hub) and
`https://itrenia.com/projectowl` (Owl). The confirmed production Owl origin is
`https://project-owl-staging.vercel.app`, despite its name. This Worker forwards
only Owl requests; Hub stays directly on Cloudflare Pages. The deployments and
databases remain separate.

The Worker preserves the path, query string, request body, browser Origin and
cookies. Redirects are returned to the browser, never followed with its cookies;
redirects to the Vercel origin are rewritten to the public domain. Set-Cookie
headers pass through unchanged (both apps use host-only cookies at Path=/).
Responses are not cached by the proxy. No bot tokens or signing secrets belong
in this Worker.

## Prepare before changing production

1. Merge the Owl code changes through `master` into `production`. Keep its
   existing environment settings until the cutover below.
2. Confirm Hub login works on `https://itreniahub.pages.dev`, and its deployed
   `/api/session` returns 401 when signed out and your numeric `uid` when signed
   in. Hub PR #1 adds this endpoint. Confirm that ID is linked to your existing
   Owl user. Other existing users need links to retain history; new users register automatically.
3. Save the current Vercel production environment values and Cloudflare apex
   DNS records privately so they can be restored.
4. In BotFather, select the Hub login bot. Add the redirect URI
   `https://itrenia.com/auth/callback` and trusted origin `https://itrenia.com`.
   Keep the Pages callback while testing.
5. Cloudflare → Workers & Pages → Create application → Start with Hello World.
   Name the Worker `itrenia-projectowl-proxy`, create it, then open Edit code.
   Replace its code with the entire `worker.mjs` file in this directory and
   Deploy. Do not attach a route yet. Its workers.dev URL returning 404 is
   intentional: this module accepts only the intended public host and path.

CLI alternative: from this directory run `npx wrangler deploy`. The supplied
configuration has no enabled routes and disables workers.dev/preview URLs.
It does not switch live traffic. No build step or dependencies are required.

## Cut over in one session

Changing the Owl base path and the domain are separate deployments. Schedule a
short maintenance window; this sequence does not promise zero downtime.

1. In Vercel → Owl project → Settings → Environment Variables → Production, set:

   ```env
   NEXT_PUBLIC_AUTH_MODE=telegram
   NEXT_PUBLIC_BASE_PATH=/projectowl
   APP_ORIGIN=https://itrenia.com
   ITRENIA_HUB_ORIGIN=https://itreniahub.pages.dev
   ```

   Keep `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET` and
   `TELEGRAM_SESSION_SECRET` configured for public standalone sign-in. Register
   `https://itrenia.com/projectowl/api/auth/telegram/callback` in BotFather.
   Removing these credentials selects Hub-only login, which excludes people
   outside the Hub group. A valid standalone Owl session takes precedence over
   a Hub session. Keep Owl's database and receipt provider settings unchanged.
   Hub retains its own OIDC credentials and `SESSION_SECRET` in Cloudflare.
2. Deploy the latest Owl `production` commit with those values. A new build is
   required for the base path. Confirm
   `https://project-owl-staging.vercel.app/projectowl` serves the Owl shell and
   its `/projectowl/_next/...` assets load. Perform account tests on the public `/projectowl` URL, not the Vercel hostname.
   Standalone sign-in goes to Telegram; an existing Hub session also works.
3. In the Cloudflare Worker → Settings → Domains & Routes → Add route, use
   zone `itrenia.com` and route `itrenia.com/projectowl*`. Select fail closed
   if prompted. The wildcard handles query strings on `/projectowl` too; the
   code rejects lookalike paths such as `/projectowl-other`.
4. In Hub → Settings → Variables and Secrets → Production, change
   `SITE_ORIGIN` to `https://itrenia.com`, save and redeploy.
5. In Hub → Custom domains → Set up a domain, enter `itrenia.com`. Follow the
   DNS change flow to replace the apex records pointing to Vercel with the
   Pages target. Keep unrelated mail/TXT records. The apex must be proxied
   (orange cloud) for the Worker route to run. Wait for the custom domain and
   certificate to become active. Do not create only a DNS CNAME without adding
   the Pages custom domain.
6. Keep `/api/session` accessible on the direct Pages hostname for Owl's
   server-to-server verification. Do not redirect every pages.dev request to
   itrenia.com or put that endpoint behind Cloudflare Access.

Owl's existing root-to-Hub Vercel rewrite remains as a fallback on the Vercel
origin. Public root traffic after cutover is served directly by Pages.

## Verify before finishing

1. In a private browser window, open `https://itrenia.com` and sign into Hub.
   A former pages.dev login does not carry over to the new hostname.
2. Click ItreSplit. The address must stay under `https://itrenia.com/projectowl`
   and the existing linked Owl account must appear without another login.
3. Open an existing group and expense, refresh a deep link, and confirm assets
   and API requests stay under `/projectowl`. Check a receipt upload and a
   deliberate test edit if appropriate for the account.
4. Sign out of Owl, then confirm Hub asks for login too. Check the reverse
   direction as well. Use separate browser sessions to test a second linked
   member and a new Telegram user outside the Hub group. The new user receives
   an empty account and cannot see unrelated groups, expenses or user profiles.
5. Only after these pass, remove `itrenia.com` from Vercel's domain list. Keep
   `project-owl-staging.vercel.app` serving the Production deployment.

The Telegram message webhook is separate from login and routing. If it still
points at pages.dev, it can continue there. Register a new webhook separately
if moving it to `https://itrenia.com/telegram/webhook`.

## Roll back

Restore the saved Owl environment values (including the old empty base path and
standalone auth credentials) and rebuild that commit. Restore the saved apex
DNS records pointing to Vercel, ensure `itrenia.com` is assigned to the Owl
project, and remove the Worker route. Return Hub's `SITE_ORIGIN` to its Pages
URL and redeploy if Hub is being used there again. Do not delete either database.

## Local verification

Run `npm run test:cloudflare-routing` from the Owl repository root. It covers
host/path limits, uploads, forwarded headers, cookie renewal/logout, redirects,
uncached errors and the public Hub login URL behind Vercel. Run
`npm run test:hub-auth` for identity verification, registration and account linking.
These tests do not replace the live login and cutover checks above.

References: [Worker routes](https://developers.cloudflare.com/workers/configuration/routing/routes/),
[Pages domains](https://developers.cloudflare.com/pages/configuration/custom-domains/).
