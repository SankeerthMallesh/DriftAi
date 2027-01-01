/** Paid plans, end to end against a real SQLite database and a pretend Stripe. No request leaves this machine and no money exists here. */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
// @ts-expect-error plain JS module without types
import { keyCache } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { handleBilling } from '../../server/billing/handler.js'
// @ts-expect-error plain JS module without types
import { billingMode, form, NOTICES, readEvent, stripe, STRIPE_VERSION } from '../../server/billing/stripe.js'
// @ts-expect-error plain JS module without types
import { ownerKey } from '../../server/saved/handler.js'
// @ts-expect-error plain JS module without types
import { setUp } from '../../scripts/stripe-setup.mjs'
import { arrivedFrom, confirmPlan, openStripe } from '../../src/billing/client.ts'
import { lookupKey, PLANS } from '../../src/billing/plans.ts'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

type Json = Record<string, any>
const SITE = 'https://driftai.example', NOW = Date.UTC(2026, 11, 30, 12), KEY = 'sk_test_abc123', HOOK = 'whsec_test123', signer = await makeKey(), MONTH = 30 * 86400

function database() {
  const db = new DatabaseSync(':memory:')
  const stmt = (sql: string, args: unknown[] = []): Json => {
    const all = () => db.prepare(sql).all(...(args as never[])) as Json[]
    return { bind: (...a: unknown[]) => stmt(sql, a), first: async () => all()[0] ?? null, run: async () => ({ results: all() }), all_: all }
  }
  return { prepare: (sql: string) => stmt(sql), batch: async (list: Json[]) => list.map(s => ({ results: s.all_() })), rows: () => db.prepare('SELECT * FROM drift_billing').all() as Json[] }
}

/** Enough of Stripe to be bought from: it reads the real form fields and keeps what it is told. */
function fakeStripe() {
  let n = 0
  const s = { calls: [] as { method: string; path: string; fields: Json; headers: Headers }[], products: {} as Json, prices: [] as Json[], customers: {} as Json, subs: [] as Json[], sessions: [] as Json[], portals: [] as Json[], hooks: [] as Json[], down: false,
    subscribe(customer: string, plan: string, change: Json = {}) {
      const price = s.prices.find(p => p.metadata.drift_plan === plan && p.active)
      const sub: Json = { id: 'sub_' + ++n, customer, status: 'active', cancel_at: null, cancel_at_period_end: false, items: { data: [{ price, current_period_end: NOW / 1000 + MONTH }] }, ...change }
      s.subs.push(sub); return sub
    },
    fetch: (async (input: unknown, init: RequestInit) => {
      const url = new URL(String(input)), headers = new Headers(init.headers), get = init.method === 'GET'
      assert.equal(url.origin, 'https://api.stripe.com'); assert.equal(headers.get('authorization'), 'Bearer ' + KEY); assert.equal(headers.get('stripe-version'), STRIPE_VERSION)
      if (s.down) return new Response('no', { status: 500 })
      const fields = nest(get ? url.searchParams : new URLSearchParams(String(init.body ?? ''))), path = url.pathname.slice(4)
      s.calls.push({ method: init.method!, path, fields, headers })
      const ok = (d: unknown) => new Response(JSON.stringify(d)), list = (data: Json[]) => ok({ object: 'list', data }), [kind, id, verb] = path.split('/')
      if (kind === 'products') return get ? s.products[id] ? ok(s.products[id]) : new Response('{"error":{"code":"resource_missing"}}', { status: 404 }) : ok(s.products[fields.id] = fields)
      if (kind === 'prices') {
        if (get) return list(s.prices.filter(p => p.lookup_key === fields.lookup_keys[0]))
        for (const p of s.prices) if (p.lookup_key === fields.lookup_key) p.lookup_key = null
        const p = { ...fields, id: 'price_' + ++n, active: true, unit_amount: +fields.unit_amount, recurring: { interval: fields.recurring.interval, interval_count: 1 } }
        s.prices.push(p); return ok(p)
      }
      if (kind === 'customers') { const k = headers.get('idempotency-key')!; return ok(s.customers[k] ??= { id: 'cus_' + ++n, ...fields }) }
      if (kind === 'subscriptions') return list(s.subs.filter(x => x.customer === fields.customer))
      if (kind === 'webhook_endpoints') {
        if (get) return list(s.hooks)
        if (init.method === 'DELETE') { s.hooks = s.hooks.filter(h => h.id !== id); return ok({ deleted: true }) }
        const h = { ...fields, id: 'we_' + ++n }; s.hooks.push(h); return ok({ ...h, secret: 'whsec_' + n })
      }
      if (kind === 'checkout') {
        if (get) return list(s.sessions.filter(x => x.customer === fields.customer && x.status === fields.status))
        const at = verb && s.sessions.find(x => x.id === verb)
        if (at) { at.status = 'expired'; return ok(at) }
        const made = { ...fields, id: 'cs_' + ++n, status: 'open', url: 'https://checkout.stripe.com/c/pay/cs_' + n }; s.sessions.push(made); return ok(made)
      }
      if (path === 'billing_portal/sessions') return ok({ url: 'https://billing.stripe.com/p/session/' + ++n, ...fields })
      if (get) return list(s.portals)
      const old = s.portals.find(p => p.id === verb)
      if (old) return ok(Object.assign(old, fields))
      const c = { ...fields, id: 'bpc_' + ++n }; s.portals.push(c); return ok(c)
    }) as unknown as typeof fetch }
  return s
}
/** a[b][0]=1 back into objects. */
function nest(q: URLSearchParams) {
  const out: Json = {}
  for (const [k, v] of q) { const path = k.replaceAll(']', '').split('['); let at = out; for (const x of path.slice(0, -1)) at = at[x] ??= {}; at[path.at(-1)!] = v }
  return out
}

