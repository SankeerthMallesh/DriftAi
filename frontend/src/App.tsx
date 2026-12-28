import Appearance from "./Appearance"
import FlightDeck from "./FlightDeck"
import { CalendarDays, MessageCircle, ArrowRight, ArrowUp, ChartSpline, FilePenLine, Users } from 'lucide-react'
import { Sky } from './Sky'
import Onboarding from './Onboarding.tsx'
import { Ellipsis, CalendarPlus, ChevronLeft, Menu, RotateCcw, SlidersHorizontal, SquarePen, X } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as api from './api.ts'
import BotBoardDock, { BotSelector, type Entry, type ReplyBasis } from './BotBoardDock.tsx'
import BusinessPanel from './BusinessPanel.tsx'
import BusinessPicker from './BusinessPicker'
import Composer from './Composer.tsx'
import { lastBasis } from './supplied'
import {measuredReturns, resolveFollowUp, recentTurns} from './conversation.ts'
import CompareStrip from './CompareStrip.tsx'
import { fetchAiStatus, type AiStatus } from './intelligence/workersAi.ts'
import type { Brief } from './DecisionBriefModal.tsx'
import ErrorBoundary from './ErrorBoundary.tsx'
import { BOTS } from './fallbackBots.ts'
import * as engine from './fallbackEngine.ts'
import { Alerts, KpiStrip, cardValues, type Flash } from './KpiStrip.tsx'
import LandingPage from './LandingPage.tsx'
import { MoneyFlow, SalesSwing } from './MoneyCharts.tsx'
import { isAboutNotes, linesOf, runRecipe, searchNotes, NOTE_TEMPLATES, RECIPES, type Note, type NotesReply, type RecipeId } from './notes.ts'
import Sidebar from './Sidebar.tsx'
import AdvisorPicker from './chat/AdvisorPicker.tsx'
import { keeping, type ChatLine as PastChat } from './chat/history.ts'
import { begin, forget, lastOpen, linesOf as chatLines, setLastOpen } from './chat/open.ts'
import { filled, type Numbers } from './chat/numbers.ts'
import { useHistory } from './chat/useHistory.ts'
import SimulationChart from './SimulationChart.tsx'
import type {
  AppView,
  BotId,
  BusinessType,
  CalendarEvent,
  CalendarEventInput,
  ChatReply,
  Comparison,
  Inputs,
  Memo,
  PlanKey,
  Plans,
  QuickAction,
  Simulation,
  Template,
} from './types.ts'
import { usd } from './ui.tsx'

// Lazy-loaded routes & modals for lean initial landing bundle
// Drift Intelligence: the literal env check lets Vite drop the feature (and WebLLM) from builds where it is off.
const IntelligenceStudio = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true' ? lazy(() => import('./intelligence/IntelligenceStudio.tsx')) : null
const CalendarView = lazy(() => import('./CalendarView.tsx'))
import HowItWorksPage from './HowItWorksPage.tsx'
const DecisionBriefModal = lazy(() => import('./DecisionBriefModal.tsx'))
const NotePage = lazy(() => import('./NotePage.tsx'))
const DriftChat = lazy(() => import('./chat/DriftChat.tsx'))


const LINK_TEXT: Record<api.Link, string> = {
  live: 'API connected. Each reply identifies its source.',
  reconnecting: 'Connecting to the Drift API…',
  offline: 'Offline — using the built-in local fallback engine.',
}
const LINK_LABEL: Record<api.Link, string> = {
  live: 'API online',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
}

const TYPES: BusinessType[] = [...engine.TEMPLATES.map(t => t.business_type), 'other']

function isoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function ViewSkeleton({ label = 'Loading view…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className="drift-loading mx-auto flex min-h-[60vh] max-w-[1100px] flex-col gap-4 px-5 py-10">
      <p className="text-sm font-medium text-soft">{label}</p>
      <div className="h-8 w-56 animate-pulse rounded-lg bg-surface-2" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="h-24 animate-pulse rounded-xl border border-line bg-panel" />
        <div className="h-24 animate-pulse rounded-xl border border-line bg-panel" />
        <div className="h-24 animate-pulse rounded-xl border border-line bg-panel" />
      </div>
      <div className="h-72 animate-pulse rounded-2xl border border-line bg-panel" />
    </div>
  )
}

interface Doc { name: string; type: BusinessType; plans: Plans; comparing: boolean; active: PlanKey }
interface Results { A: Simulation; B: Simulation; comparison: Comparison }

