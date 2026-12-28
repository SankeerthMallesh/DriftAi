import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import BotAvatar from '../BotAvatar'
import { BOTS } from '../fallbackBots'
import { TEMPLATES, outcome } from '../fallbackEngine'

const cafe = TEMPLATES[0].inputs
const LOW = 400, HIGH = 750, W = 1000, H = 300
const money = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toFixed(2)
const at = (cents: number) => outcome({ ...cafe, avg_price: cents / 100 })
const STAFF = (['ops_bot', 'finance_bot', 'cx_bot', 'analyst_bot', 'risk_bot'] as const).map(id => BOTS.find(b => b.bot_id === id)!)

/** Drag a price, see the day change. The same arithmetic as the workspace, on the example café. */
export default function PricePlay({ title, children }: { title: string; children: ReactNode }) {
  const [cents, setCents] = useState(497)
  const days = useMemo(() => Array.from({ length: HIGH - LOW + 1 }, (_, i) => at(LOW + i)), [])
  const top = Math.ceil(Math.max(...days.map(d => d.net_daily_profit)) / 50) * 50
  const x = (c: number) => (c - LOW) / (HIGH - LOW) * W, y = (p: number) => H - Math.max(0, p) / top * H
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(LOW + i).toFixed(1)} ${y(d.net_daily_profit).toFixed(1)}`).join('')
  const now = days[cents - LOW], next = days[cents - LOW + 1]
  const less = next && next.workers < now.workers
  // Pressing the button counts the profit up, because that jump is the whole point. Dragging and the keyboard stay instant.
  const figure = useRef<HTMLElement>(null), from = useRef<number | null>(null), profit = now.net_daily_profit
  const press = (to: number, detail: number) => { from.current = detail && !matchMedia('(prefers-reduced-motion:reduce)').matches ? profit : null; setCents(to) }
  useLayoutEffect(() => {
    const el = figure.current!, start = from.current
    from.current = null
    if (start === null) { el.textContent = money(profit); return }
    let id = 0, first = 0
    const step = (at: number) => {
      first ||= at
      const f = Math.min(1, (at - first) / 600)
      el.textContent = money(profit - (profit - start) * (1 - f) ** 4)
      if (f < 1) id = requestAnimationFrame(step)
    }
    el.textContent = money(start); id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [profit])
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
  return <>
    <div className="part play">
      <div className="play-say">
        <h2>{title}</h2>
        <div className="play-tip" aria-live="polite">
          {/* One button all along, so the keyboard never loses its place. */}
          <p>{less ? `Add one cent and ${people(next.workers)} can cover the day. That is ${money(next.net_daily_profit - now.net_daily_profit)} more.`
            : cents === 498 ? 'Someone goes home. Three people can now serve everyone, so you pay for one shift less. Drag to find the next drop.'
              : 'Each sharp jump is a shift you no longer need to pay for.'}</p>
          <button type="button" className="btn" data-pull onClick={e => press(less ? cents + 1 : 497, e.detail)}>{less ? 'Add one cent' : 'Back to $4.97'}</button>
        </div>
      </div>
      <div className="play-now">
        <p className="play-big"><span>Profit a day</span><strong ref={figure}>{money(profit)}</strong></p>
        <div className="play-staff" role="img" aria-label={`${people(now.workers)} on shift`}>{STAFF.map((b, i) => <span key={b.bot_id} data-on={i < now.workers}><BotAvatar bot={b} size={72} /></span>)}</div>
        <p className="play-line"><span>{money(cents / 100)} a cup</span><span>{now.demand} cups sold</span><span>{people(now.workers)} on shift</span></p>
      </div>
    </div>
    <div className="play-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="play-fade" x2="0" y2="1">{[[0, .42], [.19, .31], [.34, .23], [.47, .16], [.65, .08], [.8, .03], [1, 0]].map(([o, a]) => <stop key={o} offset={o} stopColor="var(--accent)" stopOpacity={a} />)}</linearGradient></defs>
        <path d={`${line}L${W} ${H}L0 ${H}Z`} fill="url(#play-fade)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className="play-pin" style={{ left: `${x(cents) / W * 100}%` }}><b style={{ top: `${y(now.net_daily_profit) / H * 100}%` }} /><em data-side={cents > 680 ? 'left' : 'right'}>{money(cents / 100)}</em></i>
      <input type="range" id="play-price" min={LOW} max={HIGH} step={1} value={cents} onChange={e => setCents(Number(e.target.value))}
        aria-label="Price of a cup" aria-valuetext={`${money(cents / 100)}: ${money(now.net_daily_profit)} a day, ${now.demand} cups, ${people(now.workers)}`} />
    </div>
    <div className="part play-foot"><div className="play-ends"><span>{money(LOW / 100)}</span><span>Drag to change the price of a cup</span><span>{money(HIGH / 100)}</span></div>{children}</div>
  </>
}
