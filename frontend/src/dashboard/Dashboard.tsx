import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowUpRight, Building2, CalendarDays, Check as Tick, ChevronLeft, ChevronRight, CircleDashed, Eye, FileUp, Languages, LayoutList, MapPin, MessageCircleQuestion, MousePointerClick, Phone, Plus, Search, ShieldCheck, Smartphone, Tag, Type } from 'lucide-react'
import type { AppView, CalendarEvent } from '../types'
import { projectScope } from '../intelligence/site/manualProject.ts'
import { dayOf, readDays } from './days.ts'
import { bubbles, curve, landDots, ticks } from './draw.ts'
import { onOpenSite } from './openSite.ts'
import { byGroup, GROUPS, machineScore, readingSeconds, scoreOf, shareOf, visitorScore, type Check, type Group } from './report.ts'
import { loadSites, siteFromHtml, type Site } from './source.ts'
import './dashboard.css'

const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`
const FROM = { tab: 'Open in this tab', browser: 'Saved in this browser', project: 'Drift Intelligence', file: 'Your file' } as const
const ICON: Record<Group, typeof Search> = { Search, Reading: Type, Offer: Tag, Contact: Phone, Trust: ShieldCheck, Access: Eye, Phones: Smartphone }
const SPECIAL: Record<string, typeof Search> = { place: MapPin, first: MousePointerClick, answers: MessageCircleQuestion, lang: Languages, contact: LayoutList, about: Building2 }
const TONE: Record<Group, 'lilac' | 'yellow' | 'green' | 'sky'> = { Search: 'lilac', Reading: 'yellow', Offer: 'green', Contact: 'sky', Trust: 'lilac', Access: 'yellow', Phones: 'green' }

function Pills<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return <div className="wd-pills" role="group" aria-label={label} style={{ '--at': options.findIndex(o => o[0] === value), '--of': options.length } as CSSProperties}>
    {options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{t}</button>)}
  </div>
}
const Delta = ({ by, of }: { by: number | null; of: string }) => by === null ? null : <span className="wd-delta" data-dir={by > 0 ? 'up' : by < 0 ? 'down' : 'same'}>{by !== 0 && <ArrowUpRight size={14} aria-hidden/>}{by === 0 ? 'No change' : `${Math.abs(by)}${of}`}<span className="sr-only">{by > 0 ? ' more than' : by < 0 ? ' less than' : ' since'} the version before</span></span>
const Table = ({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) => <table className="sr-only"><caption>{caption}</caption><thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, k) => k ? <td key={k}>{c}</td> : <th key={k} scope="row">{c}</th>)}</tr>)}</tbody></table>

interface Series { name: string; tone: 'lilac' | 'yellow'; values: number[]; read: (v: number) => string }
/** Two smooth lines on one scale. The slider on top of the plot is what you point at, drag or move with the arrow keys. */
function Lines({ labels, series, max, label }: { labels: string[]; series: [Series, Series]; max?: number; label: string }) {
  const [at, setAt] = useState(labels.length - 1), box = useRef<HTMLDivElement>(null), [w, setW] = useState(520), gid = useId().replace(/\W/g, '')
  const n = Math.min(at, labels.length - 1)
  useEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(([x]) => setW(Math.max(240, Math.round(x.contentRect.width)))); o.observe(e); return () => o.disconnect() }, [])
  useEffect(() => setAt(labels.length - 1), [labels.length, label])
  const H = 222, L = 34, R = 10, T = 40, B = 30, scale = max ? [0, 25, 50, 75, 100] : ticks(Math.max(...series.flatMap(s => s.values), 4)), top = scale[scale.length - 1]
  const x = (i: number) => L + (labels.length === 1 ? (w - L - R) / 2 : i * (w - L - R) / (labels.length - 1)), y = (v: number) => H - B - v / top * (H - B - T)
  const pts = series.map(s => s.values.map((v, i) => ({ x: x(i), y: y(v) })))
  const flat = (p: { x: number; y: number }[]) => p.length === 1 ? [{ x: L, y: p[0].y }, { x: w - R, y: p[0].y }] : p
  const every = Math.ceil(labels.length / Math.max(3, Math.floor(w / 62))), tip = Math.min(Math.max(x(n), L + 96), w - R - 96)
  return <div className="wd-lines" ref={box}>
    <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} aria-hidden="true">
      <defs>
        <pattern id={gid + 'h'} width="4" height="8" patternUnits="userSpaceOnUse"><path d="M1 0V8" stroke="var(--lilac)" strokeWidth="1" opacity=".5"/></pattern>
        <linearGradient id={gid + 'f'} x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#fff" stopOpacity=".12"/></linearGradient>
        <mask id={gid + 'm'}><rect width={w} height={H} fill={`url(#${gid}f)`}/></mask>
        <filter id={gid + 'g'} x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="7"/></filter>
      </defs>
      {scale.map(v => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} className="wd-grid"/><text x={0} y={y(v) + 4}>{v}</text></g>)}
      <path d={`${curve(flat(pts[0]))}L${flat(pts[0]).at(-1)!.x},${H - B}L${flat(pts[0])[0].x},${H - B}Z`} fill={`url(#${gid}h)`} mask={`url(#${gid}m)`}/>
      <path d={curve(flat(pts[0]))} className="wd-glow" filter={`url(#${gid}g)`}/>
      <path key={'y' + label} pathLength={1} d={curve(flat(pts[1]))} className="wd-curve" data-tone="yellow"/>
      <path key={'l' + label} pathLength={1} d={curve(flat(pts[0]))} className="wd-curve" data-tone="lilac"/>
      <line x1={x(n)} x2={x(n)} y1={T - 12} y2={H - B} className="wd-now"/>
      <circle cx={x(n)} cy={pts[1][n].y} r="4" fill="var(--yellow)"/><circle cx={x(n)} cy={pts[0][n].y} r="8" fill="var(--lilac)" opacity=".35"/><circle cx={x(n)} cy={pts[0][n].y} r="4.5" fill="#fff"/>
      {labels.map((t, i) => (i % every === 0 && i !== n && Math.abs(x(i) - x(n)) > 26) && <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{t}</text>)}
      <g className="wd-tick"><rect x={x(n) - 17} y={H - 25} width="34" height="24" rx="12"/><text x={x(n)} y={H - 9} textAnchor="middle">{labels[n]}</text></g>
    </svg>
    <div className="wd-tips" style={{ transform: `translateX(${tip}px)` }} aria-hidden="true"><div>{series.map(s => <span key={s.name} data-tone={s.tone}>{s.read(s.values[n])}</span>)}</div></div>
    <input type="range" min={0} max={labels.length - 1} step={1} value={n} disabled={labels.length < 2} aria-label={label} aria-valuetext={`${labels[n]}: ${series.map(s => `${s.name} ${s.read(s.values[n])}`).join(', ')}`} onChange={e => setAt(Number(e.target.value))}/>
    <Table caption={label} head={['', ...series.map(s => s.name)]} rows={labels.map((l, i) => [l, ...series.map(s => s.read(s.values[i]))])}/>
  </div>
}