const isInputs = (x: unknown): x is Inputs => !!x && (Object.keys(engine.LIMITS) as (keyof Inputs)[]).every(k => {
  const v = (x as Inputs)[k]
  return typeof v === 'number' && v >= engine.LIMITS[k][0] && v <= engine.LIMITS[k][1] && (k !== 'capacity_per_worker' || Number.isInteger(v))
})
function load(scope: string): Doc {
  const inputs = Object.fromEntries(Object.entries(engine.LIMITS).map(([k,[min]])=>[k,min])) as unknown as Inputs
  const fresh: Doc = { name: 'My business', type: 'other', plans: { A: inputs, B: inputs }, comparing: false, active: 'A' }
  try {
    const old = JSON.parse(localStorage.getItem('drift-plans:' + scope) ?? 'null') as Doc | null
    return old && typeof old.name === 'string' && isInputs(old.plans?.A) && isInputs(old.plans?.B) && (old.active === 'A' || old.active === 'B')
      ? { ...fresh, ...old, comparing: old.comparing === true, type: TYPES.includes(old.type) ? old.type : 'other' } : fresh
  } catch { return fresh }
}
function loadNotes(scope: string): Note[] {
  try {
    const old = JSON.parse(localStorage.getItem('drift-notes:' + scope) ?? '[]') as Note[]
    return Array.isArray(old) ? old.filter(n => n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string' && typeof n.created === 'number' && n.template in NOTE_TEMPLATES)
      .map(n => ({ ...n, done: Array.isArray(n.done) ? n.done : [], enhanced: n.enhanced && typeof n.enhanced.body === 'string' && isInputs(n.enhanced.inputs) ? n.enhanced : null })) : []
  } catch { return [] }
}
function loadInitialCalendar(scope: string): CalendarEvent[] {
  const existing = api.readLocalCalendar(scope)
  if (existing !== null) return existing.map(e => e.id.startsWith('seed-') && !e.title.startsWith('Example: ') ? {...e, title: 'Example: ' + e.title} : e)
  return []
}
type Threads = Partial<Record<BotId | 'auto', Entry[]>>
function loadThreads(scope: string): Threads {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('drift-threads:' + scope) ?? '{}')
    if (!raw || typeof raw !== 'object') return {}
    const out: Threads = {}
    for (const key of ['auto', ...BOTS.map(b => b.bot_id)] as const) {
      const entries = (raw as Threads)[key]
      if (!Array.isArray(entries)) continue
      out[key] = entries.filter(e => {
        if (!e || !Number.isFinite(e.id)) return false
        if (e.basis && (typeof e.basis.plan !== 'string' || !Number.isFinite(e.basis.price) || !Number.isFinite(e.basis.dailyProfit) || !Number.isFinite(e.basis.demand))) return false
        if (e.from === 'owner') return typeof e.text === 'string'
        if (e.from === 'notes') return typeof e.reply?.text === 'string' && Array.isArray(e.reply.refs)
        return e.from === 'bot' && typeof e.reply?.reply === 'string' && typeof e.reply?.role === 'string' &&
          BOTS.some(b => b.bot_id === e.reply.bot_id) && Array.isArray(e.reply.quick_actions) &&
          e.reply.quick_actions.every(a => a && typeof a.label === 'string' && a.suggested_inputs && typeof a.suggested_inputs === 'object')
      }).slice(-80)
    }
    return out
  } catch { return {} }
}
const solve = (p: Plans): Results => {
  const A = engine.simulate(p.A), B = p.A === p.B ? A : engine.simulate(p.B)
  return { A, B, comparison: engine.compareResults(A, B) }
}

