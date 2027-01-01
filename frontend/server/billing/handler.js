/**
 * Paid plans, through Stripe.
 *
 *   GET  /api/billing            what is open, and this person's plan   200 { mode, plans, mine }
 *   POST /api/billing/checkout   { plan }                               200 { url } on checkout.stripe.com, or the customer page when they already have a plan
 *   POST /api/billing/portal     change plan, card, or cancel           200 { url } on billing.stripe.com
 *   POST /api/billing/refresh    ask Stripe again, after paying         200 { mine }
 *   POST /api/billing/webhook    Stripe tells Drift something changed   200
 *
 * Stripe is the only record of who paid. Every notice makes Drift ask Stripe what is true now, so notices that
 * arrive twice, late or in the wrong order can't leave someone on the wrong plan.
 *
 * Drift keeps a hash of the person (as saving does), Stripe's customer number, the plan, its status and its end
 * date. It sends Stripe that hash and the plan: no name, email or Google number.
 *
 * This only records a plan. Nothing in the AI reads it, so no plan changes what the AI does or spends.
 */
import { lookupKey, planOf, PLANS } from '../../src/billing/plans.ts'
import { readLimited, sessionVerifier } from '../auth/session.js'
import { ownerKey } from '../saved/handler.js'
import { billingMode, NOTICES, readEvent, stripe, taxOn } from './stripe.js'

const SCHEMA = [
  // Test and live are kept apart, as both sites may share one database.
  `CREATE TABLE IF NOT EXISTS drift_billing (mode TEXT NOT NULL, who TEXT NOT NULL, customer TEXT NOT NULL, plan TEXT, status TEXT, ends INTEGER, cancels INTEGER NOT NULL DEFAULT 0,
    asked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (mode, who)) WITHOUT ROWID`,
  'CREATE UNIQUE INDEX IF NOT EXISTS drift_billing_customer ON drift_billing (mode, customer)',
]
/** A failed renewal keeps the plan while Stripe tries the card again; Stripe then ends or parks it. */
const HAS_PLAN = ['active', 'trialing', 'past_due']
const STILL_OPEN = [...HAS_PLAN, 'unpaid', 'paused']
/** Names Drift's checkouts in Stripe's reports. */
const CHECKOUT_NAME = 'drift_plans_kqzvhbtm'
const MAX_BODY = 1024, MAX_NOTICE = 512 * 1024

const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
const fail = (status, error) => reply(status, { ok: false, error })
const mineOf = row => (row?.plan ? { plan: row.plan, status: row.status, ends: row.ends, cancels: !!row.cancels } : null)

const ready = new WeakSet()
async function setup(db) {
  if (ready.has(db)) return
  await db.batch(SCHEMA.map(q => db.prepare(q)))
  ready.add(db)
}

