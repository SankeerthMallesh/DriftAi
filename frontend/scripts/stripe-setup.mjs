#!/usr/bin/env node
/**
 * Puts Drift's plans into a Stripe account: five products, five monthly prices, the page where customers change
 * or cancel, and the address Stripe sends its notices to. Safe to run again: it only adds or changes what differs.
 *
 *   STRIPE_SECRET_KEY=... node scripts/stripe-setup.mjs https://the-site.example secret-file
 *
 * The notice secret is written to that file, readable by this user only, and never printed.
 */
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { stripe, STRIPE_VERSION } from '../server/billing/stripe.js'
import { lookupKey, PLANS } from '../src/billing/plans.ts'

export async function setUp(call, site, say = console.log) {
  const products = []
  for (const p of PLANS) {
    const id = 'drift_' + p.id, name = 'Drift ' + p.name
    try { await call('GET', 'products/' + id) } catch (e) {
      if (e.status !== 404) throw e
      await call('POST', 'products', { id, name, description: p.line })
    }
    let price = (await call('GET', 'prices', { lookup_keys: [lookupKey(p.id)], active: true, limit: 1 })).data[0]
    // Stripe prices can't be edited. A new one takes over the name; people already paying keep their old price.
    if (!price || price.unit_amount !== p.cents || price.metadata?.drift_plan !== p.id) {
      price = await call('POST', 'prices', { product: id, currency: 'usd', unit_amount: p.cents, recurring: { interval: 'month' }, lookup_key: lookupKey(p.id), transfer_lookup_key: true, metadata: { drift_plan: p.id } })
      say(`${name}: $${p.cents / 100} a month, added.`)
    } else say(`${name}: $${p.cents / 100} a month, already there.`)
    products.push({ product: id, prices: [price.id] })
  }

  const page = {
    business_profile: { privacy_policy_url: site + '/privacy', terms_of_service_url: site + '/terms' },
    features: {
      customer_update: { enabled: true, allowed_updates: ['email', 'address'] }, invoice_history: { enabled: true }, payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      // Moving up is paid at once. Moving down waits for the end of the month already paid for.
      subscription_update: { enabled: true, default_allowed_updates: ['price'], products, proration_behavior: 'always_invoice', schedule_at_period_end: { conditions: [{ type: 'decreasing_item_amount' }] } },
    },
    metadata: { drift: 'plans' },
  }
  const old = (await call('GET', 'billing_portal/configurations', { active: true, limit: 100 })).data.find(c => c.metadata?.drift === 'plans')
  await call('POST', 'billing_portal/configurations' + (old ? '/' + old.id : ''), page)
  say('Customer page: ready.')

  // Stripe shows a notice secret once, when the address is added. So add a new one, then remove only Drift's own old ones.
  const url = site + '/api/billing/webhook', before = (await call('GET', 'webhook_endpoints', { limit: 100 })).data.filter(w => w.url === url && w.metadata?.drift === 'plans')
  const made = await call('POST', 'webhook_endpoints', { url, api_version: STRIPE_VERSION, metadata: { drift: 'plans' }, enabled_events: ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'] })
  for (const w of before) await call('DELETE', 'webhook_endpoints/' + w.id)
  say('Notices: ready.')
  return made.secret
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [site, file] = process.argv.slice(2), key = process.env.STRIPE_SECRET_KEY ?? ''
  if (!/^https:\/\/[^/]+$/.test(site ?? '') || !file) throw new Error('Usage: stripe-setup.mjs https://site secret-file')
  if (!/^[sr]k_test_\w+$/.test(key)) throw new Error('This needs a Stripe TEST key (sk_test_…). Live payments are set up by hand: docs/PAYMENTS.md')
  writeFileSync(file, await setUp(stripe(key), site), { mode: 0o600 })
}
