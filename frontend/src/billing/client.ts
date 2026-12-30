/** The browser's side of Plans. It only ever sees plan names and dates, and two kinds of Stripe address. */
import { planOf, type PlanId } from './plans.ts'

export interface Mine { plan: PlanId; status: string; ends: number; cancels: boolean }
export type Billing = { state: 'loading' } | { state: 'off' } | { state: 'ready'; mode: 'test' | 'live'; plans: PlanId[]; mine: Mine | null }

const STRIPE_PAGES = /^https:\/\/(checkout|billing)\.stripe\.com\//
const PROBLEMS: Record<string, string> = {
  sign_in: 'Your sign-in ended. Sign in again, then retry.',
  other_account: 'A different account is signed in to Drift in this browser now. Reload the page to continue.',
  not_on_sale: 'This plan isn’t on sale yet.',
  price_mismatch: 'The price on this page and the price at Stripe don’t match, so Drift stopped. You weren’t charged.',
  payments_off: 'Payments aren’t open yet.',
}
async function ask(account: string | null, action = '', body?: unknown): Promise<{ data: Record<string, unknown> | null; error: string }> {
  try {
    const res = await fetch('/api/billing' + (action && '/' + action), {
      method: action ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(40_000),
      headers: { ...(account && { 'x-drift-account': account }), ...(body !== undefined && { 'content-type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    const data = await res.json() as Record<string, unknown>
    return res.ok ? { data, error: '' } : { data: null, error: PROBLEMS[String(data?.error)] ?? 'That didn’t work, and you weren’t charged. Try again in a moment.' }
  } catch { return { data: null, error: 'Drift couldn’t be reached. Check your connection and try again.' } }
}
const mineFrom = (v: unknown): Mine | null => {
  const m = v as Mine | null
  return m && planOf(m.plan) && typeof m.ends === 'number' ? { plan: m.plan, status: String(m.status), ends: m.ends, cancels: m.cancels === true } : null
}

export async function loadBilling(account: string | null): Promise<Billing> {
  const { data } = await ask(account)
  if (!data || (data.mode !== 'test' && data.mode !== 'live') || !Array.isArray(data.plans)) return { state: 'off' }
  return { state: 'ready', mode: data.mode, plans: data.plans.filter((p): p is PlanId => !!planOf(p)), mine: mineFrom(data.mine) }
}
/** Goes to Stripe's page to pay, or to change a plan someone already has. Answers what went wrong, if anything did. */
export async function openStripe(account: string, plan: PlanId | null, go: (url: string) => void = url => location.assign(url)): Promise<string | null> {
  const { data, error } = plan ? await ask(account, 'checkout', { plan }) : await ask(account, 'portal')
  if (!data) return error
  if (typeof data.url !== 'string' || !STRIPE_PAGES.test(data.url)) return 'Drift got an unexpected address and stopped. You weren’t charged.'
  go(data.url)
  return null
}
/** After paying, Stripe can take a few seconds. `undefined` means Drift couldn't ask. */
export async function confirmPlan(account: string, expected: boolean, wait = (ms: number) => new Promise(done => setTimeout(done, ms))): Promise<Mine | null | undefined> {
  let seen: Mine | null | undefined
  for (let i = 0; i < (expected ? 5 : 1); i++) {
    if (i) await wait(2500)
    const { data } = await ask(account, 'refresh')
    if (data) seen = mineFrom(data.mine)
    if (seen) return seen
  }
  return seen
}
export const arrivedFrom = (hash: string) => (/^#plans=(paid|stopped|changed)$/.exec(hash)?.[1] ?? null) as 'paid' | 'stopped' | 'changed' | null
