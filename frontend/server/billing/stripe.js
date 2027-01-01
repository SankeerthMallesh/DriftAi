/**
 * Talks to Stripe, and to nothing else. Card details never reach Drift: people type them on Stripe's own page.
 *
 * Off until the owner sets all three: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and DRIFT_BILLING ("test" or
 * "live"). The key has to be of the kind DRIFT_BILLING names, so a live key can't be used by mistake while testing.
 * Field names and signature rules are those of Stripe's own library (stripe 23.4.0 on npm, read 2026-12-30).
 */
export const STRIPE_VERSION = '2026-12-16.endive'
/** What Drift listens for. Each one only makes it ask Stripe what is true now. The Stripe setup signs up for exactly these. */
export const NOTICES = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed', 'invoice.paid', 'invoice.payment_failed']
const API = 'https://api.stripe.com/v1/'
const TOLERANCE_S = 300

/** 'test', 'live', or null while payments are off. */
export function billingMode(env) {
  const mode = env?.DRIFT_BILLING
  if (mode !== 'test' && mode !== 'live') return null
  return new RegExp(`^[sr]k_${mode}_\\w+$`).test(env.STRIPE_SECRET_KEY ?? '') && /^whsec_./.test(env.STRIPE_WEBHOOK_SECRET ?? '') ? mode : null
}

/** Sales tax is worked out by Stripe Tax, only when DRIFT_TAX is "on". Turn it on after Stripe Tax is set up: docs/PAYMENTS.md */
export const taxOn = env => env?.DRIFT_TAX === 'on'

/** Stripe reads forms: { a: { b: [1] } } becomes a[b][0]=1. */
export function form(value, name = '', out = new URLSearchParams()) {
  if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) form(v, name ? `${name}[${k}]` : k, out)
  else if (value !== undefined) out.append(name, String(value))
  return out
}

export class StripeError extends Error {
  constructor(status, code) { super(`Stripe answered ${status}${code ? ` (${code})` : ''}`); this.status = status; this.code = code }
}

export function stripe(key, fetchImpl = fetch) {
  return async function call(method, path, params, idempotencyKey) {
    const body = params && form(params).toString(), get = method === 'GET'
    const res = await fetchImpl(API + path + (get && body ? '?' + body : ''), {
      method, signal: AbortSignal.timeout(15_000), redirect: 'error',
      headers: { authorization: 'Bearer ' + key, 'stripe-version': STRIPE_VERSION, ...(!get && { 'content-type': 'application/x-www-form-urlencoded' }), ...(idempotencyKey && { 'idempotency-key': idempotencyKey }) },
      ...(!get && body && { body }),
    })
    const data = await res.json().catch(() => null)
    // Only Stripe's short code is kept. Its message can repeat what was sent.
    if (!res.ok || !data) throw new StripeError(res.status, data?.error?.code)
    return data
  }
}

/** The event, when Stripe really sent it in the last five minutes; otherwise null. */
export async function readEvent(raw, header, secret, nowMs) {
  const parts = String(header ?? '').split(',').map(x => x.trim().split('='))
  const time = parts.find(([k]) => k === 't')?.[1] ?? '', signatures = parts.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '')).map(([, v]) => v)
  if (!/^\d{1,12}$/.test(time) || Math.abs(nowMs / 1000 - Number(time)) > TOLERANCE_S) return null
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  for (const s of signatures.slice(0, 5)) {
    if (await crypto.subtle.verify('HMAC', key, Uint8Array.from(s.match(/../g), h => parseInt(h, 16)), enc.encode(`${time}.${raw}`))) {
      try { return JSON.parse(raw) } catch { return null }
    }
  }
  return null
}