const MONTH = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
function Month({ saves, events, now, onOpen, openLabel }: { saves: Record<string, number>; events: CalendarEvent[]; now: Date; onOpen: () => void; openLabel: string }) {
  const [shift, setShift] = useState(0), first = new Date(now.getFullYear(), now.getMonth() + shift, 1), days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const planned = useMemo(() => new Map(events.filter(e => !e.id.startsWith('seed-')).map(e => [e.date, e.title])), [events])
  const cells = Array.from({ length: 35 }, (_, n) => new Date(first.getFullYear(), first.getMonth(), n + 1)), own = cells.slice(0, days).filter(d => saves[dayOf(d)])
  const total = own.reduce((n, d) => n + saves[dayOf(d)], 0)
  return <section className="wd-card wd-month" aria-labelledby="wd-month">
    <div className="wd-head"><div className="wd-pick"><button type="button" aria-label="Month before" onClick={() => setShift(s => s - 1)}><ChevronLeft size={16} aria-hidden/></button><h2 id="wd-month" aria-live="polite">{MONTH(first)}</h2><button type="button" aria-label="Month after" onClick={() => setShift(s => s + 1)}><ChevronRight size={16} aria-hidden/></button></div>
      <button type="button" className="wd-round" aria-label={openLabel} title={openLabel} onClick={onOpen}><CalendarDays size={17} aria-hidden/></button></div>
    <ol className="wd-days">{cells.map((d, n) => { const key = dayOf(d), inside = n < days, s = inside ? saves[key] ?? 0 : 0, p = inside ? planned.get(key) : undefined
      return <li key={n} data-out={!inside || undefined} data-on={s > 0 || undefined} data-today={key === dayOf(now) || undefined} title={[s ? many(s, 'save') : '', p].filter(Boolean).join(' · ') || undefined}>{d.getDate()}{p && <i/>}{(s > 0 || p) && <span className="sr-only">{s ? `, ${many(s, 'save')}` : ''}{p ? `, planned: ${p}` : ''}</span>}</li> })}</ol>
    <div className="wd-sum"><strong>{total.toLocaleString('en-US')}</strong><span>{total === 1 ? 'save' : 'saves'} of your website<br/>{own.length ? `on ${many(own.length, 'day')}` : 'this month'}</span></div>
  </section>
}