async function shop(change: Json = {}) {
  const db = database(), pay = fakeStripe(), google = fakeGoogle([signer]), cache = keyCache()
  let clock = NOW
  await setUp(stripe(KEY, pay.fetch), SITE, () => {})
  pay.calls.length = 0
  const env: Json = { GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: db, DRIFT_BILLING: 'test', STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: HOOK, ...change }
  const send = async (r: Request) => { const res: Response = await handleBilling(r, env, { now: () => clock, cache, fetch: pay.fetch, googleFetch: google.fetch }); return { status: res.status, body: await res.json() as Json } }
  const ask = async (action: string, as?: string, body?: unknown, { origin = SITE, account = as }: { origin?: string; account?: string } = {}) => {
    const headers: Record<string, string> = { ...(account && { 'x-drift-account': account }) }
    if (as) headers.cookie = '__Host-drift-session=' + await signToken(signer, claimsAt(clock, { sub: as }))
    if (action) headers.origin = origin
    return send(new Request(SITE + '/api/billing' + (action && '/' + action), { method: action ? 'POST' : 'GET', headers, body: action ? JSON.stringify(body ?? {}) : undefined }))
  }
  const notice = (type: string, object: Json, { secret = HOOK, at = clock, livemode = false, raw = JSON.stringify({ type, livemode, data: { object } }), sent = raw } = {}) => {
    const t = Math.floor(at / 1000), v1 = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
    return send(new Request(SITE + '/api/billing/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${'0'.repeat(64)},v1=${v1},v0=x` }, body: sent }))
  }
  return { db, pay, env, ask, notice, customer: () => db.rows()[0].customer as string, pass: (ms: number) => { clock += ms } }
}

test('paid plans stay off until every setting is there and the key is the right kind', async () => {
  const on = { DRIFT_BILLING: 'test', STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: HOOK }
  assert.equal(billingMode(on), 'test')
  assert.equal(billingMode({ ...on, DRIFT_BILLING: 'live', STRIPE_SECRET_KEY: 'rk_live_abc' }), 'live')
  for (const off of [{}, { DRIFT_BILLING: '' }, { DRIFT_BILLING: 'live' }, { STRIPE_SECRET_KEY: 'sk_live_abc' }, { STRIPE_SECRET_KEY: undefined }, { STRIPE_WEBHOOK_SECRET: '' }]) {
    if (!Object.keys(off).length) { assert.equal(billingMode(off), null); continue }
    assert.equal(billingMode({ ...on, ...off }), null, JSON.stringify(off))
    const s = await shop(off)
    assert.deepEqual((await s.ask('', 'pat')).body, { mode: null, plans: [], mine: null })
    for (const a of ['checkout', 'portal', 'refresh', 'webhook']) assert.equal((await s.ask(a, 'pat', { plan: 'plus' })).status, 503)
    assert.equal(s.pay.calls.length, 0)
  }
  assert.equal((await (await shop({ DRIFT_USAGE_DB: undefined })).ask('checkout', 'pat', { plan: 'plus' })).status, 503)
})

test('buying a plan: the right price, on Stripe’s page, with no name or email sent', async () => {
  const s = await shop(), r = await s.ask('checkout', 'pat', { plan: 'plus' })
  assert.equal(r.status, 200); assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com\//)
  const { fields } = s.pay.calls.at(-1)!, who = await ownerKey('pat')
  assert.equal(fields.mode, 'subscription'); assert.equal(fields.line_items[0].quantity, '1')
  assert.equal(s.pay.prices.find(p => p.id === fields.line_items[0].price)!.unit_amount, 500)
  assert.match(fields.integration_identifier, /_[a-z]{8}$/); assert.equal(fields.automatic_tax, undefined, 'tax is off until it is set up')
  assert.equal(fields.client_reference_id, who); assert.equal(fields.success_url, SITE + '/#plans=paid')
  const sent = JSON.stringify(s.pay.calls)
  for (const secret of ['pat@example.com', 'Pat Example', '"pat"']) assert.ok(!sent.includes(secret), secret)
  // Opening a checkout is not paying.
  assert.equal((await s.ask('', 'pat')).body.mine, null)
  s.pay.subscribe(s.customer(), 'plus')
  assert.equal((await s.notice('customer.subscription.created', { customer: s.customer() })).status, 200)
  assert.deepEqual((await s.ask('', 'pat')).body.mine, { plan: 'plus', status: 'active', ends: NOW / 1000 + MONTH, cancels: false })
  assert.equal((await s.ask('', 'sam')).body.mine, null)
})

test('nobody can pay for two plans', async () => {
  const s = await shop()
  await Promise.all([s.ask('checkout', 'pat', { plan: 'go' }), s.ask('checkout', 'pat', { plan: 'go' })])
  assert.equal(Object.keys(s.pay.customers).length, 1); assert.equal(s.db.rows().length, 1)
  await s.ask('checkout', 'pat', { plan: 'plus' })
  assert.equal(s.pay.sessions.filter(x => x.status === 'open').length, 1, 'older unfinished checkouts are closed')
  for (const status of ['active', 'trialing', 'past_due', 'unpaid', 'paused']) {
    s.pay.subs.length = 0; s.pay.subscribe(s.customer(), 'go', { status })
    const before = s.pay.sessions.length, r = await s.ask('checkout', 'pat', { plan: 'pro' })
    assert.match(r.body.url, /^https:\/\/billing\.stripe\.com\//); assert.equal(r.body.change, true); assert.equal(s.pay.sessions.length, before)
  }
  s.pay.subs.length = 0; s.pay.subscribe(s.customer(), 'go', { status: 'canceled' })
  assert.match((await s.ask('checkout', 'pat', { plan: 'pro' })).body.url, /checkout/, 'someone who left can come back')
})

test('a price that differs from the page stops the checkout', async () => {
  for (const wrong of [{ unit_amount: 5000 }, { currency: 'eur' }, { recurring: { interval: 'week', interval_count: 1 } }, { recurring: { interval: 'month', interval_count: 2 } }, { metadata: { drift_plan: 'ultra' } }, { lookup_key: 'gone' }]) {
    const s = await shop(); Object.assign(s.pay.prices.find(p => p.lookup_key === lookupKey('plus'))!, wrong)
    const r = await s.ask('checkout', 'pat', { plan: 'plus' })
    assert.deepEqual([r.status, r.body.error, s.pay.sessions.length], [503, 'price_mismatch', 0])
  }
})

test('notices that are forged, old, changed or about something else do nothing', async () => {
  const s = await shop(); await s.ask('checkout', 'pat', { plan: 'plus' }); const customer = s.customer(); s.pay.subscribe(customer, 'ultra')
  const calls = s.pay.calls.length, type = 'customer.subscription.updated'
  for (const bad of [{ secret: 'whsec_other' }, { at: NOW - 301_000 }, { at: NOW + 301_000 }, { sent: JSON.stringify({ type, data: { object: { customer } }, more: 1 }) }, { raw: 'not json' }]) assert.equal((await s.notice(type, { customer }, bad)).status, 400)
  assert.equal((await s.ask('webhook', 'pat')).status, 400)
  for (const [t, o, opts] of [[type, { customer: 'cus_stranger' }, {}], ['charge.refunded', { customer }, {}], [type, { customer }, { livemode: true }], [type, {}, {}]] as const) assert.equal((await s.notice(t, o, opts)).status, 200)
  assert.equal(s.pay.calls.length, calls); assert.equal(s.db.rows()[0].plan, null)
  assert.equal(await readEvent('{}', '', HOOK, NOW), null); assert.equal(await readEvent('{}', null, HOOK, NOW), null)
})

test('renewals, failed cards, cancelling and ending all follow what Stripe says now', async () => {
  const s = await shop(); await s.ask('checkout', 'pat', { plan: 'plus' }); const customer = s.customer(), sub = s.pay.subscribe(customer, 'plus')
  const after = async (change: Json) => { Object.assign(sub, change); s.pass(5000); await s.notice('customer.subscription.updated', { customer, status: 'active' }); return (await s.ask('', 'pat')).body.mine }
  assert.equal((await after({ status: 'past_due' })).status, 'past_due')
  assert.equal((await after({ status: 'active', cancel_at_period_end: true })).cancels, true)
  assert.deepEqual(await after({ cancel_at_period_end: false, cancel_at: 1_800_000_000 }), { plan: 'plus', status: 'active', ends: 1_800_000_000, cancels: true })
  // A late notice that still says "active" can't bring an ended plan back.
  assert.equal(await after({ status: 'canceled' }), null)
  assert.equal(await after({ status: 'unpaid' }), null)
})

test('sales tax: off by default, and when on Stripe is given what it needs', async () => {
  const s = await shop({ DRIFT_TAX: 'on' }); await s.ask('checkout', 'pat', { plan: 'plus' })
  const { fields } = s.pay.calls.at(-1)!
  assert.deepEqual([fields.automatic_tax.enabled, fields.billing_address_collection, fields.customer_update.address, fields.customer_update.name, fields.tax_id_collection.enabled], ['true', 'required', 'auto', 'auto', 'true'])
  for (const v of ['off', 'true', '']) { const t = await shop({ DRIFT_TAX: v }); await t.ask('checkout', 'pat', { plan: 'plus' }); assert.equal(t.pay.calls.at(-1)!.fields.automatic_tax, undefined, v) }
})

test('the setup refuses tax that isn’t ready, and says when nothing would be collected', async () => {
  const good = { status: 'active', defaults: { tax_code: 'txcd_x', tax_behavior: 'inclusive' } }
  const run = async (settings: Json, places: number) => {
    const pay = fakeStripe(), real = stripe(KEY, pay.fetch), said: string[] = []
    const call = async (...a: [string, string, Json?]) => a[1] === 'tax/settings' ? settings : a[1] === 'tax/registrations' ? { data: Array(places).fill({}) } : real(...a)
    await setUp(call, SITE, (x: string) => { said.push(x) }, true).catch((e: Error) => { assert.equal(pay.calls.length, 0, 'nothing is made first'); said.push(e.message) })
    return said[0]
  }
  for (const bad of [{ ...good, status: 'pending' }, { status: 'active', defaults: { tax_code: null, tax_behavior: 'inclusive' } }, { status: 'active', defaults: { tax_code: 'txcd_x', tax_behavior: null } }]) assert.match(await run(bad, 1), /isn’t ready/)
  assert.match(await run(good, 0), /NOTHING will be collected/); assert.match(await run(good, 2), /collecting in 2 places/)
})

test('every notice Drift signs up for makes it ask Stripe, slow payments and failed renewals included', async () => {
  const s = await shop(); await s.ask('checkout', 'pat', { plan: 'plus' }); const customer = s.customer(); s.pay.subscribe(customer, 'plus')
  assert.deepEqual(Object.values(s.pay.hooks[0].enabled_events), NOTICES)
  for (const type of NOTICES) { const before = s.pay.calls.length; await s.notice(type, { customer }); assert.equal(s.pay.calls.length, before + 1, type) }
})

test('a lost notice is caught: after paying, and when the month is over', async () => {
  const s = await shop()
  assert.equal((await s.ask('refresh', 'pat')).body.mine, null)
  await s.ask('checkout', 'pat', { plan: 'pro' }); const sub = s.pay.subscribe(s.customer(), 'pro')
  assert.equal((await s.ask('refresh', 'pat')).body.mine.plan, 'pro')
  s.pass((MONTH + 60) * 1000); sub.status = 'canceled'
  assert.equal((await s.ask('', 'pat')).body.mine, null)
})

test('when Stripe is down nothing breaks, and Stripe is asked to send its notice again', async () => {
  const s = await shop(); await s.ask('checkout', 'pat', { plan: 'plus' }); s.pay.subscribe(s.customer(), 'plus'); await s.ask('refresh', 'pat'); s.pay.down = true
  assert.equal((await s.notice('customer.subscription.updated', { customer: s.customer() })).status, 503)
  assert.equal((await s.ask('checkout', 'pat', { plan: 'plus' })).status, 503)
  assert.equal((await s.ask('', 'pat')).body.mine.plan, 'plus')
  s.pass((MONTH + 60) * 1000); assert.equal((await s.ask('', 'pat')).body.mine.plan, 'plus')
})

test('only the signed-in person, from Drift’s own page, can open a checkout', async () => {
  const s = await shop()
  assert.equal((await s.ask('checkout', undefined, { plan: 'plus' })).status, 401)
  assert.equal((await s.ask('checkout', 'pat', { plan: 'plus' }, { origin: 'https://elsewhere.example' })).status, 403)
  assert.equal((await s.ask('checkout', 'pat', { plan: 'plus' }, { account: 'sam' })).status, 409)
  for (const plan of ['free', '', null, 'constructor']) assert.equal((await s.ask('checkout', 'pat', { plan })).status, 400)
  assert.equal((await s.ask('portal', 'pat')).status, 409); assert.equal((await s.ask('nothing', 'pat')).status, 404)
  assert.equal(s.pay.calls.length, 0)
  assert.deepEqual((await s.ask('')).body, { mode: 'test', plans: PLANS.map(p => p.id), mine: null })
})

test('real money: only finished plans can be sold, and the site then stops saying there is nothing to buy', async () => {
  for (const p of PLANS.filter(p => p.onSale)) {
    assert.ok(p.agreed, `${p.name}: both partners have to agree the price`)
    assert.deepEqual(p.adds.filter(f => f.soon), [], `${p.name} promises things that aren’t built`)
  }
  if (PLANS.some(p => p.onSale)) for (const f of ['landing/WhereItGoes.tsx', 'Promise.tsx', 'chat/DriftChat.tsx', 'intelligence/chat/ChatSheet.tsx', 'intelligence/ui/TemplateAiPanel.tsx']) assert.doesNotMatch(readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8'), /nothing to buy/i, f)
  const s = await shop({ DRIFT_BILLING: 'live', STRIPE_SECRET_KEY: 'sk_live_abc' }), sold = PLANS.filter(p => p.onSale).map(p => p.id)
  assert.deepEqual((await s.ask('')).body.plans, sold)
  for (const p of PLANS) if (!p.onSale) assert.equal((await s.ask('checkout', 'pat', { plan: p.id })).body.error, 'not_on_sale')
})

test('the Stripe setup can be run again without making doubles, and a new price replaces the old one', async () => {
  const pay = fakeStripe(), call = stripe(KEY, pay.fetch); pay.hooks.push({ id: 'we_other', url: SITE + '/api/billing/webhook', metadata: {} })
  const first = await setUp(call, SITE, () => {}), second = await setUp(call, SITE, () => {})
  assert.deepEqual([Object.keys(pay.products).length, pay.prices.length, pay.portals.length], [5, 5, 1])
  assert.notEqual(first, second); assert.deepEqual(pay.hooks.map(h => h.id === 'we_other').sort(), [false, true])
  pay.prices.find(p => p.lookup_key === lookupKey('go'))!.unit_amount = 200
  await setUp(call, SITE, () => {})
  assert.equal(pay.prices.length, 6); assert.equal(pay.prices.filter(p => p.lookup_key === lookupKey('go')).length, 1)
  assert.deepEqual([...form({ a: { b: [1, 'x'] }, c: undefined, d: false })], [['a[b][0]', '1'], ['a[b][1]', 'x'], ['d', 'false']])
})

test('the page only follows Stripe’s own addresses', async t => {
  let url = '', answers: unknown[] = []
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(answers.length ? answers.shift() : { url })))
  const went: string[] = [], go = (u: string) => { went.push(u) }
  for (url of ['https://checkout.stripe.com.evil.example/x', 'http://checkout.stripe.com/x', 'javascript:alert(1)', '']) assert.match((await openStripe('pat', 'plus', go))!, /unexpected/)
  url = 'https://checkout.stripe.com/c/pay/1'; assert.equal(await openStripe('pat', 'plus', go), null); assert.deepEqual(went, [url])
  assert.deepEqual(['#plans=paid', '#plans=stopped', '#plans', '#plans=x'].map(arrivedFrom), ['paid', 'stopped', null, null])
  const mine = { plan: 'plus', status: 'active', ends: 1, cancels: false }; answers = [{ mine: null }, { mine: null }, { mine }]
  assert.deepEqual(await confirmPlan('pat', true, async () => {}), mine)
})
