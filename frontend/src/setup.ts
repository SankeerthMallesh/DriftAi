/** The step-by-step setup after sign-in: the questions' answers, and the plan they turn into. */
import { LIMITS, TEMPLATES } from './fallbackEngine.ts'
import type { BotId, BusinessType, Inputs } from './types.ts'

export type Goal = 'earn' | 'start' | 'customers' | 'website'
export type Reaction = 'few' | 'some' | 'many'
export interface Answers {
  goal: Goal | null
  type: BusinessType | null
  name: string
  avg_price: number | null
  unit_cost: number | null
  baseline_daily_demand: number | null
  monthly_rent: number | null
  hourly_wage: number | null
  shift_hours: number | null
  capacity_per_worker: number | null
  reaction: Reaction | null
  ads: boolean | null
  daily_ad_spend: number | null
  plan: 'one' | 'two' | null
}
export const EMPTY: Answers = {
  goal: null, type: null, name: '', avg_price: null, unit_cost: null, baseline_daily_demand: null, monthly_rent: null, hourly_wage: null,
  shift_hours: null, capacity_per_worker: null, reaction: null, ads: null, daily_ad_spend: null, plan: null,
}
export const STEPS = ['goal', 'type', 'name', 'price', 'sales', 'reaction', 'rent', 'team', 'ads', 'plan', 'done'] as const
export type Step = (typeof STEPS)[number]

/** Who asks each question, so the setup introduces the team one by one. */
export const GUIDE: Record<Step, BotId> = {
  goal: 'cfo_bot', type: 'cfo_bot', name: 'cx_bot', price: 'finance_bot', sales: 'analyst_bot', reaction: 'analyst_bot', rent: 'risk_bot', team: 'ops_bot',
  ads: 'marketing_bot', plan: 'cfo_bot', done: 'cfo_bot',
}
/** The advisor who opens the workspace, picked by the goal. */
export const FIRST_ADVISOR: Record<Goal, BotId> = { earn: 'finance_bot', start: 'cfo_bot', customers: 'marketing_bot', website: 'marketing_bot' }

const ELASTICITY: Record<Reaction, number> = { few: 0.8, some: 1.8, many: 3 }
/** Example figures for a business Drift has no example of. */
const GENERIC: Inputs = {
  monthly_rent: 2000, hourly_wage: 16, shift_hours: 8, capacity_per_worker: 30, avg_price: 20, baseline_price: 20, unit_cost: 8, baseline_daily_demand: 40,
  price_elasticity: 1.8, daily_ad_spend: 20, ad_sensitivity: 0.5,
}
export const exampleFor = (type: BusinessType | null): Inputs => TEMPLATES.find(t => t.business_type === type)?.inputs ?? GENERIC
export const unitFor = (type: BusinessType | null): string => TEMPLATES.find(t => t.business_type === type)?.unit ?? 'sale'

/** The setup keeps the price where the usual price is allowed to be too. */
export const range = (key: keyof Inputs): [number, number] => (key === 'avg_price' ? LIMITS.baseline_price : LIMITS[key])
export type NumberKey = 'avg_price' | 'unit_cost' | 'baseline_daily_demand' | 'monthly_rent' | 'hourly_wage' | 'shift_hours' | 'capacity_per_worker' | 'daily_ad_spend'
export function problem(key: NumberKey, value: number | null): string | null {
  if (value === null) return null
  const [lo, hi] = range(key)
  if (!Number.isFinite(value)) return 'Enter a number.'
  if (value < lo || value > hi) return `Enter a number from ${lo.toLocaleString('en-US')} to ${hi.toLocaleString('en-US')}.`
  return key === 'capacity_per_worker' && !Number.isInteger(value) ? 'Enter a whole number.' : null
}

const NUMBERS: NumberKey[] = ['avg_price', 'unit_cost', 'baseline_daily_demand', 'monthly_rent', 'hourly_wage', 'shift_hours', 'capacity_per_worker']
const LABEL: Record<NumberKey, string> = {
  avg_price: 'price', unit_cost: 'cost of each sale', baseline_daily_demand: 'daily sales', monthly_rent: 'rent', hourly_wage: 'hourly pay', shift_hours: 'shift length',
  capacity_per_worker: 'sales per worker', daily_ad_spend: 'ad spend',
}

/** The plan. Anything skipped uses the example figure and is listed in `examples`, so it is never passed off as theirs. */
export function planFrom(a: Answers): { name: string; type: BusinessType; plans: { A: Inputs; B: Inputs }; comparing: boolean; active: 'A'; examples: string[] } {
  const example = exampleFor(a.type)
  const pick = (key: NumberKey) => (a[key] !== null && problem(key, a[key]) === null ? a[key]! : example[key])
  const missing = (key: NumberKey) => a[key] === null || problem(key, a[key]) !== null
  const price = pick('avg_price')
  const A: Inputs = {
    ...example,
    avg_price: price, baseline_price: price, unit_cost: pick('unit_cost'), baseline_daily_demand: pick('baseline_daily_demand'), monthly_rent: pick('monthly_rent'),
    hourly_wage: pick('hourly_wage'), shift_hours: pick('shift_hours'), capacity_per_worker: pick('capacity_per_worker'),
    price_elasticity: a.reaction ? ELASTICITY[a.reaction] : example.price_elasticity,
    daily_ad_spend: a.ads ? pick('daily_ad_spend') : 0,
  }
  const examples = NUMBERS.filter(missing).map(k => LABEL[k])
  if (a.ads && missing('daily_ad_spend')) examples.push(LABEL.daily_ad_spend)
  if (!a.reaction) examples.push('reaction to price')
  const two = a.plan === 'two'
  // Plan B tries a 10% higher price against the same usual price.
  const B = two ? { ...A, avg_price: Math.min(LIMITS.avg_price[1], Math.round(price * 110) / 100) } : A
  return { name: a.name.trim().slice(0, 80) || 'My business', type: a.type ?? 'other', plans: { A, B }, comparing: two, active: 'A', examples }
}

/** A setup left half-way, read back carefully: anything unexpected starts it again. */
export function readProgress(raw: string | null): { step: Step; answers: Answers } {
  const start = { step: STEPS[0] as Step, answers: EMPTY }
  try {
    const v = JSON.parse(raw ?? 'null') as { step?: Step; answers?: Record<string, unknown> } | null
    if (!v || !STEPS.includes(v.step as Step) || !v.answers) return start
    const answers = { ...EMPTY } as Record<string, unknown>
    for (const [key, blank] of Object.entries(EMPTY)) {
      const x = v.answers[key]
      if (key === 'name') answers[key] = typeof x === 'string' ? x.slice(0, 80) : ''
      else if (key === 'ads') answers[key] = typeof x === 'boolean' ? x : null
      else if (key === 'goal') answers[key] = ['earn', 'start', 'customers', 'website'].includes(x as string) ? x : null
      else if (key === 'type') answers[key] = [...TEMPLATES.map(t => t.business_type as string), 'other'].includes(x as string) ? x : null
      else if (key === 'reaction') answers[key] = ['few', 'some', 'many'].includes(x as string) ? x : null
      else if (key === 'plan') answers[key] = x === 'one' || x === 'two' ? x : null
      else answers[key] = typeof x === 'number' && Number.isFinite(x) ? x : blank
    }
    return { step: v.step as Step, answers: answers as unknown as Answers }
  } catch { return start }
}