const NONE = [{ id: 'visits', name: 'Website visits', why: 'Drift doesn’t put sites online yet' }, { id: 'search', name: 'Search clicks', why: 'No search account can be linked yet' }, { id: 'sales', name: 'Sales', why: 'No shop or till can be linked yet' }, { id: 'reviews', name: 'Reviews', why: 'No review site can be linked yet' }]
const LAND = landDots()

function Empty({ title, children, act }: { title: string; children: ReactNode; act?: ReactNode }) { return <div className="wd-empty"><strong>{title}</strong><p>{children}</p>{act}</div> }

export interface DashboardProps { subject: string | null; events?: CalendarEvent[]; now?: Date; onNavigate: (v: AppView) => void; file: File | null; onFile: (f: File | null) => void }
export default function Dashboard({ subject, events = [], now = new Date(), onNavigate, file, onFile }: DashboardProps) {
  const [sites, setSites] = useState<Site[] | null>(null), [problem, setProblem] = useState(''), [mine, setMine] = useState<Site | null>(null)
  const [pick, setPick] = useState(''), [saves, setSaves] = useState<Record<string, number>>({}), [view, setView] = useState<'sections' | 'versions'>('sections')
  const [group, setGroup] = useState<Group | null>(null), [list, setList] = useState<'fix' | 'done'>('fix'), upload = useRef<HTMLInputElement>(null)
  const refresh = useCallback(async () => { const r = await loadSites(subject); setSites(r.sites); setProblem(r.problem); setSaves(readDays(await projectScope(subject))) }, [subject])
  useEffect(() => { void refresh().catch(() => { setSites([]); setProblem('Drift could not read your saved pages.') }); const again = () => void refresh().catch(() => {}); addEventListener('focus', again); const off = onOpenSite(again); return () => { removeEventListener('focus', again); off() } }, [refresh])
  useEffect(() => { if (!file) return; let live = true
    void (async () => {
      if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') return setProblem('Choose an HTML file. That is what Export gives you.')
      if (file.size > 5_000_000) return setProblem('That file is over 5 MB.')
      try { const s = siteFromHtml(await file.text(), file.name); if (!live) return; if (!s.versions[0].page.parts.length) return setProblem('That file has no words to read.'); setMine(s); setPick('file'); setView('sections'); setProblem('') } catch { if (live) setProblem('That file could not be read.') }
    })(); return () => { live = false } }, [file])

  const all = [...(sites ?? []), ...(mine ? [mine] : [])], site = all.find(s => s.id === pick) ?? all[0] ?? null
  const v = site?.versions[site.now] ?? null, before = site && site.now > 0 ? site.versions[site.now - 1] : null
  const checks = v?.checks ?? [], score = scoreOf(checks), words = v ? v.page.parts.reduce((n, p) => n + p.main + p.list, 0) : 0, wordsBefore = before ? before.page.parts.reduce((n, p) => n + p.main + p.list, 0) : 0
  const groups = byGroup(checks), worst = groups.reduce((a, b) => (b.open > a.open ? b : a), groups[0]), chosen = groups.find(g => g.group === group) ?? worst, tallest = Math.max(1, ...groups.map(g => g.passed + g.open))
  const shares = v ? shareOf(v.page) : [], rings = bubbles(shares.map(s => s.percent)), rows = checks.filter(c => (list === 'fix' ? c.ok === false : c.ok === true)), show = view === 'versions' && (site?.versions.length ?? 0) > 1 ? 'versions' : 'sections'
  const seconds = v ? readingSeconds(v.page) : 0, building = () => onNavigate('simulator')
  const pickFile = <button type="button" className="wd-soft" onClick={() => upload.current?.click()}><FileUp size={16} aria-hidden/>Open an HTML file</button>
  const dated = useMemo(() => { const own = { ...saves }; for (const s of sites ?? []) if (s.from === 'project') for (const x of s.versions) if (x.at) { const k = dayOf(new Date(x.at)); own[k] = (own[k] ?? 0) + 1 } return own }, [saves, sites])

  return <div className="wd" aria-busy={sites === null}>
    <input ref={upload} type="file" accept=".html,.htm,text/html" className="sr-only" tabIndex={-1} aria-label="Open an HTML file" onChange={e => { onFile(e.target.files?.[0] ?? null); e.target.value = '' }}/>
    {problem && <p className="wd-note" role="status">{problem}</p>}
    <div className="wd-pair">
      <section className="wd-card wd-growth" aria-labelledby="wd-growth">
        <div className="wd-head"><h1 id="wd-growth" tabIndex={-1}>{site ? <span className="wd-site">{all.length > 1 ? <select aria-label="Website" value={site.id} onChange={e => setPick(e.target.value)}>{all.map(s => <option key={s.id} value={s.id}>{s.name} · {FROM[s.from]}</option>)}</select> : site.name}</span> : 'Your website'}</h1>
          {site && <Pills label="Chart" value={show} options={[['sections', 'Sections'], ['versions', 'Versions']]} onPick={setView}/>}</div>
        {v && site ? <>
          <div className="wd-big"><div><p><strong>{score.percent}</strong><Delta by={before ? score.percent - scoreOf(before.checks).percent : null} of=" points"/></p><span>{score.passed} of {score.judged} checks passed</span></div>
            <div><p><strong>{words.toLocaleString('en-US')}</strong><Delta by={before ? words - wordsBefore : null} of=" words"/></p><span>words, {seconds < 60 ? `${seconds} seconds` : many(Math.round(seconds / 60), 'minute')} to read</span></div></div>
          {show === 'versions' ? <Lines label="Checks passed in each version" max={100} labels={site.versions.map(x => x.label)} series={[{ name: 'What visitors need', tone: 'lilac', values: site.versions.map(x => visitorScore(x.checks).percent), read: n => `${n}%` }, { name: 'What search engines and phones need', tone: 'yellow', values: site.versions.map(x => machineScore(x.checks).percent), read: n => `${n}%` }]}/>
            : <Lines label="Words in each section, top to bottom" labels={v.page.parts.map((_, n) => String(n + 1))} series={[{ name: 'Main text', tone: 'lilac', values: v.page.parts.map(p => p.main), read: n => many(n, 'word') }, { name: 'Lists and cards', tone: 'yellow', values: v.page.parts.map(p => p.list), read: n => many(n, 'word') }]}/>}
          <p className="wd-legend">{show === 'versions' ? <><span data-tone="lilac">What visitors need</span><span data-tone="yellow">Search engines and phones</span></> : <><span data-tone="lilac">Main text</span><span data-tone="yellow">Lists and cards</span></>}
            {view === 'versions' && show === 'sections' && <em role="status">There is one version so far. Edit and save to see it change.</em>}</p>
        </> : sites === null ? <div className="wd-wait" role="status">Reading your saved pages…</div>
          : <Empty title="No website to read yet" act={<div className="wd-acts"><button type="button" className="wd-main" onClick={building}><Plus size={16} aria-hidden/>Build a website</button>{pickFile}</div>}>Build one here, or open a page you already have. Drift reads it on this device and fills in the rest of this screen by itself.</Empty>}
      </section>
      <Month saves={dated} events={events} now={now} openLabel={subject ? 'Open the calendar' : 'Sign in to plan on a calendar'} onOpen={() => onNavigate(subject ? 'calendar' : 'signin')}/>
    </div>

    <section className="wd-card wd-checks" aria-labelledby="wd-checks">
      <div className="wd-head"><h2 id="wd-checks">Checks</h2><button type="button" className="wd-round" aria-label="Open an HTML file" title="Open an HTML file" onClick={() => upload.current?.click()}><FileUp size={17} aria-hidden/></button></div>
      <div className="wd-big"><div><p><strong>{v ? score.judged : '0'}</strong></p><span>{v ? 'checks on this version' : 'checks run so far'}</span></div>
        <dl className="wd-tiles"><div data-tone="lilac"><dt><Tick size={15} aria-hidden/>Passed</dt><dd>{score.passed}</dd></div><div data-tone="yellow"><dt><CircleDashed size={15} aria-hidden/>To fix</dt><dd>{score.judged - score.passed}</dd></div></dl></div>
      <div className="wd-bars" role="group" aria-label="Checks by topic">{(v ? groups : GROUPS.map(g => ({ group: g, passed: 0, open: 0 }))).map(g => { const on = !!v && g.group === chosen.group
        return <button type="button" key={g.group} aria-pressed={on} disabled={!v} onClick={() => setGroup(g.group)}><span className="wd-bar" aria-hidden="true">
          <i data-part="passed" style={{ height: `${Math.max(g.passed / tallest * 100, v ? 12 : 34)}%` }}><b>{on ? g.passed : ''}</b></i><i data-part="open" style={{ height: `${Math.max(g.open / tallest * 100, v ? 12 : 20)}%` }}><b>{on ? g.open : ''}</b></i></span>
          <small>{g.group}</small><span className="sr-only">{g.passed} passed, {g.open} to fix</span></button> })}</div>
      {v && <p className="wd-say" aria-live="polite">{chosen.open ? checks.find(c => c.group === chosen.group && c.ok === false)!.fix : `Everything about ${chosen.group.toLowerCase()} passed.`}</p>}
    </section>

    <section className="wd-card wd-next" aria-labelledby="wd-next">
      <div className="wd-head"><h2 id="wd-next">{list === 'fix' ? 'Fix next' : 'Done well'}</h2>{v && <Pills label="Show" value={list} options={[['fix', 'To fix'], ['done', 'Passed']]} onPick={setList}/>}</div>
      {!v ? <Empty title="Nothing to fix yet">Your list appears once there is a page to read.</Empty> : rows.length ? <ul className="wd-list" tabIndex={0} aria-label={list === 'fix' ? 'Things to fix' : 'Checks passed'}>{rows.map((c: Check) => { const Icon = SPECIAL[c.id] ?? ICON[c.group]
        return <li key={c.id}><span className="wd-thumb" data-tone={TONE[c.group]}><Icon size={20} strokeWidth={1.7} aria-hidden/></span><div><strong>{c.name}</strong><p>{c.ok ? c.say : c.fix}</p><em data-tone={TONE[c.group]}>{c.group}</em></div></li> })}</ul>
        : <Empty title={list === 'fix' ? 'Nothing left to fix' : 'Nothing passed yet'}>{list === 'fix' ? 'Every check that applies to this page passed.' : 'Start with the first thing under To fix.'}</Empty>}
      {v && site?.from !== 'file' && <button type="button" className="wd-soft wd-foot" onClick={building}>Open the builder<ArrowUpRight size={16} aria-hidden/></button>}
    </section>

    <section className="wd-card wd-share" aria-labelledby="wd-share">
      <div className="wd-head"><h2 id="wd-share">What it talks about</h2></div>
      {shares.length ? <><svg viewBox="0 0 250 214" role="img" aria-label={shares.map(s => `${s.name} ${s.percent}%`).join(', ')}><defs><pattern id="wd-stripe" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="7" height="7" fill="var(--yellow)"/><path d="M0 0H7" stroke="#0002" strokeWidth="2"/></pattern></defs>
        {rings.map((b, n) => { const s = shares[n], fits = b.r > 34; return <g key={s.name} className="wd-bubble" style={{ '--n': n } as CSSProperties}><circle cx={b.x} cy={b.y} r={b.r} fill={['var(--lilac)', 'url(#wd-stripe)', 'var(--sky)', 'var(--green)'][n]}/><text x={b.x} y={b.y + (fits ? 2 : 4)} fontSize={Math.max(11, Math.min(34, b.r * .5))}>{s.percent}%</text>{fits && <text x={b.x} y={b.y + 18} fontSize="10.5" className="wd-of">{s.name}</text>}</g> })}</svg>
        <ul className="wd-legend">{shares.map((s, n) => <li key={s.name} data-tone={['lilac', 'yellow', 'sky', 'green'][n]}>{s.name}<b>{s.words.toLocaleString('en-US')} words</b></li>)}</ul></>
        : <Empty title="No words to compare">You will see how much of the page goes to each topic.</Empty>}
    </section>

    <div className="wd-pair wd-visits">
      <section className="wd-card" aria-labelledby="wd-visits"><div className="wd-head"><h2 id="wd-visits">Visitors</h2></div>
        <div className="wd-map"><svg viewBox="0 0 100 46" aria-hidden="true">{LAND.map((d, n) => <circle key={n} cx={d.x} cy={d.y * .46} r=".36"/>)}</svg><p><strong>Nobody is being counted</strong>Your site isn’t online through Drift, so there are no visitors to show. This map stays grey until there are.</p></div></section>
      <section className="wd-card wd-feeds" aria-labelledby="wd-feeds"><div className="wd-head"><div className="wd-big"><div><p><strong>0</strong></p><span id="wd-feeds">outside sources connected</span></div></div><button type="button" className="wd-round" aria-label="Open connections" title="Open connections" onClick={() => onNavigate('connections')}><ArrowUpRight size={18} aria-hidden/></button></div>
        <ul>{NONE.map(s => <li key={s.id}><CircleDashed size={17} aria-hidden/><div>{s.name}<small>{s.why}</small></div></li>)}</ul></section>
    </div>
  </div>
}
