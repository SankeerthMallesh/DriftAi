import { useMemo, useState } from 'react'
import { TEMPLATES, outcome } from '../fallbackEngine'

const cafe = TEMPLATES[0].inputs
const LOW = 400, HIGH = 750, W = 640, H = 260
const money = (n: number) => (n < 0 ? '−$' : '$') + Math.abs(n).toFixed(2)
const at = (cents: number) => outcome({ ...cafe, avg_price: cents / 100 })

/** Drag a price, see the day change. The same arithmetic as the workspace, on the example café. */
export default function PricePlay() {
  const [cents, setCents] = useState(497)
  const days = useMemo(() => Array.from({ length: HIGH - LOW + 1 }, (_, i) => at(LOW + i)), [])
  const top = Math.ceil(Math.max(...days.map(d => d.net_daily_profit)) / 50) * 50
  const x = (c: number) => (c - LOW) / (HIGH - LOW) * W, y = (p: number) => H - Math.max(0, p) / top * H
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(LOW + i).toFixed(1)} ${y(d.net_daily_profit).toFixed(1)}`).join('')
  const now = days[cents - LOW], next = days[cents - LOW + 1]
  const less = next && next.workers < now.workers
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
  return <div className="play">
    <div className="play-now">
      <p className="play-big"><span>Profit a day</span><strong>{money(now.net_daily_profit)}</strong></p>
      <p><span>Price</span><strong>{money(cents / 100)}</strong></p>
      <p><span>Cups sold</span><strong>{now.demand}</strong></p>
      <p><span>On shift</span><strong>{people(now.workers)}</strong></p>
    </div>
    <div className="play-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="play-fade" x2="0" y2="1">{[[0, .26], [.19, .19], [.34, .14], [.47, .1], [.65, .05], [.8, .02], [1, 0]].map(([o, a]) => <stop key={o} offset={o} stopColor="var(--accent)" stopOpacity={a} />)}</linearGradient></defs>
        <path d={`${line}L${W} ${H}L0 ${H}Z`} fill="url(#play-fade)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className="play-pin" style={{ left: `${x(cents) / W * 100}%` }}><b style={{ top: `${y(now.net_daily_profit) / H * 100}%` }} /></i>
      <span className="play-top">${top} a day</span>
      <input type="range" id="play-price" min={LOW} max={HIGH} step={1} value={cents} onChange={e => setCents(Number(e.target.value))}
        aria-label="Price of a cup" aria-valuetext={`${money(cents / 100)}: ${money(now.net_daily_profit)} a day, ${now.demand} cups, ${people(now.workers)}`} />
    </div>
    <div className="play-ends"><span>{money(LOW / 100)}</span><span>Price of a cup</span><span>{money(HIGH / 100)}</span></div>
    <div className="play-tip" aria-live="polite">
      {less ? <><p>Add one cent and {people(next.workers)} can cover the day. That is {money(next.net_daily_profit - now.net_daily_profit)} more.</p><button type="button" className="btn small" onClick={() => setCents(cents + 1)}>Add one cent</button></>
        : cents === 498 ? <p>Three people can now serve everyone, so you pay for one shift less. Keep dragging to find the next drop.</p>
          : <><p>Each sharp jump is a shift you no longer need to pay for.</p><button type="button" className="btn small" onClick={() => setCents(497)}>Back to $4.97</button></>}
    </div>
  </div>
}
