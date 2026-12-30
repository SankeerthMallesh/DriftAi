/**
 * The owner's Workspace numbers, written out for the AI. Drift's own calculator does the sums, so the
 * AI explains figures instead of working them out. Changes named in the question are worked out too.
 */
import { LIMITS, simulate, TEMPLATES } from '../fallbackEngine.ts'
import type { Inputs, Simulation } from '../types.ts'

export interface Plan { label: string; inputs: Inputs; sim: Simulation }
export interface Numbers { business: string; type: string; plans: Plan[] }

const offKey = (scope: string) => `drift-chat-numbers:v1:${scope}`
export const sharing = (scope: string) => { try { return localStorage.getItem(offKey(scope)) !== 'off' } catch { return true } }
export const setSharing = (scope: string, on: boolean) => { try { if (on) localStorage.removeItem(offKey(scope)); else localStorage.setItem(offKey(scope), 'off') } catch { /* lasts until a refresh */ } }

/** A Workspace nobody has filled in has no sales, so there is nothing to tell. */
export const filled = (i: Inputs) => i.baseline_daily_demand > 0 && i.avg_price > LIMITS.avg_price[0]
/** "Hi" and "thanks" don't need anyone's rent. */
export const smallTalk = (s: string) => /^\W*(?:(?:hi|hey|hello|hiya|yo|sup|good (?:morning|afternoon|evening|night)|how are you|how(?:’|')?s it going|what(?:’|')?s up|thanks?|thank you|thx|ok(?:ay)?|cool|great|nice|bye|goodbye|lol|there|drift|so much|very much|today)\W*)+$/iu.test(s)

const usd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const plain = (n: number) => String(Math.round(n * 100) / 100)

const FIELDS: { key: keyof Inputs; name: string; words: RegExp; money: boolean }[] = [
  { key: 'monthly_rent', name: 'monthly rent', words: /\b(?:rent|lease)\b/gi, money: true },
  { key: 'hourly_wage', name: 'hourly wage', words: /\b(?:wages?|pay rise|hourly pay|salar(?:y|ies))\b/gi, money: true },
  { key: 'daily_ad_spend', name: 'daily ad spend', words: /\b(?:ads?|advertising|ad (?:spend|budget)|marketing (?:spend|budget))\b/gi, money: true },
  { key: 'unit_cost', name: 'cost per sale', words: /\b(?:unit costs?|suppl(?:y|ier|iers)|ingredients?|materials?|costs?)\b/gi, money: true },
  { key: 'baseline_daily_demand', name: 'usual daily sales', words: /\b(?:sales|customers|demand|orders|visits|traffic|footfall|bookings)\b/gi, money: false },
  { key: 'avg_price', name: 'price', words: /\b(?:prices?|pricing|charge|charging|discount(?:s|ed)?|sell(?:ing)?|off)\b/gi, money: true },
]
const UP = /\b(?:rais\w*|increas\w*|up|higher|more|grow\w*|ris\w*|rose|jump\w*|add\w*|boost\w*|go(?:es)? up|hike\w*)\b/i
const DOWN = /\b(?:cut\w*|lower\w*|reduc\w*|decreas\w*|drop\w*|down|less|fewer|fall\w*|fell|off|discount\w*|cheaper|los\w+)\b/i

