# Switch Owl between public and private

This controls Owl when `NEXT_PUBLIC_AUTH_MODE=telegram`. Hub itself remains
members-only. No database changes or credential rotation are needed.

## Change the setting

1. Open Vercel, select Project Owl, then Settings → Environment Variables.
2. Add or edit the server-side variable `OWL_ACCESS_MODE` for Production:
   - `public`: any verified Telegram identity can sign in directly and get an
     account. A valid Hub session also works.
   - `private`: only users with a verified Hub session can enter. Hub checks
     membership of its configured Telegram group. Existing Owl users and valid
     standalone Owl cookies do not bypass this requirement.
3. Save and redeploy the production deployment. Already running deployments
   retain their prior settings; this is not an instant dashboard switch.
4. Test `https://itrenia.com/projectowl` in a private browser window. In private
   mode the button goes through Hub login and returns to Owl. In public mode it
   goes to Telegram directly when the standalone credentials are configured.

Keep these production settings:

```dotenv
NEXT_PUBLIC_AUTH_MODE=telegram
NEXT_PUBLIC_BASE_PATH=/projectowl
APP_ORIGIN=https://itrenia.com
ITRENIA_HUB_ORIGIN=https://itreniahub.pages.dev
OWL_ACCESS_MODE=private
```

Retain `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET` and
`TELEGRAM_SESSION_SECRET` privately in Vercel. Private mode ignores standalone
sessions even while those credentials exist. Switching back to `public` enables
them again without re-entering secrets. Never prefix `OWL_ACCESS_MODE` with
`NEXT_PUBLIC_`. Unset means `public` for compatibility; invalid values deny
access instead of silently allowing public login.

Hub-only installations without standalone credentials still require Hub login
even in public mode. To admit non-group members, configure Owl's standalone
Telegram credentials and its prefixed callback in BotFather.

## Existing accounts and sessions

Changing modes does not delete accounts, links, groups or expenses. A verified
Hub identity resolves the same Telegram-ID-linked Owl account, or creates one
if none exists. A public account outside the group cannot access Owl in private
mode using its old standalone cookie. An in-flight standalone login callback
is also rejected after the switch, before code exchange or account creation.

Hub checks group membership on login and rechecks an active session after 24
hours. This setting inherits that delay; it does not immediately detect a member
leaving the group. An old standalone session may work again when the app is
returned to public mode if it has not expired.

Private mode requires the working shared-domain Hub setup. If Hub is unavailable,
verification fails closed. Keep the direct Pages `/api/session` endpoint reachable
from Owl and do not place it behind Cloudflare Access.

## Verify a mode change

- Public: a Telegram user outside the Hub group can sign in and receive an empty
  account. Existing linked users keep their history.
- Private: that standalone session no longer grants access, and login goes through
  Hub. A verified Hub member can enter; an outsider cannot.
- Both: group and expense authorization remains enforced, and switching back does
  not duplicate or erase users.

Automated coverage: `npm run test:access-mode` plus the Hub and Telegram suites.