export default function App({ scope, signedIn, justCreated=false }: { scope: string; signedIn: boolean; justCreated?:boolean }) {
  const [view, setView] = useState<AppView>(signedIn ? 'simulator' : 'landing')
  const [doc, setDoc] = useState(() => load(scope))
  const local = useMemo(() => solve(doc.plans), [doc.plans])
  const [remote, setRemote] = useState<{ plans: Plans; results: Partial<Results> } | null>(null)
  const pendingKey=(key:PlanKey)=>'drift-unsaved:'+scope+':'+key
  const [snapshot,setSnapshot]=useState<Partial<Record<PlanKey,string>>>(()=>{
    try{return Object.fromEntries((['A','B'] as const).filter(k=>localStorage.getItem(pendingKey(k))).map(k=>[k,'Server snapshot unconfirmed']))}catch{return {}}
  })
  const [localError,setLocalError]=useState(false)
  const [syncing, setSyncing] = useState(false)
  const results: Results = remote?.plans === doc.plans ? { ...local, ...remote.results } : local
  const [past, setPast] = useState<{ plans: Plans; type: BusinessType }[]>([])
  const [templates, setTemplates] = useState<Template[]>(engine.TEMPLATES)
  const [bots, setBots] = useState(BOTS)
  const [flash, setFlash] = useState<Flash>({ n: 0, changed: new Set() })
  const [notes, setNotes] = useState(() => loadNotes(scope))
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(() => loadInitialCalendar(scope))
  const [now,setNow]=useState(()=>new Date())
  useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),60000);return ()=>window.clearInterval(timer)},[])
  const [toast, setToast] = useState<string | null>(null)
  const [calendarProblem, setCalendarNotice] = useState<string | null>(null)
  const [calendarCacheError,setCalendarCacheError]=useState(false)
  const [calendarReadError,setCalendarReadError]=useState(false)
  const calendarNotice=[
    calendarCacheError && 'Calendar storage failed in this browser. Keep a separate copy before leaving.',
    calendarReadError && 'Could not refresh the calendar. Only local entries are shown. Reload when connected.',
    calendarProblem
  ].filter(Boolean).join(' ')
  const [openId, setOpenId] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<Note | null>(null)
  const [notSaved, setNotSaved] = useState(false)
  const [more,setMore]=useState(false)
  const [menu, setMenu] = useState(false)
  const menuOpener=useRef<HTMLButtonElement>(null)
  const chatTools=useRef<HTMLButtonElement>(null)
  const mainPane=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(!menu) return
    const pane=mainPane.current
    const desktop=window.matchMedia('(min-width:1024px)')
    function dismiss(){ setMenu(false) }
    function escape(e:KeyboardEvent) {
      if(e.key==='Escape') { dismiss(); requestAnimationFrame(()=>menuOpener.current?.focus()) }
    }
    if(pane) pane.inert=true
    document.querySelector<HTMLButtonElement>('aside [aria-label="Close the menu"]')?.focus()
    desktop.addEventListener('change',dismiss)
    window.addEventListener('keydown',escape)
    return ()=>{
      if(pane) pane.inert=false
      desktop.removeEventListener('change',dismiss)
      window.removeEventListener('keydown',escape)
    }
  },[menu])
  const editDialog = useRef<HTMLDialogElement>(null)
  const [compactCharts,setCompactCharts]=useState(()=>matchMedia('(max-width:1023px)').matches)
  useEffect(()=>{
    const media=matchMedia('(max-width:1023px)')
    const sync=()=>setCompactCharts(media.matches)
    media.addEventListener('change',sync)
    return ()=>media.removeEventListener('change',sync)
  },[])
  const [mobileChart, setMobileChart] = useState<'price' | 'costs' | 'sales'>('price')
  const [workspace, setWorkspace] = useState<'dashboard' | 'chat'>('dashboard')
  // A long setup form or calendar can leave the phone at the bottom of the next view.
  const planHeading=useRef<HTMLHeadingElement>(null)
  useLayoutEffect(()=>{
    if (view!=='simulator' || openId) return
    window.scrollTo({top:0,behavior:'instant'})
    if (workspace==='dashboard') planHeading.current?.focus({preventScroll:true})
  },[view,workspace,openId])
  const [target, setTarget] = useState<BotId | 'auto'>('auto')
  const [historyError,setHistoryError]=useState(false)
  const [threads, setThreads] = useState<Threads>(() => loadThreads(scope))
  const [pendingAction, setPendingAction] = useState<QuickAction | null>(null)
  const reviewDialog = useRef<HTMLDialogElement>(null)
  const log = threads[target] ?? []
  const [waiting, setWaiting] = useState<BotId | 'auto' | null>(null)
  const [convening, setConvening] = useState(false)
  const [brief, setBrief] = useState<Brief | null>(null)
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light')
  const link = useSyncExternalStore(api.onLink, api.getLink)

  const { plans, type, comparing } = doc, active = comparing ? doc.active : 'A'
  const inputs = plans[active], sim = results[active]
  const business = doc.name.trim() || 'My business'
  const numbers = useMemo<Numbers | null>(() => {
    const list = (comparing ? ['A', 'B'] as const : ['A'] as const).filter(k => filled(plans[k])).map(k => ({ label: comparing ? `Plan ${k}` : 'Current plan', inputs: plans[k], sim: results[k] }))
    return list.length ? { business, type, plans: list } : null
  }, [plans, results, comparing, business, type])

  useEffect(() => {
    void api.getTemplates().then(setTemplates)
    void api.getBots().then(setBots)
    let current=true
    const initial=calendarEvents
    void api.listCalendarEvents(scope,()=>{ if(current) setCalendarReadError(true) }).then(remoteEvents => {
      if (!current) return
      setCalendarEvents(existing=>existing!==initial?existing:remoteEvents.map(e => e.id.startsWith('seed-') && !e.title.startsWith('Example: ') ? {...e, title: 'Example: ' + e.title} : e))
    })
    return ()=>{current=false}
  }, [])
  useEffect(() => { try { localStorage.setItem('drift-plans:' + scope, JSON.stringify(doc));setLocalError(false) } catch {setLocalError(true)} }, [doc])
  useEffect(() => { setCalendarCacheError(!api.writeLocalCalendar(calendarEvents, scope)) }, [calendarEvents,scope])
  useEffect(() => { try { localStorage.setItem('drift-threads:' + scope, JSON.stringify(threads));setHistoryError(false) } catch {setHistoryError(true)} }, [threads, scope])
  useEffect(() => { if (pendingAction && !reviewDialog.current?.open) reviewDialog.current?.showModal() }, [pendingAction])

  useEffect(() => {
    try { localStorage.setItem('drift-notes:' + scope, JSON.stringify(notes)); setNotSaved(false) } catch { setNotSaved(notes.length > 0) }
  }, [notes])
  useEffect(() => {
    if (!deleted) return
    const timer = setTimeout(() => setDeleted(null), 8000)
    return () => clearTimeout(timer)
  }, [deleted])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  // Debounce /api/simulate calls (~150 ms) during slider drags
  useEffect(() => {
    const stop = new AbortController()
    const timer = setTimeout(() => {
      setSyncing(true)
      Promise.all([
        api.simulate('A', type, plans.A, stop.signal),
        comparing ? api.simulate('B', type, plans.B, stop.signal) : null,
        comparing ? api.compare(type, plans, stop.signal) : null,
      ])
        .then(
          ([A, B, comparison]) => {
            if (stop.signal.aborted) return
            setRemote({ plans, results: { A, ...(B && { B }), ...(comparison && { comparison }) } })
            setSyncing(false)
          },
          () => { if (!stop.signal.aborted) setSyncing(false) },
        )
    }, 150)
    return () => { clearTimeout(timer); stop.abort() }
  }, [plans, type, comparing])

  // Capture the edited plan, even when a different tab is selected during debounce.
  const previousPlans = useRef(plans)
  const saveTimers = useRef<Partial<Record<PlanKey,number>>>({})
  useEffect(()=>{
    if(!justCreated)return
    try{localStorage.setItem(pendingKey('A'),'1')}catch{setLocalError(true)}
    setSnapshot(old=>({...old,A:'Snapshot pending…'}))
    const timer=window.setTimeout(()=>{
      if(previousPlans.current.A===plans.A)void saveSnapshot('A')
    },500)
    return ()=>clearTimeout(timer)
  },[justCreated])
  async function saveSnapshot(key:PlanKey){
    setSnapshot(old=>({...old,[key]:'Snapshot pending…'}))
    const res=await api.savePlan(key,type,plans[key])
    if(previousPlans.current[key]!==plans[key])return
    if(res?.snapshot_saved)try{localStorage.removeItem(pendingKey(key))}catch{setLocalError(true)}
    setSnapshot(old=>({...old,[key]:res?.snapshot_saved?'Server snapshot saved':'Server snapshot unconfirmed'}))
  }
  useEffect(() => {
    for(const key of ['A','B'] as const) {
      if(previousPlans.current[key] === plans[key]) continue
      try{localStorage.setItem(pendingKey(key),'1')}catch{setLocalError(true)}
      clearTimeout(saveTimers.current[key])
      setSnapshot(old=>({...old,[key]:'Snapshot pending…'}))
      saveTimers.current[key] = window.setTimeout(()=>void saveSnapshot(key),1500)
    }
    previousPlans.current=plans
  },[plans,type])
  useEffect(()=>()=>{Object.values(saveTimers.current).forEach(clearTimeout)},[])

  const last = useRef({ what: '', when: 0 })
  const edit = useCallback((what: string, change: (d: Doc) => Doc) => {
    const now = Date.now(), same = what === last.current.what && now - last.current.when < 1000
    last.current = { what, when: now }
    if (!same) setPast(p => [...p.slice(-49), { plans: doc.plans, type: doc.type }])
    setDoc(change)
  }, [doc.plans, doc.type])
  const merge = (changes: Partial<Inputs>) => (d: Doc): Doc => ({ ...d, plans: { ...d.plans, [active]: { ...d.plans[active], ...changes } } })

  function undo() {
    last.current.what = ''
    setDoc(d => ({ ...d, ...past[past.length - 1] }))
    setPast(p => p.slice(0, -1))
  }
  function applyAction(a: QuickAction) {
    const before = cardValues(sim), after = cardValues(engine.simulate({ ...inputs, ...a.suggested_inputs }))
    setFlash(f => ({ n: f.n + 1, changed: new Set(Object.keys(after).filter(k => after[k] !== before[k])) }))
    edit(`action ${a.label} ${Date.now()}`, merge(a.suggested_inputs))
  }

  function reviewAction(action: QuickAction) {
    const changed = { ...inputs, ...action.suggested_inputs }
    if (!Object.keys(action.suggested_inputs).length ||
        Object.keys(action.suggested_inputs).some(k => !(k in engine.LIMITS)) ||
        !isInputs(changed) || !Number.isInteger(changed.capacity_per_worker)) {
      window.alert('This suggestion cannot be applied to the current inputs.')
      return
    }
    setPendingAction(action)
  }
  const reviewed = useMemo(() => pendingAction ? engine.simulate({...inputs, ...pendingAction.suggested_inputs}) : null, [pendingAction, inputs])
  function closeReview() { reviewDialog.current?.close(); setPendingAction(null) }

  // Calendar CRUD + optimistic localStorage cache synced with /api/calendar
  function addCalendarEvent(input: CalendarEventInput) {
    const localEv: CalendarEvent = { id: `local-${crypto.randomUUID()}`, ...input, syncState: 'unconfirmed' }
    setCalendarEvents(all => [...all, localEv])
    void api.createCalendarEvent(input, localEv).then(saved => {
      setCalendarEvents(all => all.map(ev => (ev.id !== localEv.id ? ev : ev === localEv ? saved : {...ev, id:saved.id})))
      if (saved.syncState === 'unconfirmed') setCalendarNotice('Server save unconfirmed. Keep a separate copy of this event.')
    })
    return localEv
  }
  function updateCalendarEvent(id: string, input: CalendarEventInput) {
    const updated: CalendarEvent = { id, ...input, syncState: 'unconfirmed' }
    if (id.startsWith('local-') || id.startsWith('seed-')) {
      setCalendarEvents(all => all.map(e => e.id === id ? {...updated, syncState: e.syncState === 'unconfirmed' ? 'unconfirmed' : 'device'} : e))
      return
    }
    setCalendarEvents(all => all.map(ev => (ev.id === id ? updated : ev)))
    void api.updateCalendarEvent(id, input, updated).then(saved => {
      setCalendarEvents(all => all.map(e => e === updated ? saved : e))
      if (saved.syncState === 'unconfirmed') setCalendarNotice('Server save unconfirmed. Keep a separate copy of this event.')
    })
  }
  function deleteCalendarEvent(id: string) {
    const removed = calendarEvents.find(e => e.id === id)
    setCalendarEvents(all => all.filter(ev => ev.id !== id))
    if (id.startsWith('local-') || id.startsWith('seed-') || removed?.syncState === 'device') return
    void api.deleteCalendarEvent(id).then(result => {
      if (!result.ok && removed) {
        setCalendarEvents(all => all.some(e => e.id === id) ? all : [...all, removed])
        setCalendarNotice('Could not confirm deletion on the server. The event was restored; try again when connected.')
      }
    })
  }

  function scheduleCurrentTest() {
    const nextDate = new Date()
    nextDate.setDate(nextDate.getDate() + 1)
    const testPrice = sim.next_test.price
    const dailyGain = sim.next_test.daily_gain
    addCalendarEvent({
      date: isoDate(nextDate),
      title: `Price test: ${usd(testPrice)} (${business})`,
      category: 'decision',
      amount: 0,
      notes: `14-day trial vs. current ${usd(inputs.avg_price)}. Estimated daily gain ${usd(dailyGain)}.`,
      source: 'simulator',
    })
    setToast(`Added a calendar reminder for the price test (${usd(testPrice)})`)
  }

  function scheduleBriefSteps(memo: Memo) {
    const base = new Date()
    memo.action_steps.forEach((step, idx) => {
      const d = new Date(base)
      d.setDate(d.getDate() + (idx + 1) * 7)
      addCalendarEvent({
        date: isoDate(d),
        title: `Brief Step ${idx + 1}: ${memo.memo_title.slice(0, 32)}`,
        category: idx === 1 ? 'marketing' : 'decision',
        amount: 0,
        notes: step,
        source: 'brief',
      })
    })
    setToast('Added 3 Decision Brief action steps to Calendar')
  }

  const nextId = useRef(Date.now())
  const say = (entry: { from: 'owner'; text: string; resolvedQuestion?: string } | { from: 'bot'; reply: ChatReply; basis?: ReplyBasis } | { from: 'notes'; reply: NotesReply }, thread: BotId | 'auto' = target) => {
    const item = { id: nextId.current++, ...entry }
    setThreads(all => ({ ...all, [thread]: [...(all[thread] ?? []), item].slice(-80) }))
  }
  function selectBot(t: BotId | 'auto') {
    setMore(false)
    if (aiChat && workspace !== 'chat') freshChat()
    setTarget(t)
    setWorkspace('chat')
    setOpenId(null)
    setMenu(false)
  }
  const openNote = notes.find(n => n.id === openId)
  // Drift's AI chat, only when the server says it is on and this person is signed in. Otherwise the
  // rule-based board stays, and says that it is rules.
  const [aiChat, setAiChat] = useState<AiStatus | null>(null)
  useEffect(() => {
    if (!signedIn || aiChat) return
    let gone = false
    void fetchAiStatus().then(s => { if (!gone && s.ready && s.signedIn) setAiChat(s) })
    return () => { gone = true }
  }, [signedIn, aiChat])
  const [draft, setDraft] = useState('')
  // The AI chat on screen. `project` is only for a chat that isn't saved yet.
  const [chat, setChat] = useState<{ id: string; project: string | null }>(() => ({ id: lastOpen(scope) ?? begin(), project: null }))
  const [plugins, setPlugins] = useState(false)
  const pluginsShown = useCallback(() => setPlugins(false), [])
  const draftUsed = useCallback(() => setDraft(''), [])
  const kept = useHistory(scope, !!aiChat)
  const line = kept.chats.find(c => c.id === chat.id)
  const project = kept.projects.find(p => p.id === (line ? line.project : chat.project)) ?? null
  function showChat() { setMore(false); setMenu(false); setOpenId(null); setWorkspace('chat') }
  function newChat(inProject: string | null) {
    // An empty chat is already a new chat.
    if (line || chatLines(chat.id).length || lastOpen(scope) === chat.id) { setChat({ id: begin(), project: inProject }); setLastOpen(scope, null) }
    else setChat(c => ({ ...c, project: inProject }))
    showChat()
  }
  /** A question from the dashboard starts its own chat, unless leaving the old one would lose it. */
  function freshChat() { if (keeping()) newChat(null) }
  function openChat(c: PastChat) {
    setChat({ id: c.id, project: null })
    setLastOpen(scope, c.id)
    setTarget(c.target)
    showChat()
  }
  function chatsDeleted(id: string | null) {
    for (const x of id ? [id] : [...kept.chats.map(c => c.id), chat.id]) forget(x)
    if (!id || id === chat.id) { setChat({ id: begin(), project: null }); setLastOpen(scope, null) }
  }
  async function ask(text: string, thread:BotId|'auto'=target) {
    if (waiting) return
    setWorkspace('chat')
    setMenu(false)
    setTarget(thread)
    // Placed in the box, not sent: an AI answer uses credits, so the person presses Send.
    if (aiChat) { if (workspace !== 'chat') freshChat(); return setDraft(text) }
    const previous=threads[thread]?.at(-1)
    const evidence=lastBasis(previous?.from==='bot'?previous.reply:undefined)
    const prior = [...(threads[thread] ?? [])].reverse().find(e => e.from === 'owner')
    const prev=prior?.from==='owner'?(prior.resolvedQuestion??prior.text):undefined
    const measured=measuredReturns(text,prev)
    const question=measured?prev!:resolveFollowUp(text,prev)
    say({ from: 'owner', text, resolvedQuestion: question },thread)
    if(measured){
      const id=thread==='auto'?'cx_bot':thread
      say({from:'bot',reply:{bot_id:id,role:bots.find(b=>b.bot_id===id)?.role??'Advisor',reply:measured,source:'reported',quick_actions:[]}},thread)
      return
    }
    const written = notes.filter(n => n.title.trim() || linesOf(n.body).length)
    if (thread === 'auto' && written.length && isAboutNotes(text)) return say({ from: 'notes', reply: searchNotes(text, written) },thread)
    const basis: ReplyBasis = { plan: comparing ? `Plan ${active}` : business, price: inputs.avg_price, dailyProfit: sim.net_daily_profit, demand: sim.demand }
    const recent = recentTurns(threads[thread] ?? [])   // the thread before this question, so a follow-up makes sense
    setWaiting(thread)
    try {
      const reply = await api.chat(thread, question, business, type, inputs, engine.summary(sim), evidence, recent)
      if (question !== text && reply.source!=='guidance') reply.reply = `Interpreted as: ${question}\n\n${reply.reply}`
      say({ from: 'bot', reply, basis:lastBasis(reply)==='plan'?basis:undefined }, thread)
    } catch {
      say({ from: 'bot', reply: { bot_id: thread === 'auto' ? 'cfo_bot' : thread, role: bots.find(b => b.bot_id === thread)?.role ?? 'Advisor', reply: 'Could not calculate this response. Try again with a specific question about your numbers.', quick_actions: [] }, basis }, thread)
    } finally { setWaiting(null) }
  }
  function recipe(id: RecipeId) {
    setWorkspace('chat')
    setMenu(false)
    say({ from: 'owner', text: RECIPES.find(r => r.id === id)!.name })
    say({ from: 'notes', reply: runRecipe(id, notes, openNote, inputs) })
  }
  function go(id: string | null) {
    setOpenId(id)
    setWorkspace('dashboard')
    setView('simulator')
    setMenu(false)
    setNotes(all => all.filter(n => n.id === id || n.title.trim() || n.body.trim()))
  }
  function newNote() {
    const note: Note = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: '', body: '', template: 'quick', created: Date.now(), done: [], enhanced: null }
    setNotes(all => [...all.filter(n => n.title.trim() || n.body.trim()), note])
    setOpenId(note.id)
    setWorkspace('dashboard')
    setView('simulator')
    setMenu(false)
  }
  const changeNote = (id: string, change: Partial<Note>) => setNotes(all => all.map(n => (n.id === id ? { ...n, ...change } : n)))

  async function convene() {
    setConvening(true)
    const pair = (k: PlanKey): [Inputs, ReturnType<typeof engine.summary>] => [plans[k], engine.summary(results[k])]
    const memo = await api.brief(business, type, pair('A'), comparing ? pair('B') : undefined)
    setConvening(false)
    setBrief({ memo, business, about: comparing ? 'Plan B against Plan A' : 'current plan', date: new Date() })
  }
  function toggleTheme() {
    const theme = light ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('drift-theme', theme) } catch { /* private browsing */ }
    setLight(!light)
  }
  // Dedicated standalone views wrapped in ErrorBoundary + Suspense
  if (view === 'landing') {
    return (
      <ErrorBoundary fallbackTitle="Could not render the landing page">
        <LandingPage
          bots={BOTS}
          light={light}
          onToggleTheme={toggleTheme}
          onStart={() => go(null)}
          onNavigate={setView}
        />
      </ErrorBoundary>
    )
  }
  if (view === 'how-it-works'||view === 'questions') {
    return (
      <ErrorBoundary fallbackTitle="Could not load How It Works">
        <Suspense fallback={<ViewSkeleton label="Loading methodology page…" />}>
          <HowItWorksPage questions={view==='questions'} onBack={() => setView('landing')} onNavigate={setView} />
        </Suspense>
      </ErrorBoundary>
    )
  }
  if (view === 'intelligence' && IntelligenceStudio) {
    return (
      <ErrorBoundary fallbackTitle="Could not load Drift Intelligence">
        <Suspense fallback={<ViewSkeleton label="Loading Drift Intelligence…" />}>
          <IntelligenceStudio onBack={() => setView('simulator')} />
        </Suspense>
      </ErrorBoundary>
    )
  }
  if (view === 'calendar') {
    return (
      <ErrorBoundary fallbackTitle="Could not load Calendar">
        <Suspense fallback={<ViewSkeleton label="Loading cash-flow calendar…" />}>
          <CalendarView
            events={calendarEvents}
            notice={calendarNotice}
            onAdd={addCalendarEvent}
            onUpdate={updateCalendarEvent}
            onDelete={deleteCalendarEvent}
            onBack={() => go(null)}
          />
        </Suspense>
      </ErrorBoundary>
    )
  }

  const date=isoDate(now)
  const agenda=calendarEvents.filter(e=>!e.id.startsWith('seed-')&&e.date===date)
  const lastQuestion=Object.entries(threads).flatMap(([id,entries])=>entries.flatMap(entry=>entry.from==='owner'?[{id:id as BotId|'auto',text:entry.text,key:entry.id}]:[])).sort((a,b)=>b.key-a.key)[0]
  const bot = bots.find(b => b.bot_id === target)
  const linkBadgeTone = link === 'live' ? 'border-peak/30 bg-good-bg text-peak' : link === 'reconnecting' ? 'border-warn/30 bg-warn-bg text-warn' : 'border-line bg-surface-1 text-faint'
  const linkDotTone = link === 'live' ? 'bg-peak' : link === 'reconnecting' ? 'bg-warn animate-pulse' : 'bg-faint'

  return (
    <ErrorBoundary fallbackTitle="Workspace encountered an error">
      <div data-chat={workspace==="chat"} className="drift-workspace grid min-h-dvh grid-cols-1 lg:h-dvh lg:grid-cols-[288px_minmax(0,1fr)]">
        <Sidebar
          notes={notes}
          openId={openId}
          onOpen={go}
          onNew={newNote}
          onNavigate={v => { setMenu(false); setView(v) }}
          light={light}
          onTheme={toggleTheme}
          shown={menu}
          onHide={() => {setMenu(false); requestAnimationFrame(()=>menuOpener.current?.focus())}}
          calendarCount={calendarEvents.length}
          isDashboard={workspace === 'dashboard'}
          onChat={() => selectBot('auto')}
          chat={aiChat && { scope, history: kept, bots, now: workspace === 'chat' ? chat.id : null, project: workspace === 'chat' ? project?.id ?? null : null, onOpen: openChat, onNew: newChat, onDeleted: chatsDeleted, onPlugins: () => { showChat(); setPlugins(true) } }}
          team={workspace === 'chat' && <BotSelector bots={bots} target={workspace === 'chat' ? target : null} onTarget={selectBot}
            previews={Object.fromEntries(Object.entries(threads).map(([id, entries]) => { const last = entries[entries.length - 1]; return [id, last?.from === 'bot' ? last.reply.reply : last?.from === 'owner' ? last.text : ''] }))} />}
        />

        <main ref={mainPane} className="relative flex min-w-0 flex-col lg:min-h-0">
          <div className="workspace-mobile-frame" onKeyDown={e=>{
            if(e.key==='Escape' && workspace==='chat' && more) {setMore(false);chatTools.current?.focus()}
          }}>{workspace === 'chat' && aiChat ? <header className="dtop">
            <button type="button" ref={menuOpener} aria-expanded={menu} onClick={() => setMenu(true)} aria-label="Open the left sidebar" className="dtop-icon dtop-menu"><Menu size={20} aria-hidden /></button>
            <div><h1 className="sr-only">{line?.title ?? 'New chat'}</h1>{project && <small>{project.name}</small>}<AdvisorPicker bots={bots} target={target} onTarget={setTarget} /></div>
            <button type="button" aria-label="New chat" title="New chat" className="dtop-icon" onClick={() => newChat(project?.id ?? null)}><SquarePen size={19} aria-hidden /></button>
          </header> : <header className="workspace-topbar">
            <div className="workspace-heading">
              <button type="button" ref={menuOpener} aria-expanded={menu} onClick={() => setMenu(true)} aria-label="Open the left sidebar" className="workspace-icon workspace-menu"><Menu size={20} /></button>
              <div className="min-w-0">
                {workspace === 'chat' ? <div className="flex items-center gap-3"><button type="button" aria-label="Back to workspace" onClick={() => {setWorkspace('dashboard');setMore(false)}} className="workspace-icon"><ChevronLeft size={20} /></button><div><p className="text-xs text-faint">Advisory conversation</p><h1 className="workspace-title">{bot?.role ?? 'Auto-route'}</h1></div></div> : openNote ? <button type="button" onClick={() => go(null)} className="flex items-center gap-1 text-sm text-soft hover:text-ink"><ChevronLeft size={16} /> Workspace</button> : <>
                  <p className="text-xs text-faint">Plan workspace</p>
                  <h1 tabIndex={-1} ref={planHeading} className="workspace-title break-all">{doc.name.trim() || 'My business'}</h1>
                </>}
              </div>
              <span role="status" title={LINK_TEXT[link]} className={`ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${linkBadgeTone}`}>
                <span className={`size-1.5 rounded-full ${linkDotTone}`} />{syncing && link === 'live' ? 'Syncing…' : LINK_LABEL[link]}
              </span>
              {workspace==='chat' && <button ref={chatTools} type="button" className="workspace-icon chat-tools" aria-label="Chat options" aria-expanded={more} onClick={()=>setMore(v=>!v)}><Ellipsis size={20}/></button>}
            </div>
            <div className="workspace-toolbar" data-expanded={more}>
              <button type="button" className="workspace-secondary toolbar-more" aria-expanded={more} onClick={()=>setMore(v=>!v)}>{more?'Fewer actions':'More actions'}</button>
              {workspace === 'dashboard' && !openNote && <>
                <BusinessPicker compact allowOther value={type} templates={templates} onChange={chosen => {
                    if (chosen === type) return
                    const t = templates.find(item => item.business_type === chosen)
                    if (t) edit('template', d => ({ ...d, type: t.business_type }))
                    else edit('template', d => ({ ...d, type: 'other' }))
                  }}/>
                <div role="group" aria-label="View" className="workspace-segment">
                  {[false, true].map(c => <button key={String(c)} type="button" aria-pressed={comparing === c} onClick={() => setDoc(d => ({ ...d, comparing: c, active: c ? 'B' : 'A' }))}>{c ? 'Compare' : 'Single plan'}</button>)}
                </div>
              </>}
              {workspace === 'chat' && !aiChat && log.length > 0 && <button type="button" className="workspace-secondary" disabled={!!waiting} onClick={() => { if (window.confirm('Start a new conversation with this specialist?')) setThreads(previous => ({ ...previous, [target]: [] })) }}>New chat</button>}
              <button type="button" onClick={undo} disabled={!past.length} className="workspace-secondary" title="Undo last change"><RotateCcw size={15} aria-hidden /> <span>Undo</span></button>
              {workspace === 'dashboard' && !openNote && <button type="button" onClick={scheduleCurrentTest} title="Schedule the suggested price test" className="workspace-secondary"><CalendarPlus size={15} aria-hidden /> <span>Schedule</span></button>}
              {workspace === 'dashboard' && <button type="button" className="workspace-secondary workspace-ask-team" onClick={() => selectBot('auto')}>Ask team</button>}
              <button type="button" onClick={() => editDialog.current?.showModal()} className="workspace-primary"><SlidersHorizontal size={16} aria-hidden /> Edit numbers</button>
            </div>
          </header>}
          {!openNote && workspace==='chat' && !aiChat && <div className="workspace-mobile-advisors shrink-0 border-b border-line px-3 lg:hidden">
            <BotSelector bots={bots} target={workspace === 'chat' ? target : null} onTarget={selectBot} compact />
          </div>}</div>
          {historyError&&<p role="alert">Conversation history could not be saved on this device.</p>}
          <div className={`workspace-scroll scroll-thin flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-y-auto ${workspace === 'chat' ? 'workspace-chat-scroll' : ''}`}>
            {workspace === 'chat' && aiChat ? (
              <Suspense fallback={<ViewSkeleton label="Loading chat…" />}><DriftChat key={chat.id} id={chat.id} project={project} numbers={numbers} ready={kept.ready} status={aiChat} bots={bots} target={target} scope={scope} draft={draft} onDraftUsed={draftUsed} onTarget={setTarget} showPlugins={plugins} onPluginsShown={pluginsShown} /></Suspense>
            ) : workspace === 'chat' ? (
              <BotBoardDock key={target} bots={bots} log={log} waiting={waiting} target={target} inputs={inputs} planName={comparing ? `Plan ${active}` : 'your plan'} ask={t => void ask(t)} onAction={reviewAction} onOpenNote={go} status={LINK_TEXT[link]} />
            ) : openNote ? (
              <Suspense fallback={<ViewSkeleton label="Loading note…" />}>
                <NotePage key={openNote.id} note={openNote} inputs={inputs} onChange={c => changeNote(openNote.id, c)} onEnhance={() => changeNote(openNote.id, { enhanced: { body: openNote.body, inputs, type } })}
                  onDelete={() => { setDeleted(openNote); setNotes(all => all.filter(n => n.id !== openNote.id)); setOpenId(null) }}
                  onTry={c => applyAction({ label: 'note', suggested_inputs: c })} onLoadNumbers={i => applyAction({ label: 'note', suggested_inputs: i })} />
              </Suspense>
            ) : (
              <div className="workspace-content">
                <div className="desk">
                  <Sky/>
                  <section className="ask-hub">
                    <div className="ask-heading"><div>
                      <h2>What would you like to know?</h2>
                      <p>Ask about Plan {active} or choose a specialist below.</p></div></div>
                    <form onSubmit={e=>{
                       e.preventDefault()
                       const box=e.currentTarget
                       const q=String(new FormData(box).get('question')||'').trim()
                       if(!q||waiting)return
                       box.reset()
                       void ask(q,'auto')
                    }}>
                      <input name="question" aria-label="Ask the advisory team" maxLength={1000} required placeholder="Ask about your plan…"/>
                      <button disabled={!!waiting} aria-label="Ask a question"><ArrowUp size={22}/></button>
                    </form>
                    <div className="ask-options">
                      <button disabled={!!waiting} onClick={()=>void ask('What if I raise prices by 10%?','analyst_bot')}><ChartSpline/>Test a 10% price rise</button>
                      <button disabled={!!waiting} onClick={()=>void ask('How could I improve customer retention without changing prices?','cx_bot')}><Users/>Retention ideas</button>
                    </div>
                  </section>
                  <div className="team-launch"><BotSelector bots={bots} target={null} onTarget={selectBot} compact /></div>
                </div>
                <div className="crew-tools"><Appearance bots={bots}/><FlightDeck/></div>
                <section className="daybook">
                    <div><h2>Today</h2><time dateTime={date}>{now.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}</time></div>
                    <button onClick={()=>setView('calendar')}><i className="tile tone1"><CalendarDays/></i><span><strong>{agenda.length?agenda.length+' on this device':"View calendar"}</strong><small>{calendarNotice||agenda[0]?.title||'No events here today'}</small></span><ArrowRight/></button>
                    {lastQuestion?<button onClick={()=>selectBot(lastQuestion.id)}><i className="tile tone2"><MessageCircle/></i><span><strong>Recent question</strong><small>{lastQuestion.text}</small></span><ArrowRight/></button>:
                    <button onClick={newNote}><i className="tile tone0"><FilePenLine/></i><span><strong>Write a note</strong><small>{notes.length?notes.length+' notes on this device':'Capture an idea for later'}</small></span><ArrowRight/></button>}
                  </section>
                <div className="model-heading"><h2>Plan {active} at a glance</h2><span>Modeled estimates · USD</span></div>
                {(localError||snapshot[active])&&<p role="status" className="save-state">{localError?'Browser save failed. ':''}{snapshot[active]} {snapshot[active]==='Server snapshot unconfirmed'&&<button onClick={()=>void saveSnapshot(active)}>Retry save</button>}</p>}
                {comparing && (
                  <p className="flex items-center gap-2 px-1 text-[13px] text-soft"><span className="size-2.5 rounded-full" style={{ background: active === 'A' ? 'var(--plan-a)' : 'var(--plan-b)' }} />Showing Plan {active}, the one you are editing</p>
                )}
                <KpiStrip m={sim} flash={flash} />
                <Alerts m={sim} />
                {comparing && <CompareStrip delta={results.comparison.delta} />}
                <div className="workspace-analytics-tabs" role="group" aria-label="Chart view">
                  {([['price','Profit by price'],['costs','Costs'],['sales','Sales sensitivity']] as const).map(([id,label]) => <button key={id} type="button" aria-pressed={mobileChart === id} onClick={() => setMobileChart(id)}>{label}</button>)}
                </div>
                <div className="@container"><div className="workspace-analytics" data-mobile-chart={mobileChart}>
                <section aria-labelledby="curve" className="workspace-card workspace-chart">
                  <h2 id="curve" className="workspace-card-title">Profit by price</h2>
                  {(!compactCharts||mobileChart==='price') && <SimulationChart active={active} plans={(comparing ? ['A', 'B'] as const : ['A'] as const).map(key => ({ key, price: plans[key].avg_price, usualPrice: plans[key].baseline_price, sensitivity: plans[key].price_elasticity, sim: results[key] }))} />}
                </section>
                <div className="workspace-secondary-charts">
                  <div className="workspace-cost-chart"><MoneyFlow m={sim} ads={inputs.daily_ad_spend} /></div>
                  <div className="workspace-sales-chart">{(!compactCharts||mobileChart==='sales') && <SalesSwing inputs={inputs} demand={sim.demand} />}</div>
                </div>
                </div></div>
                <Onboarding />
              </div>
            )}
          </div>

          {((workspace === 'chat' && !aiChat) || openNote || toast || deleted || notSaved) && <div className="no-print pointer-events-none inset-x-0 bottom-0 z-30 bg-linear-to-t from-bg from-55% to-transparent px-3 pb-3 pt-6 *:pointer-events-auto max-lg:fixed lg:absolute lg:px-4 lg:pb-4">
            {toast && (
              <p role="status" className="pop mx-auto mb-2 flex w-fit items-center gap-3 rounded-lg border border-rail bg-surface-2 px-4 py-2 text-[12.5px] text-ink shadow-xl">
                {toast}
                <button type="button" onClick={() => setView('calendar')} className="font-medium text-brand-accent underline underline-offset-4">View Calendar</button>
              </p>
            )}
            {deleted && <p role="status" className="pop mx-auto mb-2 flex w-fit items-center gap-3 rounded-full bg-cta px-4 text-[13px] text-cta-ink">Note deleted <button type="button" onClick={() => { setNotes(all => [...all, deleted]); setOpenId(deleted.id); setDeleted(null) }} className="h-10 font-semibold underline underline-offset-4">Undo</button></p>}
            {notSaved && <p role="alert" className="mx-auto mb-2 w-fit rounded-full bg-bad-bg px-4 py-2 text-[13px] text-bad">Your browser is not saving notes. Copy anything you need before closing this page.</p>}
            {((workspace === 'chat' && !aiChat) || openNote) && <Composer key={target} placeholder={bot ? `Message ${bot.name}` : 'Ask about your business or notes'} busy={!!waiting} onAsk={t => void ask(t)} onRecipe={recipe} />}
          </div>}
        </main>

        <dialog ref={editDialog} aria-labelledby="edit-numbers-title" className="workspace-drawer" onClick={e => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right) e.currentTarget.close() } }}>
          <div className="workspace-drawer-header"><h2 id="edit-numbers-title" className="text-lg font-semibold">Edit numbers</h2><button type="button" onClick={() => editDialog.current?.close()} aria-label="Close number editor" className="workspace-icon"><X size={20} /></button></div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5">
            <BusinessPanel name={doc.name} onName={name => setDoc(d => ({ ...d, name }))} inputs={inputs} onChange={(k, v) => edit(`${active} ${k}`, merge({ [k]: v }))}
              comparing={comparing} active={active} onActive={p => setDoc(d => ({ ...d, active: p }))} onCopy={() => edit(`copy ${Date.now()}`, d => ({ ...d, plans: { A: d.plans.A, B: d.plans.A } }))}
              convening={convening} onConvene={() => { editDialog.current?.close(); void convene() }} />
          </div>
        </dialog>
        <dialog ref={reviewDialog} onCancel={() => setPendingAction(null)} onClose={() => setPendingAction(null)} aria-labelledby="review-action-title" className="workspace-review">
          {pendingAction && reviewed && <div>
            <div className="flex items-start justify-between gap-3"><div><p className="text-xs text-soft">Preview · {comparing ? `Plan ${active}` : business}</p><h2 id="review-action-title" className="mt-1 text-xl font-semibold">{pendingAction.label}</h2></div><button type="button" onClick={closeReview} aria-label="Close preview" className="workspace-icon"><X size={18}/></button></div>
            <p className="mt-3 text-sm text-soft">Recalculated using your current plan. Nothing has changed yet.</p>
            <dl className="workspace-review-grid mt-4">
              <div><dt>Daily profit</dt><dd>{usd(sim.net_daily_profit)} <span>→</span> {usd(reviewed.net_daily_profit)}</dd><small className={reviewed.net_daily_profit >= sim.net_daily_profit ? 'text-good' : 'text-bad'}>{usd(reviewed.net_daily_profit - sim.net_daily_profit)} difference</small></div>
              <div><dt>Daily sales</dt><dd>{sim.demand.toLocaleString()} <span>→</span> {reviewed.demand.toLocaleString()}</dd></div>
              <div><dt>Workers</dt><dd>{sim.workers_needed} <span>→</span> {reviewed.workers_needed}</dd></div>
              <div><dt>Monthly profit</dt><dd>{usd(sim.monthly_net_profit,0)} <span>→</span> {usd(reviewed.monthly_net_profit,0)}</dd></div>
            </dl>
            <Alerts m={reviewed}/>
            <p className="mt-3 text-xs text-faint">Modeled outcome, not a forecast. You can undo the change.</p>
            <div className="mt-5 flex justify-end gap-2"><button type="button" className="workspace-secondary" onClick={closeReview}>Cancel</button><button type="button" className="workspace-primary" disabled={reviewed.warnings.includes('demand_projection_capped')} onClick={() => { applyAction(pendingAction); closeReview() }}>Apply to {comparing ? `Plan ${active}` : 'plan'}</button></div>
          </div>}
        </dialog>
        {brief && (
          <Suspense fallback={null}>
            <DecisionBriefModal brief={brief} bots={bots} onClose={() => setBrief(null)} onScheduleBrief={scheduleBriefSteps} />
          </Suspense>
        )}
      </div>
    </ErrorBoundary>
  )
}
