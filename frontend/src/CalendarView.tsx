import {
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  CalendarDays,
  SlidersHorizontal,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useMemo, useRef, useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { CalendarCategory, CalendarEvent, CalendarEventInput } from './types.ts'
import { signed, usd } from './ui.tsx'
import { waiting } from './account.ts'
import './calendar.css'

export const CATEGORY_META: Record<CalendarCategory, { label: string; dot: string; badge: string }> = {
  revenue: { label: 'Revenue', dot: 'bg-good', badge: 'border-good/30 bg-good-bg text-good' },
  payroll: { label: 'Payroll', dot: 'bg-warn', badge: 'border-warn/30 bg-warn-bg text-warn' },
  rent: { label: 'Rent & Fixed', dot: 'bg-bad', badge: 'border-bad/30 bg-bad-bg text-bad' },
  supplier: { label: 'Suppliers', dot: 'bg-sky-400', badge: 'border-sky-400/30 bg-sky-400/10 text-sky-300' },
  marketing: { label: 'Marketing', dot: 'bg-brand-accent', badge: 'border-brand-accent/30 bg-brand-accent/10 text-brand-accent' },
  decision: { label: 'Decision Test', dot: 'bg-brand-terracotta', badge: 'border-brand-terracotta/30 bg-brand-terracotta/10 text-brand-terracotta' },
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function isoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

interface CalendarViewProps {
  events: CalendarEvent[]
  notice?: string | null
  onAdd: (input: CalendarEventInput) => void
  onUpdate: (id: string, input: CalendarEventInput) => void
  onDelete: (id: string) => void
  onBack: () => void
  /** Signed in on a site that can save to an account. */
  account?: boolean
  saving?: boolean
  onSave?: () => void
  onSignIn?: () => void
}

export default function CalendarView({ events, notice, onAdd, onUpdate, onDelete, onBack, account, saving, onSave, onSignIn }: CalendarViewProps) {
  const unsaved = account ? waiting(events).length : 0
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const tick = window.setInterval(() => setToday(new Date()), 60_000)
    return () => window.clearInterval(tick)
  }, [])
  const [cursor, setCursor] = useState(() => new Date())
  const [view, setView] = useState<'month' | 'agenda'>(()=>window.innerWidth<640?'agenda':'month')
  const [filter, setFilter] = useState<CalendarCategory | 'all'>('all')
  const [editing, setEditing] = useState<{ mode: 'new' | 'edit'; event?: CalendarEvent; date?: string } | null>(null)

  const [formTitle, setFormTitle] = useState('')
  const [formDate, setFormDate] = useState(isoDate(new Date()))
  const [formCategory, setFormCategory] = useState<CalendarCategory>('decision')
  const [formAmount, setFormAmount] = useState('0')
  const [formNotes, setFormNotes] = useState('')

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`
  const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const filtered = useMemo(
    () => events.filter(e => filter === 'all' || e.category === filter).sort((a, b) => a.date.localeCompare(b.date)),
    [events, filter],
  )

  const monthEvents = useMemo(
    () => filtered.filter(e => e.date.startsWith(monthPrefix)),
    [filtered, monthPrefix],
  )

  // Net cash-flow impact strip totals for the visible month
  const totals = useMemo(() => {
    let inflows = 0
    let outflows = 0
    for (const e of monthEvents) {
      if (e.id.startsWith('seed-') || e.source==='simulator'||e.source==='brief') continue
      if (e.amount > 0) inflows += Math.round(e.amount*100)
      else if (e.amount < 0) outflows += Math.round(e.amount*100)
    }
    return { inflows:inflows/100, outflows:outflows/100, net:(inflows+outflows)/100, count: monthEvents.filter(e => !e.id.startsWith('seed-')).length }
  }, [monthEvents])

  // Build 42-cell month grid
  const cells = useMemo(() => {
    const first = new Date(year, month, 1)
    const startOffset = first.getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const out: { date: string; day: number; inMonth: boolean }[] = []
    for (let i = 0; i < 42; i++) {
      const d = new Date(year, month, i - startOffset + 1)
      out.push({ date: isoDate(d), day: d.getDate(), inMonth: i >= startOffset && i < startOffset + daysInMonth })
    }
    return out
  }, [year, month])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const e of filtered) {
      const list = map.get(e.date) ?? []
      list.push(e)
      map.set(e.date, list)
    }
    return map
  }, [filtered])

  function openNew(date?: string) {
    setFormTitle('')
    setFormDate(date ?? isoDate(cursor))
    setFormCategory(filter === 'all' ? 'decision' : filter)
    setFormAmount('0')
    setFormNotes('')
    setEditing({ mode: 'new', date })
  }

  function openEdit(ev: CalendarEvent) {
    setFormTitle(ev.title)
    setFormDate(ev.date)
    setFormCategory(ev.category)
    setFormAmount(String(ev.amount))
    setFormNotes(ev.notes ?? '')
    setEditing({ mode: 'edit', event: ev })
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!formTitle.trim()) return
    const parsed = Number(formAmount)
    const input: CalendarEventInput = {
      title: formTitle.trim(),
      date: formDate,
      category: formCategory,
      amount: Number.isFinite(parsed) ? parsed : 0,
      notes: formNotes.trim(),
      source: editing?.event?.source ?? 'manual',
    }
    if (editing?.mode === 'edit' && editing.event) {
      onUpdate(editing.event.id, input)
    } else {
      onAdd(input)
    }
    setCursor(new Date(formDate + 'T12:00:00'))
    if (filter !== 'all' && filter !== formCategory) setFilter('all')
    closeEditor()
  }

  const modal = useRef<HTMLDialogElement>(null)
  useEffect(()=>{ if(editing && !modal.current?.open) modal.current?.showModal() },[editing])
  function closeEditor() {
    modal.current?.close()
    setEditing(null)
  }
  const todayIso = isoDate(today)
  const selected = isoDate(cursor)
  const dayEvents = eventsByDate.get(selected) ?? []
  const categories = Object.keys(CATEGORY_META) as CalendarCategory[]
  const monthGrid = useRef<HTMLDivElement>(null)
  function moveMonth(delta:number) {
    const target = new Date(year, month + delta, 1)
    setCursor(isoDate(target).slice(0,7) === todayIso.slice(0,7) ? today : target)
  }
  function moveDay(e: KeyboardEvent<HTMLButtonElement>) {
    const offsets: Record<string,number> = {
      ArrowUp:-7, ArrowDown:7, ArrowLeft:-1, ArrowRight:1, Home:-cursor.getDay(), End:6-cursor.getDay(),
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      openNew()
    } else if (Object.hasOwn(offsets,e.key)) {
      e.preventDefault()
      const date = new Date(year,month,cursor.getDate()+offsets[e.key])
      setCursor(date)
      requestAnimationFrame(()=>monthGrid.current?.querySelector<HTMLButtonElement>('[data-date="'+isoDate(date)+'"]')?.focus())
    }
  }

  const stats = [
    {label:'Scheduled inflows', amount:usd(totals.inflows), mark:ArrowDownLeft, color:'blue'},
    {label:'Scheduled outflows', amount:usd(totals.outflows), mark:ArrowUpRight, color:'pink'},
    {label:'Net monthly impact', amount:totals.net ? signed(totals.net,usd) : usd(0), mark:Wallet, color:'purple'},
    {label:'Events in '+cursor.toLocaleDateString('en-US', {month:'short'}), amount:totals.count, mark:CalendarDays, color:'amber'},
  ]
  function eventRow(ev:CalendarEvent) {
    const example = ev.id.startsWith('seed-')
    const cash = !example && ev.source !== 'brief' && ev.source !== 'simulator'
    const date = new Date(ev.date+'T12:00:00')
    return <article className="cal-row" key={ev.id}>
      <button className="cal-entry" type="button" onClick={()=>openEdit(ev)}>
        {view==='agenda' && <time dateTime={ev.date}>
          {date.toLocaleDateString('en-US',{weekday:'short'})}<b>{date.getDate()}</b>
        </time>}
        <span className="cal-info">
          <strong>{ev.title}</strong>
          <span><i aria-hidden data-cat={ev.category}/>{CATEGORY_META[ev.category]?.label ?? 'Other'}
            {example?' · Legacy example':ev.source==='brief'?' · Brief reminder':ev.source==='simulator'?' · Price test':''}
          </span>
          {ev.notes && <small>{ev.notes}</small>}
          <small>{ev.syncState==='confirmed'?ev.unsure?'May already be deleted from your account':'Saved to your account':account&&!example?'Not saved to your account yet':'On this device only'}</small>
        </span>
        <span className="cal-value">{!cash?'Excluded':ev.amount===0?'Milestone':signed(ev.amount,usd)}</span>
      </button>
      <button type="button" className="cal-trash" aria-label={'Delete '+ev.title} onClick={()=>onDelete(ev.id)}><Trash2 size={16}/></button>
    </article>
  }

  return <div className="drift-cal">
    <header>
      <div className="cal-frame">
        <button type="button" onClick={onBack}><ArrowLeft size={17}/> Workspace</button>
        <button type="button" className="cal-primary" onClick={()=>openNew()}><Plus size={18}/> Add Event</button>
      </div>
    </header>
    <main className="cal-frame">
      <div className="cal-intro">
        <div>
          <h1>Business Calendar</h1>
          <p>Plan cash flow and follow up on decisions. Entries are scheduled amounts in USD. {account?'They’re saved to your Drift account, stored with Cloudflare, until you delete them.':'They stay in this browser.'}</p>
        </div>
        <div className="cal-switch" role="group" aria-label="Calendar view">
          <button aria-pressed={view==='month'} onClick={()=>setView('month')}><CalendarIcon size={16}/>Month</button>
          <button aria-pressed={view==='agenda'} onClick={()=>setView('agenda')}><List size={17}/>Agenda</button>
        </div>
      </div>
      <div role="status" className="cal-notices">
        {(notice||unsaved>0||saving) && <p>{saving?'Saving to your account…':notice||`${unsaved} ${unsaved===1?'entry is':'entries are'} only on this device.`}
          {!saving && (onSignIn?<button type="button" onClick={onSignIn}>Sign in again</button>:unsaved>0&&<button type="button" onClick={onSave}>Save to my account</button>)}</p>}
        {monthEvents.some(e=>e.id.startsWith('seed-')) && <p>Legacy example events are excluded from event counts and cash totals.</p>}
        {monthEvents.some(e=>e.source==='brief'||e.source==='simulator') && <p>Tests and brief steps are excluded from cash totals. Add a separate event for scheduled cash.</p>}
      </div>
      <div className="cal-nav">
        <div className="cal-move">
          <button type="button" aria-label="Previous month" onClick={()=>moveMonth(-1)}><ChevronLeft size={19}/></button>
          <h2 aria-live="polite">{monthLabel}</h2>
          <button type="button" aria-label="Next month" onClick={()=>moveMonth(1)}><ChevronRight size={19}/></button>
          <button type="button" className="cal-today" onClick={()=>setCursor(new Date())}>Today</button>
        </div>
        <label className="cal-filter">
          <SlidersHorizontal size={15}/>
          <select aria-label="Filter totals and events by category" value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}>
            <option value="all">All categories</option>
            {categories.map(k=><option key={k} value={k}>{CATEGORY_META[k].label}</option>)}
          </select>
        </label>
      </div>
      <section aria-label="Monthly cash flow impact" className="cal-stats">
        {stats.map(({label,amount,mark:Icon,color})=><div key={label} data-color={color}>
          <span><Icon size={16}/>{label}</span><strong>{amount}</strong>
        </div>)}
      </section>
      {filter!=='all' && <p className="cal-hint">Totals and events filtered to {CATEGORY_META[filter].label}. <button onClick={()=>setFilter('all')}>Clear filter</button></p>}
      {view==='month'?<div className="cal-month">
        <section className="cal-sheet" aria-label="Month view">
          <div className="cal-month-grid" ref={monthGrid}>
            {WEEKDAYS.map(d=><span key={d}>{d}</span>)}
            {cells.map(cell=>{
              const list=eventsByDate.get(cell.date)??[]
              return <button type="button" key={cell.date} data-date={cell.date}
                aria-pressed={cell.date===selected} aria-current={cell.date===todayIso?'date':undefined}
                aria-label={cell.date+', '+list.length+' events'} aria-describedby="cal-key-help"
                data-outside={!cell.inMonth} tabIndex={cell.date===selected?0:-1}
                onKeyDown={moveDay} onClick={()=>setCursor(new Date(cell.date+'T12:00:00'))}>
                <b>{cell.day}</b>
                <span className="cal-markers">{list.slice(0,3).map(ev=><i key={ev.id} data-cat={ev.category}/>)}</span>
                {list.length>0 && <span className="cal-count">{list.length}</span>}
              </button>
            })}
          </div>
          <p id="cal-key-help">Select a day to see events.<span> Use arrow keys to move and Enter to add an event.</span></p>
        </section>
        <aside className="cal-sheet cal-day">
          <div className="cal-day-head">
            <h2 aria-live="polite">{selected===todayIso?'Today':cursor.toLocaleDateString('en-US',{weekday:'long'})}
              <span>{cursor.toLocaleDateString('en-US',{month:'long', day:'numeric'})}</span>
            </h2>
            <button type="button" aria-label={'Add event for '+selected} onClick={()=>openNew(selected)}><Plus size={19}/></button>
          </div>
          {!dayEvents.length ? <div className="cal-empty">
            <CalendarDays size={30}/>
            <strong>{filter==='all'?'No events on this day':'No matching events'}</strong>
            <button onClick={()=>openNew()}>Schedule an event</button>
          </div> : dayEvents.map(eventRow)}
        </aside>
      </div> : <section className="cal-sheet cal-agenda" aria-label="Monthly agenda">
        {monthEvents.length>0?monthEvents.map(eventRow):<div className="cal-empty">
          <CalendarDays size={34}/>
          <strong>{filter==='all'?'No events to show for '+monthLabel:'No matching events for '+monthLabel}</strong>
          <p>Add a cash flow or mark a decision with a zero-dollar milestone.</p>
          <button type="button" onClick={()=>openNew()}><Plus size={16}/> Add first event</button>
        </div>}
      </section>}
    </main>
    {editing && <dialog ref={modal} aria-label="Calendar event" onCancel={closeEditor} onClick={e=>{if(e.target===e.currentTarget)closeEditor()}}>
      <form onSubmit={handleSubmit}>
        <div className="cal-modal-head">
          <h2>{editing.mode==='edit'?'Edit event':'Schedule an event'}</h2>
          <button type="button" aria-label="Close modal" onClick={closeEditor}><X size={19}/></button>
        </div>
        <label>Title<input autoFocus required maxLength={200} pattern=".*\S.*" value={formTitle} onChange={e=>setFormTitle(e.target.value)} placeholder="e.g., Price test ($5.95)"/></label>
        <div className="cal-modal-pair">
          <label>Date<input required type="date" value={formDate} min="0001-01-01" max="9999-12-31" onChange={e=>setFormDate(e.target.value)}/></label>
          <label>Category<select value={formCategory} onChange={e=>setFormCategory(e.target.value as CalendarCategory)}>
            {categories.map(k=><option key={k} value={k}>{CATEGORY_META[k].label}</option>)}
          </select></label>
        </div>
        <label>Cash-flow amount (USD)<input required type="number" min="-10000000" max="10000000" step="0.01" aria-describedby="cal-amount-help" value={formAmount} onChange={e=>setFormAmount(e.target.value)}/></label>
        <p id="cal-amount-help">{editing.event && (editing.event.id.startsWith('seed-')||editing.event.source==='simulator'||editing.event.source==='brief') ?
          'This entry is excluded from totals. Add a separate event for cash.' : 'Enter a positive inflow, a negative outflow or 0 for a milestone.'}</p>
        <label>Notes<textarea rows={2} maxLength={2000} value={formNotes} onChange={e=>setFormNotes(e.target.value)} placeholder="Optional details or expected impact"/></label>
        <div className="cal-modal-actions">
          {editing.mode==='edit' && editing.event && <button type="button" className="cal-trash" onClick={()=>{onDelete(editing.event!.id);closeEditor()}}>Delete</button>}
          <button type="button" onClick={closeEditor}>Cancel</button>
          <button type="submit" className="cal-primary">{editing.mode==='edit'?'Save changes':'Add event'}</button>
        </div>
      </form>
    </dialog>}
  </div>
}
