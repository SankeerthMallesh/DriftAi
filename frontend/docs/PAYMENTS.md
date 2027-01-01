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

1. In Stripe, make a **sandbox** (a pretend copy of the account) and create a secret key there with only the permissions listed under *Keys* below (`rk_test_…`). A `sk_test_…` key also works, but it can do everything.
2. In GitHub: Settings, Secrets and variables, Actions, New repository secret. Name it `STRIPE_TEST_KEY`. Never put the key in a file or a chat. The two Cloudflare secrets listed at the top of `.github/workflows/deploy-drift.yml` are needed too.
3. Actions, Deploy Drift, choose the branch, type `PREVIEW`.

That makes the products, prices, customer page and notice address in Stripe, saves the settings on the preview copy only, and checks that test payments are on. Pay with card `4242 4242 4242 4242`, any future date and any code.

If the last step says payments aren't on, open the Pages project in Cloudflare and add the `DRIFT_USAGE_DB` database under the **preview** settings. Google sign-in also has to allow the preview address (`https://new-ai.driftai.pages.dev`) in Google Cloud.

## Keys

Stripe recommends keys that can do only what they're needed for.

| Key | Used by | Permissions |
|---|---|---|
| Setup | `scripts/stripe-setup.mjs` | Products, Prices, Customer portal and Webhook endpoints: write. Tax settings and registrations: read |
| Running | the website | Customers, Checkout Sessions and Customer portal: write. Subscriptions and Prices: read |

PREVIEW uses one test key for both. For real money make two, and keep the setup one out of Cloudflare.

## Invoices

Stripe makes an invoice for every payment by itself. Customers download them from “Plan and invoices”, where they can also add a company name and tax number. To email them too, switch it on in Stripe: Settings, Customer emails, Successful payments. Hand-made invoices, for example for a one-off job, are written in Stripe's own Invoicing page and need no code.

## Sales tax

Off unless `DRIFT_TAX` is `on`. Stripe Tax costs extra on real payments. Before turning it on, in Stripe under Tax:

1. Settings: add the business address and a product category, and choose whether the prices on the page already include tax. If they don't, say so on the Pricing page. An accountant should confirm the category.
2. Registrations: add each place where the business is registered to collect tax. **With none, Stripe collects nothing and shows no error.** The setup script says so if it happens.

For PREVIEW, add a repository *variable* (not a secret) named `STRIPE_TAX` with the value `on`. The setup stops if step 1 isn't done.

## Before real money

The code can't sell a plan for real until its `onSale` is `true`, and the tests fail if that plan still promises something marked `soon` or has a price that isn't agreed. Also needed:

- Plan limits. Today a plan is only recorded. Nothing in the AI reads it, so paying changes nothing yet. Drift Intelligence has a no-billing rule in `CLAUDE.md`; both partners need to agree before that changes.
- Every "There is nothing to buy" line changed (a test lists the files), and the homepage's "No account and no payment".
- Privacy and Terms updated: Stripe handles the payment, and Drift keeps a customer number, plan, status and end date. Terms need prices, renewal, cancelling and refunds.
- Who may buy. Buyers under 18 need a parent. Sales tax, as above.
- Refunds and disputes. Today a refund or a bank dispute doesn't end a plan: someone has to cancel it in Stripe. Decide the rule before selling.
- By hand: the live key, live notice secret and `DRIFT_BILLING=live` (plus `DRIFT_TAX=on` if used) in Cloudflare's **production** settings, live products in Stripe, and `VITE_DRIFT_PLANS=true` in the live build. The setup script refuses live keys on purpose.

## How it stays right

- Card details are typed on Stripe's page. Drift never sees them, and sends Stripe no name or email.
- Stripe is the only record of who paid. Each signed notice makes Drift ask Stripe what is true now, so late or repeated notices do no harm.
- Someone who already has a plan is sent to Stripe's customer page to change it, so nobody pays for two.
- Test and live records are kept apart.
- Tested against a pretend Stripe (`tests/intelligence/billing.test.ts`). On 1 January 2027 the real Stripe, in a sandbox, accepted the same products, prices, customer page and checkout settings. No payment or notice has been tried with it yet; the first PREVIEW run does that.
