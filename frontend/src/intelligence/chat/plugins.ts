/**
 * Drift's plugins: seven of its own calculators, run in the browser on the person's own numbers.
 * None of them is a model and none reaches outside this page. A model may ask for one by name; the
 * arguments are checked here exactly like the ones a person types.
 */
import type { Inputs } from '../../types.ts'
import { LIMITS, TEMPLATES, bestAdSpend, compare as comparePlans, outcome, simulate, summary } from '../../fallbackEngine.ts'
import { MAX_PLUGINS_PER_MESSAGE, PLUGIN_IDS, type Figure, type PluginCard, type PluginId, type PluginOrigin, type Unit } from './contract.ts'

export class PluginProblem extends Error {
  constructor(message: string) { super(message); this.name = 'PluginProblem' }
}

export interface Field { key: string; label: string; min: number; max: number; from?: keyof Inputs }
export interface PluginSpec { id: PluginId; name: string; about: string; needsPlan: boolean; fields: Field[] }

const PLAN_FIELDS: Record<keyof Inputs, string> = {
  monthly_rent: 'Monthly rent', hourly_wage: 'Hourly wage', shift_hours: 'Shift hours', capacity_per_worker: 'Customers one worker can serve', avg_price: 'Price',
  unit_cost: 'Cost of each sale', baseline_daily_demand: 'Usual daily sales', baseline_price: 'Usual price', price_elasticity: 'Price sensitivity', daily_ad_spend: 'Daily ad spend', ad_sensitivity: 'Ad response',
}
const planField = (key: keyof Inputs): Field => ({ key, label: PLAN_FIELDS[key], min: LIMITS[key][0], max: LIMITS[key][1], from: key })
const amount = (key: string, label: string, from?: keyof Inputs): Field => ({ key, label, min: 0, max: 1_000_000_000, from })

export const PLUGINS: PluginSpec[] = [
  { id: 'my_numbers', name: 'My numbers', about: 'Profit, sales and break-even from your saved plan', needsPlan: true, fields: [] },
  { id: 'what_if', name: 'What if', about: 'Change a number and see what happens to profit', needsPlan: true, fields: [planField('avg_price'), planField('unit_cost'), planField('monthly_rent'), planField('hourly_wage'), planField('daily_ad_spend')] },
  { id: 'break_even', name: 'Break-even', about: 'How many sales it takes to cover your costs', needsPlan: false, fields: [amount('price', 'Price', 'avg_price'), amount('unit_cost', 'Cost of each sale', 'unit_cost'), amount('fixed_costs', 'Fixed costs to cover')] },
  { id: 'best_price', name: 'Best price', about: 'The most profitable price near the one you charge', needsPlan: true, fields: [] },
  { id: 'ad_spend', name: 'Ad spend check', about: 'The daily ad budget that earns the most', needsPlan: true, fields: [] },
  { id: 'add_up', name: 'Add up costs', about: 'Total a list of amounts', needsPlan: false, fields: [{ key: 'amounts', label: 'Amounts, one per line', min: -1_000_000_000, max: 1_000_000_000 }] },
  { id: 'compare', name: 'Compare two numbers', about: 'The difference and the percent change', needsPlan: false, fields: [amount('a', 'Before'), amount('b', 'After')] },
]
export const pluginOf = (id: PluginId): PluginSpec => PLUGINS.find(p => p.id === id)!
export const isPluginId = (v: unknown): v is PluginId => typeof v === 'string' && (PLUGIN_IDS as readonly string[]).includes(v)

const cents = (n: number) => Math.round((n + Math.sign(n) * Number.EPSILON) * 100) / 100
const fig = (key: string, label: string, value: number, unit: Unit): Figure => ({ key, label, value: unit === 'count' ? value : cents(value), unit })

function numberIn(args: Record<string, unknown>, field: Field): number {
  const v = args[field.key]
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new PluginProblem(`${field.label} needs a number.`)
  if (v < field.min || v > field.max) throw new PluginProblem(`${field.label} must be between ${field.min.toLocaleString('en-US')} and ${field.max.toLocaleString('en-US')}.`)
  return v
}

