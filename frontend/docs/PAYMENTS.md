# Paid plans through Stripe

Payments are **off** on the live site. The Pricing page isn't in the live build, and the server answers "payments off" until its three settings exist.

The names, prices and promises are in one file: `src/billing/plans.ts`. The page, the server and the Stripe setup all read it. The server won't open a checkout if Stripe's price is different.

| Plan | A month | Agreed? |
|---|---|---|
| Go | $1 | yes |
| Plus | $5 | yes |
| Pro | $15 | suggested |
| Premium | $39 | suggested |
| Ultra | $99 | suggested |

## Try it with pretend money

1. In Stripe, turn on test mode and copy the **test** secret key (`sk_test_…`).
2. In GitHub: Settings, Secrets and variables, Actions, New repository secret. Name it `STRIPE_TEST_KEY`. Never put the key in a file or a chat. The two Cloudflare secrets listed at the top of `.github/workflows/deploy-drift.yml` are needed too.
3. Actions, Deploy Drift, choose the branch, type `PREVIEW`.

That makes the products, prices, customer page and notice address in Stripe, saves the settings on the preview copy only, and checks that test payments are on. Pay with card `4242 4242 4242 4242`, any future date and any code.

If the last step says payments aren't on, open the Pages project in Cloudflare and add the `DRIFT_USAGE_DB` database under the **preview** settings. Google sign-in also has to allow the preview address (`https://new-ai.driftai.pages.dev`) in Google Cloud.

## Before real money

The code can't sell a plan for real until its `onSale` is `true`, and the tests fail if that plan still promises something marked `soon` or has a price that isn't agreed. Also needed:

- Plan limits. Today a plan is only recorded. Nothing in the AI reads it, so paying changes nothing yet. Drift Intelligence has a no-billing rule in `CLAUDE.md`; both partners need to agree before that changes.
- Every "There is nothing to buy" line changed (a test lists the files), and the homepage's "No account and no payment".
- Privacy and Terms updated: Stripe handles the payment, and Drift keeps a customer number, plan, status and end date. Terms need prices, renewal, cancelling and refunds.
- Who may buy. Buyers under 18 need a parent. Tax settings in Stripe.
- By hand: the live key, live notice secret and `DRIFT_BILLING=live` in Cloudflare's **production** settings, live products in Stripe, and `VITE_DRIFT_PLANS=true` in the live build. The setup script refuses live keys on purpose.

## How it stays right

- Card details are typed on Stripe's page. Drift never sees them, and sends Stripe no name or email.
- Stripe is the only record of who paid. Each signed notice makes Drift ask Stripe what is true now, so late or repeated notices do no harm.
- Someone who already has a plan is sent to Stripe's customer page to change it, so nobody pays for two.
- Test and live records are kept apart.
- Tested against a pretend Stripe only (`tests/intelligence/billing.test.ts`). The first PREVIEW run is the first contact with the real one.
