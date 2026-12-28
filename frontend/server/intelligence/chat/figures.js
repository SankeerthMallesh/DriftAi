/**
 * Numbers in the advisor chat. A model may only repeat numbers that came from the person or from one
 * of Drift's own calculators; a line with any other number is taken out before the answer is shown.
 */
import { LIMITS } from '../../../src/fallbackEngine.ts'
import { inputLabel, isPluginId, pluginOf } from '../../../src/intelligence/chat/plugins.ts'

/** Names of the calculators' results. The server writes these itself and ignores any from the browser. */
export const RESULT_NAMES = Object.freeze({
  my_numbers: { net_daily_profit: ['Daily profit', 'money'], monthly_net_profit: ['Monthly profit', 'money'], demand: ['Sales a day', 'count'], gross_margin_pct: ['Gross margin', 'percent'], break_even_units: ['Break-even sales a day', 'count'], workers_needed: ['Workers needed', 'count'] },
  what_if: { net_daily_profit_after: ['Daily profit after the change', 'money'], net_daily_profit_before: ['Daily profit now', 'money'], net_daily_profit_change: ['Change in daily profit', 'money'], demand_before: ['Sales a day now', 'count'], demand_after: ['Sales a day after the change', 'count'] },
  best_price: { best_price: ['Best price found', 'money'], profit_at_best: ['Daily profit at that price', 'money'], profit_now: ['Daily profit now', 'money'] },
  ad_spend: { best_ad_spend: ['Best daily ad spend', 'money'], profit_at_best: ['Daily profit at that spend', 'money'], profit_now: ['Daily profit now', 'money'] },
  break_even: { break_even_units: ['Sales to break even', 'count'], kept_per_sale: ['Kept from each sale', 'money'] },
  add_up: { total: ['Total', 'money'] },
  compare: { difference: ['Difference', 'ratio'], percent_change: ['Change', 'percent'] },
})
const UNITS = ['money', 'count', 'percent', 'ratio', 'days']
const number = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12
const plain = v => v && typeof v === 'object' && !Array.isArray(v)
const knownInput = (tool, key) => Object.hasOwn(LIMITS, key) || /^amount_\d{1,2}$/.test(key) || pluginOf(tool).fields.some(f => f.key === key)