/** Runs one plugin. Throws PluginProblem with a sentence written to be shown. */
export function runPlugin(id: PluginId, args: Record<string, unknown>, plan: Inputs | null, origin: PluginOrigin, cardId: string): PluginCard {
  const card = (inputs: Record<string, number>, figures: Figure[], note?: string): PluginCard => ({ id: cardId, plugin: id, origin, inputs, figures, ...(note ? { note } : {}) })
  const spec = pluginOf(id)
  if (spec.needsPlan && !plan) throw new PluginProblem('Add your numbers in the workspace first.')

  if (id === 'my_numbers') {
    const m = summary(simulate(plan!))
    return card({ ...plan! }, [
      fig('net_daily_profit', 'Daily profit', m.net_daily_profit, 'money'),
      fig('monthly_net_profit', 'Monthly profit', m.monthly_net_profit, 'money'),
      fig('demand', 'Sales a day', m.demand, 'count'),
      fig('gross_margin_pct', 'Gross margin', m.gross_margin_pct, 'percent'),
      ...(m.break_even_units === null ? [] : [fig('break_even_units', 'Break-even sales a day', m.break_even_units, 'count')]),
      fig('workers_needed', 'Workers needed', m.workers_needed, 'count'),
    ], m.break_even_units === null ? 'At this price each sale costs more than it earns, so there is no break-even point.' : undefined)
  }
  if (id === 'what_if') {
    const changed = Object.keys(args).filter(k => k in PLAN_FIELDS) as Array<keyof Inputs>
    if (!changed.length || changed.length !== Object.keys(args).length) throw new PluginProblem('Change at least one number.')
    if (changed.length > 5) throw new PluginProblem('Change up to five numbers at a time.')
    const inputs = Object.fromEntries(changed.map(k => [k, numberIn(args, planField(k))])) as Partial<Inputs>
    if (inputs.capacity_per_worker !== undefined && !Number.isInteger(inputs.capacity_per_worker)) throw new PluginProblem('Customers one worker can serve must be a whole number.')
    const r = comparePlans(plan!, { ...plan!, ...inputs })
    return card(inputs as Record<string, number>, [
      fig('net_daily_profit_after', 'Daily profit after', r.plan_b.net_daily_profit, 'money'),
      fig('net_daily_profit_before', 'Daily profit now', r.plan_a.net_daily_profit, 'money'),
      fig('net_daily_profit_change', 'Change a day', r.plan_b.net_daily_profit - r.plan_a.net_daily_profit, 'money'),
      fig('demand_before', 'Sales a day now', r.plan_a.demand, 'count'),
      fig('demand_after', 'Sales a day after', r.plan_b.demand, 'count'),
    ])
  }
  if (id === 'best_price') {
    const now = outcome(plan!)
    const [lo, hi] = LIMITS.avg_price
    let best = { price: plan!.avg_price, profit: now.net_daily_profit }
    for (let step = 0; step <= 40; step++) {
      const price = cents(Math.min(hi, Math.max(lo, plan!.avg_price * (0.5 + step * 0.025))))
      const profit = outcome({ ...plan!, avg_price: price }).net_daily_profit
      if (profit > best.profit) best = { price, profit }
    }
    return card({ avg_price: plan!.avg_price }, [
      fig('best_price', 'Best price found', best.price, 'money'),
      fig('profit_at_best', 'Daily profit at that price', best.profit, 'money'),
      fig('profit_now', 'Daily profit now', now.net_daily_profit, 'money'),
    ], 'Checked 41 prices from half to one and a half times yours. It relies on your price sensitivity estimate.')
  }
  if (id === 'ad_spend') {
    const best = bestAdSpend(plan!)
    return card({ daily_ad_spend: plan!.daily_ad_spend }, [
      fig('best_ad_spend', 'Best daily ad spend', best.daily_ad_spend, 'money'),
      fig('profit_at_best', 'Daily profit at that spend', best.net_daily_profit, 'money'),
      fig('profit_now', 'Daily profit now', outcome(plan!).net_daily_profit, 'money'),
    ])
  }
  if (id === 'break_even') {
    const [price, unitCost, fixed] = spec.fields.map(f => numberIn(args, f))
    const each = cents(price - unitCost)
    if (each <= 0) return card({ price, unit_cost: unitCost, fixed_costs: fixed }, [fig('kept_per_sale', 'Kept from each sale', each, 'money')], 'Each sale costs at least as much as it earns, so no number of sales covers the fixed costs.')
    return card({ price, unit_cost: unitCost, fixed_costs: fixed }, [
      fig('break_even_units', 'Sales to break even', Math.ceil(cents(fixed) / each - 1e-9), 'count'),
      fig('kept_per_sale', 'Kept from each sale', each, 'money'),
    ])
  }
  if (id === 'add_up') {
    const list = args.amounts
    if (!Array.isArray(list) || list.length < 2 || list.length > 12) throw new PluginProblem('Add between 2 and 12 amounts.')
    const values = list.map(v => numberIn({ amounts: v }, spec.fields[0]))
    return card(Object.fromEntries(values.map((v, i) => [`amount_${i + 1}`, v])), [fig('total', 'Total', values.reduce((t, v) => t + Math.round(v * 100), 0) / 100, 'money')])
  }
  const [a, b] = spec.fields.map(f => numberIn(args, f))
  return card({ a, b }, [
    fig('difference', 'Difference', b - a, 'ratio'),
    ...(a === 0 ? [] : [fig('percent_change', 'Change', ((b - a) / Math.abs(a)) * 100, 'percent')]),
  ], a === 0 ? 'A percent change from zero has no meaning, so it is left out.' : undefined)
}

