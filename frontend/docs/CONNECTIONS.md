# Turning on Connections

Connections are **off** until every setting below exists. Until then the page says "Not set up yet" and no request leaves Drift.

| Service | Reads | Can it change anything? | Before the public can use it |
|---|---|---|---|
| Notion | Titles and links of pages the person picks | Choose only "Read content" when registering | Nothing more for a public connection |
| Google Calendar | Events on calendars the person owns, next 30 days | No. The permission is read-only | Google allows 100 test users until its app review is done. Test access ends after 7 days. The review asks for a home page on a domain you have verified as yours and a privacy policy page. `driftai.pages.dev` belongs to Cloudflare's shared address, so expect to need your own domain first |

Not built: Instagram, Facebook, TikTok, YouTube, X, email, banks, payments.

## What the owner sets up

1. **Database.** In Cloudflare, create a separate D1 database and bind it to the `driftai` Pages project as `DRIFT_CONNECT_DB`. The table is made on first use.
2. **Notion.** Register a public connection at notion.so. Use the redirect address `https://driftai.pages.dev/api/connect/callback`.
3. **Google.** In Google Cloud, turn on the Calendar API and make a *Web application* OAuth client with the same redirect address. Add the permission `calendar.events.owned.readonly`.
4. **Settings.** In Cloudflare, under Settings, Variables and Secrets. Save the ones marked secret as *encrypted*. Never put them in a file, a chat or a `VITE_` setting.

| Name | Secret | Value |
|---|---|---|
| `DRIFT_CONNECT_ENABLED` | no | `true` |
| `DRIFT_CONNECT_ORIGIN` | no | `https://driftai.pages.dev` |
| `DRIFT_CONNECT_KEY` | **yes** | 32 random bytes in base64 (`openssl rand -base64 32`) |
| `DRIFT_NOTION_CLIENT_ID` | no | from Notion |
| `DRIFT_NOTION_CLIENT_SECRET` | **yes** | from Notion |
| `DRIFT_GOOGLE_CALENDAR_CLIENT_ID` | no | from Google |
| `DRIFT_GOOGLE_CALENDAR_CLIENT_SECRET` | **yes** | from Google |

Settings take effect on the next deployment. To switch everything off, set `DRIFT_CONNECT_ENABLED` to `false` and deploy again. Losing or changing `DRIFT_CONNECT_KEY` makes saved connections unreadable, so people have to connect again.

## Safeguards

- Sign-in happens on the service's own page. Drift never sees that password.
- Each attempt uses a single-use code that lasts 10 minutes and is tied to the signed-in person and browser.
- Access keys are encrypted before they are stored, are tied to one person and one service, and are never sent to the browser.
- Disconnect asks the service to end access, then deletes Drift's copy. If the service does not confirm, the page says so.

## First live test

Connect, show the list, disconnect, then look in the service's own settings to confirm that Drift is gone. None of this has been tried against the real services yet. All tests so far use written replies.