export function validTool(t) {
  return plain(t) && Object.keys(t).every(k => ['id', 'tool', 'origin', 'inputs', 'figures'].includes(k)) && typeof t.id === 'string' && /^[\w-]{1,64}$/.test(t.id)
    && isPluginId(t.tool) && ['auto', 'picked', 'asked'].includes(t.origin) && plain(t.inputs) && plain(t.figures)
    && Object.keys(t.inputs).length <= 12 && Object.entries(t.inputs).every(([k, v]) => number(v) && knownInput(t.tool, k))
    && Object.entries(t.figures).every(([k, v]) => number(v) && Object.hasOwn(RESULT_NAMES[t.tool], k))
}
/** A number the person confirmed from a photo. Its name came from the photo, so only plain words pass. */
export const validFigure = f => plain(f) && Object.keys(f).every(k => ['label', 'value', 'unit'].includes(k)) && typeof f.label === 'string' && /^[\p{L}\p{N} .,&'’()/%-]{1,40}$/u.test(f.label) && number(f.value) && UNITS.includes(f.unit)

const show = (v, unit) => {
  const n = (Math.round(Math.abs(v) * 100) / 100).toLocaleString('en-US', unit === 'money' ? { minimumFractionDigits: 2 } : {})
  return `${v < 0 ? '-' : ''}${unit === 'money' ? '$' : ''}${n}${unit === 'percent' ? '%' : unit === 'days' ? ' days' : ''}`
}
/** The figures written out for the model, or '' when there are none. */
export function figuresText(tools, confirmed) {
  const lines = tools.map(t => {
    const from = Object.entries(t.inputs).map(([k, v]) => `${inputLabel(t.tool, k)} ${show(v, 'ratio')}`).join(', ')
    const got = Object.entries(t.figures).map(([k, v]) => `${RESULT_NAMES[t.tool][k][0]} ${show(v, RESULT_NAMES[t.tool][k][1])}`).join('; ')
    return `- ${pluginOf(t.tool).name}${from ? ` (using ${from})` : ''}: ${got || 'no result'}`
  })
  if (confirmed.length) lines.push(`- Read from a photo and confirmed by the owner: ${confirmed.map(f => `${f.label} ${show(f.value, f.unit)}`).join('; ')}`)
  return lines.join('\n')
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/g
const normal = s => { const v = s.replace(/,/g, ''); return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v.replace(/^0+(?=\d)/, '') }

/** Every number the answer may use, in the ways a person would round it. */
export function allowedNumbers(userTexts, tools, confirmed) {
  const set = new Set()
  for (const t of userTexts) for (const m of t.match(NUMBER) ?? []) set.add(normal(m))
  const add = v => { for (const d of [0, 1, 2]) set.add(normal(Math.abs(v).toFixed(d))) }
  for (const t of tools) for (const v of [...Object.values(t.inputs), ...Object.values(t.figures)]) add(v)
  for (const f of confirmed) add(f.value)
  return set
}

const SUM = /(?:[$€£]\s?)?(\d[\d,]*(?:\.\d+)?)\s*(\+|-|−|–|×|x|\*|÷|\/)\s*(?:[$€£]\s?)?(\d[\d,]*(?:\.\d+)?)\s*(?:=|≈)\s*(?:about |roughly )?(?:[$€£]\s?)?(\d[\d,]*(?:\.\d+)?)/g
const WORK = { '+': (a, b) => a + b, '-': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => b === 0 ? NaN : a / b }
const SIGN = { '−': '-', '–': '-', x: '×', '*': '×', '/': '÷' }
/** A sum the answer writes out in full counts when both sides are known numbers and Drift gets the same result. */
export function learnSums(text, allowed) {
  const known = new Set(allowed), plainText = text.replace(/\*\*/g, '')
  for (let round = 0; round < 4; round++) {
    const before = known.size
    for (const [, a, op, b, c] of plainText.matchAll(SUM)) {
      if (!known.has(normal(a)) || !known.has(normal(b))) continue
      const exact = WORK[SIGN[op] ?? op](Number(a.replace(/,/g, '')), Number(b.replace(/,/g, '')))
      const said = Number(c.replace(/,/g, '')), places = (c.split('.')[1] ?? '').length
      if (!Number.isFinite(exact) || exact < 0 || Math.abs(Number(exact.toFixed(places)) - said) > 1e-9) continue
      known.add(normal(c))
      // 81.8 sales means 82: a part of a sale can't be sold.
      if (op === '÷' || op === '/') known.add(String(Math.ceil(exact - 1e-9)))
    }
    if (known.size === before) break
  }
  return known
}

/** How long to run a test or wait is advice, not a claim about the business. Money never passes here. */
const PERIOD = /(?<![$€£\d.,])\b(\d{1,2})(?=(?:\s*(?:-|–|to|or)\s*\d{1,2})?[\s-]*(?:minute|hour|day|week|month)s?\b)/gi

const LINE_MARK = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/
const sentences = line => line.split(/(?<=[.!?](?:\*\*|["”')])?)\s+(?=[\p{Lu}\p{N}*"“$])/u)
export const countSentences = text => text.split('\n').filter(l => l.trim()).reduce((n, l) => n + sentences(l.replace(LINE_MARK, '')).length, 0)

/** Takes out each sentence whose numbers can't be traced. Lists and paragraphs keep their shape. */
export function checkNumbers(text, allowed) {
  let removed = 0
  allowed = learnSums(text, allowed)
  const lines = text.split('\n').map(line => {
    if (!/\d/.test(line)) return line
    const mark = line.match(LINE_MARK)?.[0] ?? ''
    const parts = sentences(line.slice(mark.length))
    const kept = parts.filter(s => {
      const rest = s.replace(PERIOD, '').match(NUMBER) ?? []
      const ok = rest.every(n => allowed.has(normal(n)) || /^[1-9]$/.test(normal(n)) && !/[$€£%]/.test(s))
      if (!ok) removed++
      return ok
    })
    return kept.length ? mark + kept.join(' ') : null
  }).filter(l => l !== null)
  // Bold marks can be split by a removed sentence. An odd one out would show as a stray star.
  const out = lines.map(l => (l.match(/\*\*/g) ?? []).length % 2 ? l.replace(/\*\*/g, '') : l).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return { text: out, removed }
}