export async function handleBilling(request, env, deps = {}) {
  const now = deps.now ?? (() => Date.now()), url = new URL(request.url), method = request.method
  const [, , , action, extra] = url.pathname.replace(/\/$/, '').split('/')
  if (extra || (action && !['checkout', 'portal', 'refresh', 'webhook'].includes(action))) return fail(404, 'not_found')
  if (method !== (action ? 'POST' : 'GET')) return fail(405, 'method_not_allowed')
  const mode = billingMode(env), db = env?.DRIFT_USAGE_DB
  const sold = mode === 'test' ? PLANS : mode === 'live' ? PLANS.filter(p => p.onSale) : []
  if (!mode || typeof db?.batch !== 'function') return action ? fail(503, 'payments_off') : reply(200, { mode: null, plans: [], mine: null })
  const call = stripe(env.STRIPE_SECRET_KEY, deps.fetch)

  try {
    if (action === 'webhook') {
      const raw = await readLimited(request, MAX_NOTICE).catch(() => null)
      const event = raw === null ? null : await readEvent(raw, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET, now())
      if (!event) return fail(400, 'not_from_stripe')
      const customer = event.data?.object?.customer
      if (event.livemode === (mode === 'live') && NOTICES.includes(event.type) && typeof customer === 'string') {
        await setup(db)
        const row = await db.prepare('SELECT who FROM drift_billing WHERE mode = ?1 AND customer = ?2').bind(mode, customer).first()
        // A customer Drift didn't make belongs to something else in the same Stripe account.
        if (row) await askStripe(row.who, customer)
      }
      return reply(200, { ok: true })
    }

    if (action && request.headers.get('origin') !== url.origin) return fail(403, 'wrong_origin')
    let person
    try { person = await sessionVerifier(env, deps.googleFetch ?? deps.fetch, { now, cache: deps.cache, waitUntil: deps.waitUntil })(request) } catch { return fail(503, 'sign_in_unavailable') }
    if (!person) return action ? fail(401, 'sign_in') : reply(200, { mode, plans: sold.map(p => p.id), mine: null })
    if (request.headers.get('x-drift-account') !== person.userId) return fail(409, 'other_account')
    const who = await ownerKey(person.userId)
    await setup(db)
    const row = await db.prepare('SELECT customer, plan, status, ends, cancels, asked FROM drift_billing WHERE mode = ?1 AND who = ?2').bind(mode, who).first()

    if (!action) {
      // Past its end date and no notice came: ask, and if Stripe can't be reached show what is known.
      const late = row?.plan && row.ends * 1000 < now()
      return reply(200, { mode, plans: sold.map(p => p.id), mine: late ? await askStripe(who, row.customer).catch(() => mineOf(row)) : mineOf(row) })
    }
    if (action === 'refresh') return reply(200, { mine: !row ? null : now() - row.asked < 2000 ? mineOf(row) : await askStripe(who, row.customer) })
    if (action === 'portal') return row ? reply(200, { url: await portal(row.customer) }) : fail(409, 'no_plan')

    const raw = await readLimited(request, MAX_BODY).catch(() => null)
    let plan
    try { plan = planOf(JSON.parse(raw).plan) } catch { /* handled below */ }
    if (!plan) return fail(400, 'not_valid')
    if (!sold.includes(plan)) return fail(409, 'not_on_sale')
    const customer = row?.customer ?? await newCustomer(who)
    // One person, one plan. Someone who already has one changes it on Stripe's page, so nobody pays twice.
    if ((await subscriptions(customer)).some(s => STILL_OPEN.includes(s.status))) return reply(200, { url: await portal(customer), change: true })
    const price = (await call('GET', 'prices', { lookup_keys: [lookupKey(plan.id)], active: true, limit: 1 })).data?.[0]
    // Never charge anything but the price on the page.
    if (!price || price.unit_amount !== plan.cents || price.currency !== 'usd' || price.recurring?.interval !== 'month' || price.recurring.interval_count !== 1 || price.metadata?.drift_plan !== plan.id) return fail(503, 'price_mismatch')
    // An unfinished checkout from another tab could still be paid. Close it first.
    for (const s of (await call('GET', 'checkout/sessions', { customer, status: 'open', limit: 10 })).data ?? []) await call('POST', `checkout/sessions/${s.id}/expire`)
    const session = await call('POST', 'checkout/sessions', {
      mode: 'subscription', integration_identifier: CHECKOUT_NAME, customer, client_reference_id: who, line_items: [{ price: price.id, quantity: 1 }],
      subscription_data: { metadata: { drift_who: who } }, success_url: url.origin + '/#plans=paid', cancel_url: url.origin + '/#plans=stopped',
      // Tax depends on where the buyer is, so Stripe asks and keeps the address. Businesses can add their name and tax number.
      ...(taxOn(env) && { automatic_tax: { enabled: true }, billing_address_collection: 'required', customer_update: { address: 'auto', name: 'auto' }, tax_id_collection: { enabled: true } }),
    })
    return reply(200, { url: session.url })
  } catch {
    ready.delete(db)
    // For Stripe this means "send it again later".
    return fail(503, 'payments_unavailable')
  }

  async function newCustomer(who) {
    // The same person asked for twice at once is one customer: Stripe repeats its first answer for the same key.
    const made = await call('POST', 'customers', { metadata: { drift_who: who } }, `drift-customer-${mode}-${who}`)
    await db.prepare('INSERT INTO drift_billing (mode, who, customer) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING').bind(mode, who, made.id).run()
    return (await db.prepare('SELECT customer FROM drift_billing WHERE mode = ?1 AND who = ?2').bind(mode, who).first()).customer
  }
  async function subscriptions(customer) { return (await call('GET', 'subscriptions', { customer, status: 'all', limit: 100 })).data ?? [] }
  async function portal(customer) {
    const set = (await call('GET', 'billing_portal/configurations', { active: true, limit: 100 })).data?.find(c => c.metadata?.drift === 'plans')
    return (await call('POST', 'billing_portal/sessions', { customer, configuration: set?.id, return_url: url.origin + '/#plans=changed' })).url
  }
  /** What Stripe says now, written down unless something asked later has already been written. */
  async function askStripe(who, customer) {
    const asked = now()
    const rank = s => PLANS.findIndex(p => p.id === s.items?.data?.[0]?.price?.metadata?.drift_plan)
    const best = (await subscriptions(customer)).filter(s => HAS_PLAN.includes(s.status) && rank(s) >= 0).sort((a, b) => rank(b) - rank(a))[0]
    const item = best?.items.data[0]
    const next = best ? [PLANS[rank(best)].id, best.status, best.cancel_at ?? item.current_period_end, best.cancel_at_period_end || best.cancel_at ? 1 : 0] : [null, null, null, 0]
    await db.prepare('UPDATE drift_billing SET plan = ?4, status = ?5, ends = ?6, cancels = ?7, asked = ?3 WHERE mode = ?1 AND who = ?2 AND asked <= ?3').bind(mode, who, asked, ...next).run()
    return mineOf(await db.prepare('SELECT plan, status, ends, cancels FROM drift_billing WHERE mode = ?1 AND who = ?2').bind(mode, who).first())
  }
}