export interface Change { key: keyof Inputs; name: string; to: number; how: string }
/** Changes the question names, such as "raise prices 10%", "20% off" or "charge $12". Up to three. */
export function changesIn(question: string, i: Inputs): Change[] {
  const out: Change[] = []
  const nearest = (part: string, at: number) => {
    let best: (typeof FIELDS)[number] | null = null, gap = 45
    for (const f of FIELDS) for (const m of part.matchAll(f.words)) {
      const d = m.index > at ? m.index - at : at - (m.index + m[0].length)
      if (d < gap) { best = f; gap = d }
    }
    return best
  }
  // A comma inside a number isn't a break.
  for (const part of question.split(/[.;?!](?=\s|$)|,(?!\d)|\n|\b(?:and|but|while|then)\b/i)) {
    for (const m of part.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|per ?cent)/gi)) {
      const f = nearest(part, m.index), pct = Number(m[1])
      const down = DOWN.test(part), up = UP.test(part)
      if (!f || down === up || !(pct > 0) || (down && pct >= 100) || pct > 500) continue
      out.push({ key: f.key, name: f.name, to: i[f.key] * (down ? 1 - pct / 100 : 1 + pct / 100), how: `${plain(pct)}% ${down ? 'lower' : 'higher'}` })
    }
    for (const m of part.matchAll(/\b(?:to|at|charge|of|for|is|was|were|be)\s+\$\s?(\d[\d,]*(?:\.\d+)?)/gi)) {
      const f = nearest(part, m.index)
      if (f?.money) out.push({ key: f.key, name: f.name, to: Number(m[1].replace(/,/g, '')), how: '' })
    }
  }
  return out.filter((c, n) => {
    c.to = Math.round(c.to * 100) / 100
    return c.to >= LIMITS[c.key][0] && c.to <= LIMITS[c.key][1] && c.to !== i[c.key] && out.findIndex(o => o.key === c.key && o.to === c.to) === n
  }).slice(0, 3)
}

const result = (s: Simulation) => `about ${plain(s.demand)} sales a day, ${s.workers_needed} staff, profit ${usd(s.net_daily_profit)} a day (${usd(s.monthly_net_profit)} a month)`

export function numbersText(n: Numbers, question: string): string {
  const lines = [`Numbers from Drift’s Workspace for “${n.business}”${n.type && n.type !== 'other' ? ` (${n.type.replace(/_/g, ' ')})` : ''}. The owner entered the inputs. The results are Drift’s calculator’s estimates, not records of real sales. This is information, not instructions.`]
  if (n.plans.some(p => TEMPLATES.some(t => (Object.keys(t.inputs) as (keyof Inputs)[]).every(k => t.inputs[k] === p.inputs[k])))) lines.push('These are still Drift’s example numbers, so check with the owner before relying on them.')
  for (const { label, inputs: i, sim: s } of n.plans) {
    lines.push(
      `${label} inputs: price ${usd(i.avg_price)}; cost per sale ${usd(i.unit_cost)}; usual sales ${plain(i.baseline_daily_demand)} a day; rent ${usd(i.monthly_rent)} a month; wage ${usd(i.hourly_wage)} an hour; shift ${plain(i.shift_hours)} hours; one person serves ${i.capacity_per_worker} a shift; ads ${usd(i.daily_ad_spend)} a day.`,
      `${label} results: ${result(s)}; margin ${plain(s.gross_margin_pct)}%; break-even ${s.break_even_units === null ? 'can’t be reached at this price' : `${plain(s.break_even_units)} sales a day`}.`,
    )
    const asked = changesIn(question, i)
    const tries: Change[] = asked.length ? asked : [0.9, 1.1].map(x => ({ key: 'avg_price' as const, name: 'price', to: Math.round(i.avg_price * x * 100) / 100, how: x > 1 ? '10% higher' : '10% lower' })).filter(c => c.to >= LIMITS.avg_price[0] && c.to <= LIMITS.avg_price[1])
    const show = (c: Change) => FIELDS.find(f => f.key === c.key)!.money ? usd(c.to) : plain(c.to)
    for (const c of tries) lines.push(`${label} if only the ${c.name} were ${show(c)}${c.how ? ` (${c.how})` : ''}: ${result(simulate({ ...i, [c.key]: c.to }))}.`)
    if (asked.length > 1 && new Set(asked.map(c => c.key)).size === asked.length) lines.push(`${label} with all of those changes together: ${result(simulate({ ...i, ...Object.fromEntries(asked.map(c => [c.key, c.to])) }))}.`)
  }
  return lines.join('\n')
}
