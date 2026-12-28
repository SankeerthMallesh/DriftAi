/**
 * Small calculators inside the chat. They run in the browser with exact decimal arithmetic, use no
 * AI and no credits, and only put their result in the message box. The person decides whether to send it.
 */
import { compare, unitEconomics } from '../intelligence/advisors/tools.ts'
import { dec, mul, sub, usd } from '../intelligence/advisors/decimal.ts'

export interface PluginField { key: string; label: string; unit?: string }
export interface Plugin { id: string; name: string; about: string; fields: PluginField[]; run: (v: Record<string, string>) => string }

const money = (s: string) => s.replace(/[$,\s]/g, '')
const all = (v: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, money(x)])) as Record<string, string>
const line = (r: { figures: { label: string; value: string }[] }) => r.figures.map(f => `${f.label}: ${f.value}`).join('; ')

export const PLUGINS: Plugin[] = [
  {
    id: 'profit', name: 'Profit and break-even', about: 'What you keep, and how many sales cover your costs.',
    fields: [{ key: 'units', label: 'Sales' }, { key: 'price', label: 'Price each', unit: '$' }, { key: 'cost', label: 'Cost each', unit: '$' }, { key: 'fixed', label: 'Fixed costs', unit: '$' }],
    run: raw => {
      const v = all(raw)
      return `My numbers: ${v.units} sales at $${v.price}, $${v.cost} cost each, $${v.fixed} fixed costs. Drift’s calculator says: ${line(unitEconomics({ units: v.units, price: v.price, variableCostPerUnit: v.cost, fixedCost: v.fixed, source: 'user_supplied' }))}.`
    },
  },
  {
    id: 'compare', name: 'Compare two results', about: 'The difference between two numbers, in dollars and percent.',
    fields: [{ key: 'a', label: 'Before, or plan A', unit: '$' }, { key: 'b', label: 'After, or plan B', unit: '$' }],
    run: raw => {
      const v = all(raw)
      return `I’m comparing $${v.a} with $${v.b}. Drift’s calculator says: ${line(compare(v.a, v.b, '', 'user_supplied'))}.`
    },
  },
  {
    id: 'discount', name: 'Discount check', about: 'What a sale price really leaves you.',
    fields: [{ key: 'price', label: 'Normal price', unit: '$' }, { key: 'cost', label: 'Cost each', unit: '$' }, { key: 'off', label: 'Discount', unit: '%' }],
    run: raw => {
      const v = all(raw)
      const off = dec(v.off)
      const price = dec(v.price), cost = dec(v.cost)
      if (off < 0n || off >= dec('100') || price <= 0n || cost < 0n) throw new Error('range')
      const sale = mul(price, mul(sub(dec('100'), off), dec('0.01')))
      const before = sub(price, cost), after = sub(sale, cost)
      const more = after > 0n && before > 0n ? ` To make the same profit you’d need about ${(Number(before) / Number(after)).toFixed(2)} times as many sales.` : after <= 0n ? ' At that price each sale makes no profit.' : ''
      return `I’m thinking of ${v.off}% off a $${v.price} item that costs me $${v.cost}. Drift’s calculator says: sale price ${usd(sale)}, and I’d keep ${usd(after)} instead of ${usd(before)} on each sale.${more}`
    },
  },
]

/** The text for the message box, or null when a number is missing or can't be used. */
export function runPlugin(p: Plugin, values: Record<string, string>): string | null {
  if (p.fields.some(f => !/^\d{1,9}(\.\d{1,4})?$/.test(money(values[f.key] ?? '')))) return null
  try {
    return p.run(values)
  } catch {
    return null
  }
}