export interface Picked { plugin: PluginId; args: Record<string, unknown> }

/** Which plugins a message sets off by itself: plain rules, no model. Only active plugins can run. */
const SAMPLES = new Set(TEMPLATES.map(t => JSON.stringify((Object.keys(LIMITS) as Array<keyof Inputs>).map(k => t.inputs[k]))))
/** A starter plan nobody has edited says nothing about this person's business. */
export const isSamplePlan = (plan: Inputs): boolean => SAMPLES.has(JSON.stringify((Object.keys(LIMITS) as Array<keyof Inputs>).map(k => plan[k])))

const AMOUNT = String.raw`\$?\s?(\d[\d,]*(?:\.\d+)?)`
const FIND = {
  price: [String.raw`\b(?:sell\w*|charg\w*|priced?)\b[^.?!\d]{0,50}?${AMOUNT}`],
  fixed_costs: [String.raw`\b(?:fixed costs?|overheads?|rent|bills)\b[^.?!\d]{0,30}?${AMOUNT}`, String.raw`${AMOUNT}\s*(?:a month |per month |monthly )?(?:in|of|for)\s+(?:my |our )?(?:fixed costs?|overheads?|rent|bills)`],
  unit_cost: [String.raw`\b(?:each|every one|one|they|it|which|unit) costs?\b[^.?!\d]{0,30}?${AMOUNT}`, String.raw`\bcosts? (?:me |us )?(?:about |around )?${AMOUNT}\s*(?:each|to make|per (?:unit|item|one)|apiece)`],
}
/** Price, cost and fixed costs, only when a break-even question states all three and no other amount. */
export function breakEvenIn(text: string): { price: number; unit_cost: number; fixed_costs: number } | null {
  if (!/\bbreak[ -]?even\b|\bcover (?:my|our|the|all) (?:\w+ )?(?:costs?|rent|bills)\b/i.test(text)) return null
  const all = [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)]
  if (all.length !== 3) return null
  const at = new Set<number>(), out: Record<string, number> = {}
  for (const [key, forms] of Object.entries(FIND)) {
    const m = forms.map(f => new RegExp(f, 'i').exec(text)).find(x => x !== null)
    if (!m) return null
    const start = m.index + m[0].lastIndexOf(m[1])
    if (at.has(start)) return null
    at.add(start)
    out[key] = Number(m[1].replace(/,/g, ''))
  }
  return Object.values(out).every(Number.isFinite) ? out as { price: number; unit_cost: number; fixed_costs: number } : null
}

export function choosePlugins(text: string, plan: Inputs | null, active: Record<PluginId, boolean>): Picked[] {
  const picked: Picked[] = []
  const add = (plugin: PluginId, args: Record<string, unknown> = {}) => {
    if (active[plugin] && (plan || !pluginOf(plugin).needsPlan) && !picked.some(p => p.plugin === plugin)) picked.push({ plugin, args })
  }
  // Someone who types the numbers of a sale is asking about those, not about the saved plan.
  const sums = breakEvenIn(text)
  if (sums && active.break_even) return [{ plugin: 'break_even', args: sums }]
  if (!plan || isSamplePlan(plan)) return picked
  add('my_numbers')
  const t = text.toLowerCase()
  const price = /\bprices?\b|\bcharg\w*|\braise\b|\blower\b/.test(t)
  const pct = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)/)
  const to = t.match(/\bto\s+\$?(\d+(?:\.\d+)?)(?!\s*(?:%|percent|\d))/)
  if (price && !/\brent\b|\bsupplier\b|\bwages?\b/.test(t)) {
    const down = /\blower\b|\bcut\b|\bdrop\b|\breduce\b|\bdown\b/.test(t)
    const next = to ? Number(to[1]) : pct ? cents(plan.avg_price * (1 + (down ? -1 : 1) * Number(pct[1]) / 100)) : null
    if (next !== null && next >= LIMITS.avg_price[0] && next <= LIMITS.avg_price[1] && next !== plan.avg_price) add('what_if', { avg_price: next })
    if (/\b(best|right|ideal|optimal)\b/.test(t) || (next === null && /\bshould i\b/.test(t))) add('best_price')
  }
  if (/\bads?\b|\badvert\w*|\bmarketing (?:budget|spend)\b/.test(t)) add('ad_spend')
  return picked.slice(0, MAX_PLUGINS_PER_MESSAGE)
}

/** A figure written the way a person reads it. */
export function showFigure({ value, unit }: { value: number; unit: Unit }): string {
  if (unit === 'money') return (value < 0 ? '-' : '') + new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Math.abs(value))
  const n = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
  return unit === 'percent' ? `${n}%` : unit === 'days' ? `${n} days` : n
}
export const inputLabel = (plugin: PluginId, key: string): string => PLAN_FIELDS[key as keyof Inputs] ?? pluginOf(plugin).fields.find(f => f.key === key)?.label ?? key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
