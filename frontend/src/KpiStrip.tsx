import { AlertTriangle, Flame, Users, Wallet, ShoppingBag, Percent, Target, Route } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Metrics, Status } from './types.ts'
import { Pill, gapTone, gapUnclear, toneText, usd } from './ui.tsx'

export interface Flash { n: number; changed: Set<string> }

/** What each card shows, used to highlight only the cards a quick action really changed. */
export const cardValues = (m: Metrics): Record<string, string> => ({
  profit: `${m.net_daily_profit}`, volume: `${m.demand} ${m.workers_needed} ${m.worker_utilization}`, margin: `${m.gross_margin_pct}`, even: `${m.break_even_units ?? 'null'}`,
  gap: `${m.drift_gap} ${m.optimal_price}`,
})

export function KpiStrip({ m, flash }: { m: Metrics; flash: Flash }) {
  const belowCost = m.break_even_units === null || m.warnings.includes('price_below_unit_cost')
  const spare = m.break_even_units === null ? null : m.demand - m.break_even_units
  const tone = gapTone(m)
  const icons: Record<string,typeof Users> = {profit:Wallet,volume:ShoppingBag,margin:Percent,even:Target,gap:Route}
  const card = (id: string, label: string, value: string, below: ReactNode, color = '', wide = '') => {
    const Icon=icons[id]
    return (
    <div data-stat={id} key={flash.changed.has(id) ? `${id}-${flash.n}` : id} className={`workspace-kpi min-w-0 bg-panel ${wide} ${flash.changed.has(id) ? 'flash' : ''}`}>
      <p className="text-xs font-medium text-faint stat-heading">{label}<Icon size={16} aria-hidden/></p>
      <p className={`workspace-kpi-value num mt-2 font-semibold leading-tight ${color}`}>{value}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-faint">{below}</div>
    </div>
  )}
  return (
    <div className="@container">
      <div role="region" aria-label="Business metrics" tabIndex={0} className="workspace-kpi-grid grid grid-cols-2 gap-3 @min-[680px]:grid-cols-3 @min-[850px]:grid-cols-5">
        {card('profit', 'Net daily profit', usd(m.net_daily_profit), <span className="num">{usd(m.monthly_net_profit, 0)} a month</span>,
          m.net_daily_profit < 0 ? 'text-bad' : 'text-good', 'col-span-2 @min-[680px]:col-span-1')}
        {card('volume', 'Daily sales', m.demand.toLocaleString(), <>
          <span>{m.workers_needed} {m.workers_needed === 1 ? 'worker' : 'workers'}</span>
          <Pill tone={m.strain_warning ? 'alert' : m.worker_utilization > 0.8 ? 'watch' : 'good'}>{Math.round(m.worker_utilization * 100)}% busy{m.strain_warning ? ', too high' : ''}</Pill>
        </>)}
        {card('margin', 'Gross margin', `${m.gross_margin_pct.toFixed(1)}%`, 'before rent and wages', belowCost ? 'text-bad' : '')}
        {card(
          'even',
          'Break-even',
          belowCost ? 'N/A' : m.break_even_units!.toLocaleString(),
          belowCost
            ? 'no positive contribution per sale'
            : spare! >= 0
              ? `${spare!.toLocaleString()} sales to spare`
              : `${(-spare!).toLocaleString()} sales short`,
          belowCost ? 'text-bad' : '',
        )}
        {card('gap', 'Drift Gap', `${usd(m.drift_gap)}`, gapUnclear(m) ? 'no clear best price yet' : <span className="num">vs {usd(m.optimal_daily_profit)} at {usd(m.optimal_price)}</span>, toneText[tone])}
      </div>
    </div>
  )
}

export function Alerts({ m }: { m: Metrics }) {
  const items: [Status, typeof Users, string][] = []
  if (m.warnings.includes('price_below_unit_cost')) items.push(['alert', AlertTriangle, 'You are selling at or below what each sale costs you, so more sales will not help.'])
  if (m.warnings.includes('demand_projection_capped')) items.push(['alert', AlertTriangle, 'Extreme price or demand assumptions reach the 1,000,000 sales/day model limit. Adjust inputs before relying on the projection.'])
  if (m.strain_warning) items.push(['alert', Flame, 'Your team is over 90% busy. Expect slow service or burnout.'])
  if (m.hiring_cliff_warning) items.push(['watch', Users, 'About 5% more sales would mean adding another worker.'])
  return (
    <div aria-live="polite" className="contents">
      {items.map(([tone, Icon, text]) => (
        <p key={text} className={`flex items-start gap-2.5 rounded-2xl px-4 py-2.5 text-[13px] font-medium ${tone === 'alert' ? 'bg-bad-bg text-bad' : 'bg-warn-bg text-warn'}`}>
          <Icon size={16} aria-hidden className="mt-0.5 shrink-0" /> <span><strong className="font-bold">{tone === 'alert' ? 'Fix now:' : 'Watch:'}</strong> {text}</span>
        </p>
      ))}
    </div>
  )
}
