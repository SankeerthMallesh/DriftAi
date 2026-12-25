# Free cloud AI for slow devices: setup

This covers the older `/api/intelligence/free-chat` route. The advisors, model choice and trial
credits are in [WORKERS_AI_CREDITS.md](WORKERS_AI_CREDITS.md).

The website builder can send a turn to Cloudflare's free Workers AI instead of running the model in
the visitor's browser. It's for computers that can't run the local model, or run it too slowly.
The code ships switched off. Nothing changes on the live site until every step below is done.

## How it stays free

- Workers AI gives every account **10,000 neurons per day free** (resets 00:00 UTC). On the
  **Workers Free** plan, going past that just fails (error 3036); nothing is charged.
- Drift also keeps its own ledger in a free **D1 database**. Before each call it reserves a
  pessimistic estimate (the full output allowance, with every input byte counted as a token). It
  refuses once today's reservations would pass **9,000 neurons** in total, or **1,500 per user**.
  These caps can be lowered, but never set above 9,500. So even if the account ever has billing
  turned on, this route alone stays inside the free allocation.
  Anything else on the account that uses Workers AI shares the same 10,000.
- Only signed-in users can use it. The sign-in cookie is checked on Cloudflare against Google's
  public keys (`frontend/server/auth/`); set `GOOGLE_CLIENT_ID` on the Pages project for that.

Rough capacity per day, for all users together (a new site uses the most; edits use about half):

| `DRIFT_APPROVED_FREE_MODEL` | Model | Neurons per new site (estimate) | New sites/day | Notes |
|---|---|---|---|---|
| `llama-3.3-70b` | Llama 3.3 70B | ~400 | ~22 | Best quality; JSON Mode keeps replies in the site format |
| `gemma-4-26b` | Gemma 4 26B | ~75 | ~120 | No JSON Mode listed yet, so expect more format retries |

Rates come from Cloudflare's pricing page (dated 2026-12-14). Check them again when the review
date below runs out.

## Steps (in the Cloudflare dashboard and your own terminal)

1. **Check the plan.** Workers & Pages → Plans. Confirm the account is on **Workers Free**.
2. **Create the usage database** (free):
   ```bash
   wrangler d1 create drift-ai-usage
   ```
   The table is created automatically on first use.
3. **Add two bindings** to the Pages project `driftai`: Workers & Pages → driftai → Settings →
   Bindings (Production):
   - **Workers AI**, variable name `AI`
   - **D1 database**, variable name `DRIFT_USAGE_DB`, database `drift-ai-usage`
4. **Add these variables** under Settings → Variables and Secrets (Production):

   | Name | Value |
   |---|---|
   | `DRIFT_FREE_CLOUD_ENABLED` | `true` (the off switch: delete it or set `false` to turn the route off) |
   | `DRIFT_CLOUD_FREE_PLAN_VERIFIED` | `true`, only after step 1 |
   | `DRIFT_CLOUD_POLICY_EXPIRES_AT` | a review date, e.g. `2027-03-20T00:00:00Z`; the route turns itself off after it |
   | `DRIFT_APPROVED_FREE_MODEL` | `llama-3.3-70b` (or another alias from the table) |
   | `GOOGLE_CLIENT_ID` | the site's public Google client ID, the same value the pages are built with; without it nobody can be checked as signed in and the route stays off |
   | `DRIFT_CLOUD_DAILY_NEURONS` | optional, default `9000`, at most `9500` |
   | `DRIFT_CLOUD_USER_DAILY_NEURONS` | optional, default `1500` |

   Don't set `DRIFT_MAX_AI_SPEND` to anything but `0`; any other value turns the route off.
5. **Redeploy.** Bindings and variables apply from the next deploy. `bash ~/drift-all.sh` deploys
   what is on GitHub `main`, so make sure the code you mean to publish has been merged there first.
6. **Check:**
   ```bash
   curl -s https://driftai.pages.dev/api/intelligence/capabilities
   ```
   `"ready":true` means it's on. Otherwise `reasons` says which step is missing.

Once ready, the website builder shows **This device / Drift cloud (free)**. Devices that can't run
the local model start on the cloud; everyone else can switch.

## Turning it off

Set `DRIFT_FREE_CLOUD_ENABLED` to `false` and redeploy. The switch disappears from the builder.
