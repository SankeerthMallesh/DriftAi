import Appearance from "./Appearance"
import { useTeamLooks } from './BotAvatar'
import FlightDeck from "./FlightDeck"
import { CalendarDays, MessageCircle, ArrowRight, ArrowUp, ChartSpline, FilePenLine, Users } from 'lucide-react'
import { Sky } from './Sky'
import Onboarding from './Onboarding.tsx'
import { addressAfter, deskAt } from './deskAddress'
import { Ellipsis, CalendarPlus, ChevronLeft, Menu, RotateCcw, SlidersHorizontal, Sparkles, SquarePen, X } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as account from './account.ts'
import * as api from './api.ts'
import BotBoardDock, { BotSelector, MobileRecipient } from './BotBoardDock.tsx'
import { businessTurn, wantsNotes } from './businessChat.ts'
import { appendTurn, loadArchives, loadTeamHistory, previousTurn, saveTeamHistory, type Entry, type Recipient } from './teamHistory.ts'
import BusinessPanel from './BusinessPanel.tsx'
import BusinessPicker from './BusinessPicker'
import Composer from './Composer.tsx'
import { lastBasis } from './supplied'
import CompareStrip from './CompareStrip.tsx'
import { fetchAiStatus, type AiStatus, chatCanAnswer, type Credits } from './intelligence/workersAi.ts'
import type { Brief } from './DecisionBriefModal.tsx'
import ErrorBoundary from './ErrorBoundary.tsx'
import { BOTS } from './fallbackBots.ts'
import * as engine from './fallbackEngine.ts'
import { Alerts, KpiStrip, cardValues, type Flash } from './KpiStrip.tsx'
import LandingPage from './LandingPage.tsx'
import { MoneyFlow, SalesSwing } from './MoneyCharts.tsx'
import { linesOf, runRecipe, searchNotes, NOTE_TEMPLATES, RECIPES, type Note, type NotesReply, type RecipeId } from './notes.ts'
import Sidebar from './Sidebar.tsx'
import AdvisorPicker from './chat/AdvisorPicker.tsx'
import { keeping, type ChatLine as PastChat } from './chat/history.ts'
import { begin, forget, lastOpen, linesOf as chatLines, setLastOpen } from './chat/open.ts'
import { filled, type Numbers } from './chat/numbers.ts'
import { useHistory } from './chat/useHistory.ts'
import SimulationChart from './SimulationChart.tsx'
import type {
  AppView,
  BusinessType,
  CalendarEvent,
  CalendarEventInput,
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
const IntelligenceStudio = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true' ? page(() => import('./intelligence/IntelligenceStudio.tsx')) : null
const CalendarView = page(() => import('./CalendarView.tsx'))
import HowItWorksPage from './HowItWorksPage.tsx'
import { BotRace } from './BotLoader.tsx'
import { page, whenIdle } from './pages.ts'
const DecisionBriefModal = lazy(() => import('./DecisionBriefModal.tsx'))
const NotePage = page(() => import('./NotePage.tsx'))
const Desk = page(() => import('./Desk.tsx'))
const DriftChat = lazy(() => import('./chat/DriftChat.tsx'))


const LINK_TEXT: Record<api.Link, string> = {
  live: 'Connected to the Drift workspace API.',
  reconnecting: 'Connecting to the Drift API…',
  offline: 'The numbers are worked out on this device.',
}
const LINK_LABEL: Record<api.Link, string> = {
  live: 'API online',
  reconnecting: 'Reconnecting',
  offline: 'Calculated here',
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
    <div className="drift-loading desk-wait"><BotRace label={label.replace(/^Loading |…$/g, m => m === '…' ? '' : 'Opening ')} /></div>
  )
}

interface Doc { name: string; type: BusinessType; plans: Plans; comparing: boolean; active: PlanKey }
type PlanStatus = { state: 'quiet' | 'waiting' | 'saving' | 'saved' } | account.PlanSave
interface Results { A: Simulation; B: Simulation; comparison: Comparison }

function load(scope: string): Doc {
  const inputs = Object.fromEntries(Object.entries(engine.LIMITS).map(([k,[min]])=>[k,min])) as unknown as Inputs
  const fresh: Doc = { name: 'My business', type: 'other', plans: { A: inputs, B: inputs }, comparing: false, active: 'A' }
  try {
    const old = JSON.parse(localStorage.getItem('drift-plans:' + scope) ?? 'null') as Doc | null
    return old && typeof old.name === 'string' && account.isInputs(old.plans?.A) && account.isInputs(old.plans?.B) && (old.active === 'A' || old.active === 'B')
      ? { ...fresh, ...old, comparing: old.comparing === true, type: TYPES.includes(old.type) ? old.type : 'other' } : fresh
  } catch { return fresh }
}
function loadNotes(scope: string): Note[] {
  try {
    const old = JSON.parse(localStorage.getItem('drift-notes:' + scope) ?? '[]') as Note[]
    return Array.isArray(old) ? old.filter(n => n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string' && typeof n.created === 'number' && n.template in NOTE_TEMPLATES)
      .map(n => ({ ...n, done: Array.isArray(n.done) ? n.done : [], enhanced: n.enhanced && typeof n.enhanced.body === 'string' && account.isInputs(n.enhanced.inputs) ? n.enhanced : null })) : []
  } catch { return [] }
}
function loadInitialCalendar(scope: string): CalendarEvent[] {
  const existing = api.readLocalCalendar(scope)
  // An earlier version marked entries as saved on a server that is gone. This account has never had those.
  if (existing !== null) return existing.map(e => e.syncState === 'confirmed' && !account.isAccountId(e.id) ? {...e, syncState: 'unconfirmed' as const} : e.id.startsWith('seed-') && !e.title.startsWith('Example: ') ? {...e, title: 'Example: ' + e.title} : e)
  return []
}
const signInAgain = () => window.dispatchEvent(new Event('drift-expired'))
const solve = (p: Plans): Results => {
  const A = engine.simulate(p.A), B = p.A === p.B ? A : engine.simulate(p.B)
  return { A, B, comparison: engine.compareResults(A, B) }
}

export default function App({ scope, signedIn, justCreated=false, opening }: { scope: string; signedIn: boolean; justCreated?:boolean; opening?:'calendar' }) {
  const [view, switchView] = useState<AppView>(signedIn ? (opening ?? deskAt(location.hash) ?? 'simulator') : 'landing')
  const [overviewVisited, setOverviewVisited] = useState(view === 'landing')
  const [studioVisited, setStudioVisited] = useState(false)
  function setView(next: AppView) {
    if (next === 'landing') setOverviewVisited(true)
    if (next === 'intelligence') setStudioVisited(true)
    switchView(next)
  }
  const [doc, setDoc] = useState(() => load(scope))
  const local = useMemo(() => solve(doc.plans), [doc.plans])
  const [remote, setRemote] = useState<{ plans: Plans; results: Partial<Results> } | null>(null)
  // The account version this page started from. Kept here, not read back from storage, because another tab writes there too.
  const [basis]=useState(()=>({current:account.readBasis(scope)}))
  const [planSave,setPlanSave]=useState<PlanStatus>(()=>api.canSave()&&account.planKey(doc)!==basis.current.of?{state:'waiting'}:{state:'quiet'})
  const [localError,setLocalError]=useState(false)
  const [syncing, setSyncing] = useState(false)
  const results: Results = remote?.plans === doc.plans ? { ...local, ...remote.results } : local
  const [past, setPast] = useState<{ plans: Plans; type: BusinessType }[]>([])
  const [templates, setTemplates] = useState<Template[]>(engine.TEMPLATES)
  const [bots, setBots] = useState(BOTS)
  const [flash, setFlash] = useState<Flash>({ n: 0, changed: new Set() })
  const [notes, setNotes] = useState(() => loadNotes(scope))
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(() => loadInitialCalendar(scope))
  // The newest list, for saves that finish later than the click that started them.
  const events = useRef(calendarEvents)
  const putEvents = (change: (all: CalendarEvent[]) => CalendarEvent[]) => { events.current = change(events.current); setCalendarEvents(events.current) }
  const [now,setNow]=useState(()=>new Date())
  // The pages behind the menu are fetched while nothing else is happening. Drift Intelligence is large, so it waits for a click.
  useEffect(()=>whenIdle(CalendarView,Desk,NotePage),[])
  useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),60000);return ()=>window.clearInterval(timer)},[])
  const [toast, setToast] = useState<string | null>(null)
  const [calendarProblem, setCalendarProblem] = useState<account.Problem | null>(null)
  const [calendarCacheError,setCalendarCacheError]=useState(false)
  const [calendarSaving,setCalendarSaving]=useState(false)
  const calendarNotice=[
    calendarCacheError && 'Calendar storage failed in this browser. Keep a separate copy before leaving.',
    calendarProblem?.text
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
  const [target, setTarget] = useState<Recipient>('auto')
  const { nameOf } = useTeamLooks()
  const [historyError,setHistoryError]=useState(false)
  const [log, setLog] = useState(() => loadTeamHistory(scope))
  const [archives] = useState(() => loadArchives(scope))
  const [draft, setDraft] = useState('')
  // Drift's AI chat, only when the server says it is on and this person is signed in. The rule-based
  // team chat is always there, and says that it answers on this device.
  const [aiChat, setAiChat] = useState<AiStatus | null>(null)
  const teamWords = useRef('')
  teamWords.current = draft
  useEffect(() => {
    if (!signedIn || aiChat) return
    let gone = false
    void fetchAiStatus().then(s => {
      if (gone || !s.ready || !s.signedIn) return
      // Someone already typing to the team stays with the team.
      if (teamWords.current.trim()) setOnDevice(true)
      setAiChat(s)
    })
    return () => { gone = true }
  }, [signedIn, aiChat])
  const [onDevice, setOnDevice] = useState(false)
  const ai = onDevice ? null : aiChat
  /** Without credits or an open model, questions go to the team on this device, which always answers. */
  const aiAnswers = !!aiChat && chatCanAnswer(aiChat)
  const creditsSeen = useCallback((credits: Credits) => setAiChat(s => s && { ...s, credits }), [])
  /** Words handed to the AI chat's box. Kept apart from the team chat's own unfinished message. */
  const [aiDraft, setAiDraft] = useState('')
  const draftUsed = useCallback(() => setAiDraft(''), [])
  // The AI chat on screen. `project` is only for a chat that isn't saved yet.
  const [chat, setChat] = useState<{ id: string; project: string | null }>(() => ({ id: lastOpen(scope) ?? begin(), project: null }))
  const [plugins, setPlugins] = useState(false)
  const pluginsShown = useCallback(() => setPlugins(false), [])
  const kept = useHistory(scope, !!aiChat)
  const line = kept.chats.find(c => c.id === chat.id)
  const project = kept.projects.find(p => p.id === (line ? line.project : chat.project)) ?? null
  const [pendingAction, setPendingAction] = useState<QuickAction | null>(null)
  const reviewDialog = useRef<HTMLDialogElement>(null)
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
    const initial=events.current
    void api.listCalendarEvents(scope,()=>events.current,()=>[...removed.current]).then(({events:found,problem}) => {
      if (!current) return
      if (!problem) {
        // Saved at the last visit and not in the account now: deleted elsewhere. The other tabs should drop it too.
        account.setDeleted(scope,initial.filter(e=>e.syncState==='confirmed'&&account.isAccountId(e.id)&&!found.some(f=>f.id===e.id)),true)
        account.setDeleted(scope,found,false)
      }
      if (problem) setCalendarProblem(problem.code==='failed'?{code:'read',text:'Drift couldn’t read your account’s calendar. Showing what’s on this device; reload to try again.'}:problem)
      // Saved or deleted while this was loading: the list that came back may be older than that.
      putEvents(all=>{
        const since=all.filter(e=>e.syncState==='confirmed'&&!initial.includes(e))
        return [...found.filter(e=>!since.some(x=>x.id===e.id)),...since]
      })
    })
    // Another tab changed its calendar: take over what this one doesn't have before writing over it.
    const otherTab=(e:StorageEvent)=>{
      if(e.key===account.deletedKey(scope)){
        const was=account.readDeleted(scope,e.oldValue),now=account.readDeleted(scope,e.newValue),fresh=new Map([...now].filter(([id,at])=>was.get(id)!==at))
        for(const id of was.keys())if(!now.has(id))removed.current.delete(id)
        for(const id of fresh.keys())removed.current.add(id)
        if(fresh.size)putEvents(all=>account.withoutDeleted(all,fresh))
      }
      // The list as it was written then, not as it is now: a tab that wakes up late has to see every step.
      const theirs=e.key===api.CALENDAR_STORAGE_KEY+scope?api.readLocalCalendar(scope,e.newValue):null
      if(theirs)putEvents(all=>account.mergeTabs(all,theirs,[...removed.current,...account.readGone(scope),...account.readDeleted(scope).keys()]))
    }
    addEventListener('storage',otherTab)
    return ()=>{current=false;removeEventListener('storage',otherTab)}
  }, [])
  useEffect(() => { const to = signedIn ? addressAfter(location.hash, view) : null; if (to) history.replaceState(null, '', to) }, [view, signedIn])
  useEffect(storePlan, [doc])
  useEffect(() => { setCalendarCacheError(!api.writeLocalCalendar(calendarEvents, scope)) }, [calendarEvents,scope])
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

  // The plan is saved to the account a moment after the last change, one save at a time.
  const latest = useRef(doc)
  latest.current = doc
  const planKey = account.planKey(doc)
  const seenKey = useRef(planKey), saveTimer = useRef(0), busy = useRef(false), here = useRef(true)
  /** The plan and the account version it started from are kept together. One without the other would pass off an old plan as a new change. */
  function storePlan() {
    try { localStorage.setItem('drift-plans:' + scope, JSON.stringify(latest.current)); setLocalError(false) } catch { return setLocalError(true) }
    if (api.canSave()) account.writeBasis(scope, basis.current)
  }
  const setBasis = (next: account.Basis) => { basis.current = next; storePlan() }
  const unsavedPlan = () => account.planKey(latest.current) !== basis.current.of
  async function savePlan() {
    if (!api.canSave() || busy.current) return
    clearTimeout(saveTimer.current)
    busy.current = true
    setPlanSave({ state: 'saving' })
    const sent = latest.current, key = account.planKey(sent), { version, of, tried } = basis.current
    // Noted before it leaves: if the answer is lost, the account's copy is recognised as this device's own.
    const trying = [...tried.filter(t => t !== key), key].slice(-3)
    setBasis({ version, of, tried: trying })
    const r = await account.savePlan(scope, sent, version)
    busy.current = false
    if (r.state === 'saved') {
      setBasis({ version: r.version, of: key, tried: [] })
      if (unsavedPlan()) planLater(3000); else setPlanSave(r)
    } else if (r.state === 'conflict' && tried.includes(account.planKey(r.plan))) {
      setBasis({ version: r.version, of: account.planKey(r.plan), tried: [] })
      void savePlan()
    } else {
      if (r.state === 'conflict') clearTimeout(saveTimer.current)
      if (r.state === 'conflict' || r.problem.code !== 'failed') setBasis({ version, of, tried })
      setPlanSave(r)
    }
  }
  function planLater(ms: number) {
    if (!api.canSave() || !here.current) return
    clearTimeout(saveTimer.current)
    setPlanSave({ state: 'waiting' })
    saveTimer.current = window.setTimeout(() => void savePlan(), ms)
  }
  /** Another device may have saved since. Asks the account first, then sends what is unsaved here. */
  async function checkPlan(send: boolean) {
    if (!api.canSave()) return
    const before = basis.current, r = await account.loadPlan(scope)
    // Left the page, or a save started meanwhile: that save finds out by itself.
    if (!here.current || basis.current !== before) return
    if (r.state === 'failed') return setPlanSave({ state: 'failed', problem: r.problem.code === 'failed' ? { ...r.problem, text: 'Drift couldn’t check your account for a newer plan. This is the one on this device.' } : r.problem })
    if (r.state === 'found') {
      const theirs = account.planKey(r.plan)
      if (r.version !== before.version && theirs !== account.planKey(latest.current) && !before.tried.includes(theirs)) {
        clearTimeout(saveTimer.current)
        // An earlier version than this device had means the database was restored: ask then, too.
        if (unsavedPlan() || r.version < before.version) return setPlanSave({ ...r, state: 'conflict' })
        latest.current = { ...latest.current, ...r.plan }
        setBasis({ version: r.version, of: theirs, tried: [] })
        setDoc(d => ({ ...d, ...r.plan }))
        setToast('Opened the newer plan from your account.')
        return
      }
      setBasis({ version: r.version, of: theirs, tried: [] })
    } else if (before.version) setBasis({ version: 0, of: '', tried: [] })
    if (!unsavedPlan()) setPlanSave(old => old.state === 'quiet' ? old : { state: 'saved' })
    else if (send || r.state === 'found' || before.version || before.tried.length) void savePlan()
  }
  useEffect(() => {
    here.current = true
    void checkPlan(justCreated)
    return () => { here.current = false; clearTimeout(saveTimer.current) }
  }, [])
  useEffect(() => {
    if (seenKey.current === planKey) return
    seenKey.current = planKey
    // While two devices disagree, nothing is sent until the person has chosen.
    if (planSave.state === 'conflict') return
    // Back to the saved numbers, but a save without an answer may have changed the account: settle that first.
    if (unsavedPlan() || basis.current.tried.length) planLater(3000)
    else if (!busy.current && api.canSave()) { clearTimeout(saveTimer.current); setPlanSave({ state: 'saved' }) }
  }, [planKey])
  function settle(r: account.Found, keep: 'mine' | 'theirs') {
    if (keep === 'theirs') latest.current = { ...latest.current, ...r.plan }
    setBasis({ version: r.version, of: account.planKey(r.plan), tried: [] })
    if (keep === 'mine') return void savePlan()
    setPlanSave({ state: 'saved' })
    edit('account plan', d => ({ ...d, ...r.plan }))
  }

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
        !account.isInputs(changed) || !Number.isInteger(changed.capacity_per_worker)) {
      window.alert('This suggestion cannot be applied to the current inputs.')
      return
    }
    setPendingAction(action)
  }
  const reviewed = useMemo(() => pendingAction ? engine.simulate({...inputs, ...pendingAction.suggested_inputs}) : null, [pendingAction, inputs])
  function closeReview() { reviewDialog.current?.close(); setPendingAction(null) }

  // Calendar: shown and kept here at once, then saved to the account when signed in.
  const removed = useRef(new Set<string>()), sending = useRef(new Set<string>())
  /** An entry gets its account id while a dialog may still hold the old one. */
  const idNow = (id: string) => events.current.find(e => e.client_id === id)?.id ?? id
  /** A problem is over once something reached the account and nothing is waiting. Not having read the calendar is not. */
  const settled = () => { if (!account.waiting(events.current).length) setCalendarProblem(p => (p?.code === 'read' ? p : null)) }
  const about = (e: CalendarEvent, p: account.Problem) => (p.one ? { ...p, text: `“${e.title}”: ${p.text}` } : p)
  /** Saves one entry, one request at a time, until the account has its newest words. */
  async function sendEvent(first: string): Promise<account.Problem | null> {
    if (sending.current.has(first)) return null
    sending.current.add(first)
    let id = first
    try {
      for (;;) {
        const sent = events.current.find(e => e.id === id)
        if (!sent) return null
        if (sent.syncState === 'confirmed') { settled(); return null }
        const { event, problem } = await api.saveCalendarEvent(sent, scope)
        // Deleted here meanwhile: the deletion goes to the account by itself, and there is nothing to report.
        const now = idNow(id)
        if (!events.current.some(e => e.id === now)) return null
        // The account's list arrived meanwhile and gave it its id. Go on with that one, so nothing typed since is left behind.
        if (now !== id) {
          if (event.syncState === 'confirmed') putEvents(all => account.placeSaved(all, { ...sent, id: now }, event))
          id = now; sending.current.add(id); continue
        }
        sending.current.add(event.id)
        putEvents(all => account.placeSaved(all, sent, event, problem?.code === 'failed'))
        id = event.id
        // Saved just before another tab deleted it.
        if (event.syncState === 'confirmed' && (removed.current.has(id) || removed.current.has(event.client_id ?? ''))) { putEvents(all => all.filter(e => e.id !== id)); return null }
        if (problem) { const told = about(sent, problem); setCalendarProblem(told); return told }
        if (event.syncState !== 'confirmed') return null
        settled()
      }
    } finally { sending.current.delete(first); sending.current.delete(id) }
  }
  function addCalendarEvent(input: CalendarEventInput) {
    const localEv: CalendarEvent = { id: `local-${crypto.randomUUID()}`, ...input, syncState: 'unconfirmed', at: Date.now() }
    putEvents(all => [...all, localEv])
    void sendEvent(localEv.id)
    return localEv
  }
  function updateCalendarEvent(oldId: string, input: CalendarEventInput) {
    const id = idNow(oldId), example = id.startsWith('seed-')
    if (!events.current.some(e => e.id === id)) return setCalendarProblem({ code: 'gone', text: 'That entry was deleted on another device, so the change wasn’t saved. Add it again if you still need it.' })
    putEvents(all => all.map(e => (e.id === id ? { ...e, ...input, at: Math.max(Date.now(), (e.at ?? 0) + 1), ...(example ? { syncState: 'device' as const } : { syncState: 'unconfirmed' as const, ...(!account.isAccountId(id) && { edited: true }) }) } : e)))
    if (!example) void sendEvent(id)
  }
  async function saveCalendar() {
    setCalendarSaving(true)
    setCalendarProblem(null)
    const refused: account.Problem[] = []
    for (const e of account.waiting(events.current)) {
      if (refused.some(p => p.code === 'calendar_full') && !account.isAccountId(e.id)) continue
      const problem = await sendEvent(e.id)
      // One entry's own trouble doesn't hold up the rest. A sign-in, limit or connection problem stops them all.
      if (problem) refused.push(problem)
      if (problem && !problem.one) break
    }
    if (refused.length > 1 && refused.every(p => p.one)) setCalendarProblem({ ...refused[0], text: `${refused.length} entries couldn’t be saved. ${refused[0].text}` })
    setCalendarSaving(false)
  }
  function deleteCalendarEvent(oldId: string) {
    const id = idNow(oldId), gone = events.current.find(e => e.id === id)
    removed.current.add(id)
    if (gone?.client_id) removed.current.add(gone.client_id)
    putEvents(all => all.filter(e => e.id !== id))
    if (id.startsWith('seed-')) return
    account.setDeleted(scope, [gone ?? { id }], true)
    void api.deleteCalendarEvent(id, scope).then(r => {
      // One the account never confirmed stays deleted here, and its deletion is sent again next time.
      if (r.ok) return settled()
      if (!gone || !account.isAccountId(id)) return
      removed.current.delete(id)
      if (gone.client_id) removed.current.delete(gone.client_id)
      account.setGone(scope, id, false)
      account.setDeleted(scope, [gone], false)
      // With a time, so that the other tabs take it back too. Only called saved when the account was seen to have it.
      putEvents(all => all.some(e => e.id === id) ? all : [...all, { ...gone, at: gone.at ?? 1, ...(r.unsure && { unsure: true }) }])
      setCalendarProblem(r.problem)
    })
  }

  function scheduleCurrentTest() {
    const nextDate = new Date()
    nextDate.setDate(nextDate.getDate() + 1)
    const testPrice = sim.next_test.price
    const dailyGain = sim.next_test.daily_gain
    addCalendarEvent({
      date: isoDate(nextDate),
      title: `Price test: ${usd(testPrice)}`,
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

  const nextId = useRef(Math.max(Date.now(), (log.at(-1)?.id ?? 0) + 1))
  const openNote = notes.find(n => n.id === openId)

  function updateLog(entries: Entry[]) {
    setLog(entries)
    setHistoryError(!saveTeamHistory(scope, entries))
  }

  function clearTeam() {
    if (!window.confirm('Clear this business conversation and start again?')) return
    updateLog([])
    setTarget('auto')
    setMore(false)
    setDraft('')
    requestAnimationFrame(() => mainPane.current?.querySelector('textarea')?.focus())
  }

  function openWebsite() {
    setView('landing')
    requestAnimationFrame(() => document.getElementById('site-request')?.focus())
  }

  /** The rule-based team, which answers on this device and uses no AI or credits. */
  function openTeam(t: Recipient) { setMore(false); setMenu(false); setOpenId(null); setTarget(t); setOnDevice(true); setWorkspace('chat') }
  /** Inside a chat this only changes who answers. From anywhere else it opens the AI chat, when there is one. */
  function selectBot(t: Recipient) {
    setMore(false)
    if (workspace !== 'chat') { setOnDevice(!aiAnswers); if (aiAnswers) freshChat() }
    setTarget(t)
    setWorkspace('chat')
    setOpenId(null)
    setMenu(false)
    if (menu) requestAnimationFrame(() => mainPane.current?.querySelector<HTMLSelectElement>('.workspace-recipient select')?.focus())
  }

  function addNotes(text: string, reply: NotesReply) {
    updateLog(appendTurn(log, { id: nextId.current++, from: 'owner', text }, { id: nextId.current++, from: 'notes', reply }))
  }

  function showChat() { setMore(false); setMenu(false); setOpenId(null); setOnDevice(false); setWorkspace('chat') }
  function newChat(inProject: string | null) {
    // An empty chat is already a new chat.
    if (line || chatLines(chat.id).length || lastOpen(scope) === chat.id) { setChat({ id: begin(), project: inProject }); setLastOpen(scope, null) }
    else setChat(c => ({ ...c, project: inProject }))
    showChat()
  }
  /** A question from the dashboard starts its own chat, unless leaving the old one would lose it. */
  function freshChat() { if (keeping(scope)) newChat(null) }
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

  function ask(text: string, recipient: Recipient = target) {
    // Notes stay on this device and the AI never sees them, so a question about them is searched here, for free.
    const written = recipient === 'auto' && wantsNotes(text) ? notes.filter(n => n.title.trim() || linesOf(n.body).length) : []
    if (written.length) { openTeam('auto'); return addNotes(text, searchNotes(text, written)) }
    const toAi = aiAnswers && !(workspace === 'chat' && onDevice)
    selectBot(recipient)
    // Placed in the box, not sent: an AI answer uses credits, so the person presses Send.
    if (toAi) return setAiDraft(text)
    // The team is answering, so the AI chat must not take its place when it becomes ready.
    setOnDevice(true)
    const { question, reply } = businessTurn({ text, target: recipient, ...previousTurn(log), inputs, nameOf })
    const basis = lastBasis(reply) === 'plan'
      ? { plan: comparing ? `Plan ${active}` : business, price: inputs.avg_price, dailyProfit: sim.net_daily_profit, demand: sim.demand }
      : undefined
    updateLog(appendTurn(log,
      { id: nextId.current++, from: 'owner', text, resolvedQuestion: question },
      { id: nextId.current++, from: 'bot', reply, basis }))
  }

  function recipe(id: RecipeId) {
    openTeam(target)
    addNotes(RECIPES.find(r => r.id === id)!.name, runRecipe(id, notes, openNote, inputs))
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
  // Mount website editors on first visit. Their drafts, revisions and separate
  // message histories stay alive when switching to the team within this account.
  const sites = <>
    {overviewVisited && <div hidden={view !== 'landing'}>
      <ErrorBoundary fallbackTitle="Could not render the landing page">
        <LandingPage bots={BOTS} light={light} active={view === 'landing'} onToggleTheme={toggleTheme}
          onStart={() => go(null)} onNavigate={setView} scope={scope} />
      </ErrorBoundary>
    </div>}
    {studioVisited && IntelligenceStudio && <div hidden={view !== 'intelligence'}>
      <ErrorBoundary fallbackTitle="Could not load Drift Intelligence">
        <Suspense fallback={<ViewSkeleton label="Loading Drift Intelligence…" />}>
          <IntelligenceStudio onBack={() => setView('simulator')} onTeam={() => { setView('simulator'); selectBot('auto') }} />
        </Suspense>
      </ErrorBoundary>
    </div>}
  </>
  // `sites` must sit in the same place in every return below. Returned bare, React would rebuild it on the way
  // in and out of Overview, and an unsaved website and its chat would be gone.
  if (view === 'landing' || (view === 'intelligence' && IntelligenceStudio)) return <>{sites}{null}</>
  if (view === 'how-it-works'||view === 'questions') {
    return (<>
      {sites}
      <ErrorBoundary fallbackTitle="Could not load How It Works">
        <Suspense fallback={<ViewSkeleton label="Loading methodology page…" />}>
          <HowItWorksPage questions={view==='questions'} onBack={() => setView('landing')} onNavigate={setView} />
        </Suspense>
      </ErrorBoundary>
    </> )
  }
  if (view === 'dashboard' || view === 'skills' || view === 'connections' || view === 'plans') {
    return (<>
      {sites}
      <ErrorBoundary fallbackTitle="Could not load this page">
        <Suspense fallback={<ViewSkeleton label="Loading your page…" />}>
          <Desk view={view} onNavigate={setView} onBack={() => setView('simulator')} events={calendarEvents} now={now} light={light} onToggleTheme={toggleTheme} />
        </Suspense>
      </ErrorBoundary>
    </> )
  }
  if (view === 'calendar') {
    return (<>
      {sites}
      <ErrorBoundary fallbackTitle="Could not load Calendar">
        <Suspense fallback={<ViewSkeleton label="Loading cash-flow calendar…" />}>
          <CalendarView
            events={calendarEvents}
            notice={calendarNotice}
            onAdd={addCalendarEvent}
            onUpdate={updateCalendarEvent}
            onDelete={deleteCalendarEvent}
            onBack={() => go(null)}
            account={api.canSave()}
            saving={calendarSaving}
            onSave={()=>void saveCalendar()}
            onSignIn={calendarProblem?.code==='sign_in'?signInAgain:undefined}
          />
        </Suspense>
      </ErrorBoundary>
    </> )
  }

  const date=isoDate(now)
  const agenda=calendarEvents.filter(e=>!e.id.startsWith('seed-')&&e.date===date)
  const lastQuestion = [...log].reverse().find((entry): entry is Extract<Entry, { from: 'owner' }> => entry.from === 'owner')
  const bot = bots.find(b => b.bot_id === target)
  const linkBadgeTone = link === 'live' ? 'border-peak/30 bg-good-bg text-peak' : link === 'reconnecting' ? 'border-warn/30 bg-warn-bg text-warn' : 'border-line bg-surface-1 text-faint'
  const linkDotTone = link === 'live' ? 'bg-peak' : link === 'reconnecting' ? 'bg-warn animate-pulse' : 'bg-faint'

  return (<>
    {sites}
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
          onTeam={() => openTeam('auto')}
          chat={aiChat && { scope, history: kept, bots, now: workspace === 'chat' && !onDevice ? chat.id : null, project: workspace === 'chat' && !onDevice ? project?.id ?? null : null, onOpen: openChat, onNew: newChat, onDeleted: chatsDeleted, onPlugins: () => { showChat(); setPlugins(true) } }}
          team={workspace === 'chat' && !ai && <BotSelector bots={bots} target={target} onTarget={selectBot} />}
        />

        <main ref={mainPane} className="relative flex min-w-0 flex-col lg:min-h-0">
          <div className="workspace-mobile-frame" onKeyDown={e=>{
            if(e.key==='Escape' && workspace==='chat' && more) {setMore(false);chatTools.current?.focus()}
          }}>{workspace === 'chat' && ai ? <header className="dtop">
            <button type="button" ref={menuOpener} aria-expanded={menu} onClick={() => setMenu(true)} aria-label="Open the left sidebar" className="dtop-icon dtop-menu"><Menu size={20} aria-hidden /></button>
            <div><h1 className="sr-only">{line?.title ?? 'New chat'}</h1>{project && <small>{project.name}</small>}<AdvisorPicker bots={bots} target={target} onTarget={setTarget} /></div>
            <button type="button" aria-label="New chat" title="New chat" className="dtop-icon" onClick={() => newChat(project?.id ?? null)}><SquarePen size={19} aria-hidden /></button>
          </header> : <header className="workspace-topbar">
            <div className="workspace-heading">
              <button type="button" ref={menuOpener} aria-expanded={menu} onClick={() => setMenu(true)} aria-label="Open the left sidebar" className="workspace-icon workspace-menu"><Menu size={20} /></button>
              <div className="min-w-0">
                {workspace === 'chat' ? <div className="flex min-w-0 items-center gap-3"><button type="button" aria-label="Back to workspace" onClick={() => {setWorkspace('dashboard');setMore(false)}} className="workspace-icon"><ChevronLeft size={20} /></button><div className="min-w-0"><p className="text-xs text-faint">Business chat</p><h1 className="workspace-title truncate">{bot ? (bot.bot_id === 'cfo_bot' ? 'Team · ' : '') + nameOf(bot.bot_id) : 'Ask the team'}</h1></div></div> : openNote ? <button type="button" onClick={() => go(null)} className="flex items-center gap-1 text-sm text-soft hover:text-ink"><ChevronLeft size={16} /> Workspace</button> : <>
                  <p className="text-xs text-faint">Plan workspace</p>
                  <h1 tabIndex={-1} ref={planHeading} className="workspace-title break-all">{doc.name.trim() || 'My business'}</h1>
                </>}
              </div>
              {workspace === 'chat' ? <span className="ml-auto rounded-full border border-line text-xs text-soft">On this device</span> :
                <span role="status" title={LINK_TEXT[link]} className={`ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] ${linkBadgeTone}`}>
                  <span className={`size-1.5 rounded-full ${linkDotTone}`} />{syncing && link === 'live' ? 'Syncing…' : LINK_LABEL[link]}
                </span>}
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
              {workspace === 'chat' && log.length > 0 && <button type="button" className="workspace-secondary" onClick={clearTeam}>New chat</button>}
              {workspace === 'chat' && aiChat && <button type="button" className="workspace-secondary" onClick={showChat}><Sparkles size={15} aria-hidden /> <span>Use AI chat</span></button>}
              <button type="button" onClick={undo} disabled={!past.length} className="workspace-secondary" title="Undo last change"><RotateCcw size={15} aria-hidden /> <span>Undo</span></button>
              {workspace === 'dashboard' && !openNote && <button type="button" onClick={scheduleCurrentTest} title="Schedule the suggested price test" className="workspace-secondary"><CalendarPlus size={15} aria-hidden /> <span>Schedule</span></button>}
              {workspace === 'dashboard' && <button type="button" className="workspace-secondary workspace-ask-team" onClick={() => selectBot('auto')}>Ask team</button>}
              <button type="button" onClick={() => editDialog.current?.showModal()} className="workspace-primary"><SlidersHorizontal size={16} aria-hidden /> Edit numbers</button>
            </div>
          </header>}
          {workspace === 'chat' && !ai && <MobileRecipient bots={bots} target={target} onTarget={selectBot} />}</div>
          {historyError&&<p role="alert">Conversation history could not be saved on this device.</p>}
          <div className={`workspace-scroll scroll-thin flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-y-auto ${workspace === 'chat' ? 'workspace-chat-scroll' : ''}`}>
            {workspace === 'chat' && ai ? (
              <Suspense fallback={<ViewSkeleton label="Loading chat…" />}><DriftChat key={chat.id} id={chat.id} project={project} numbers={numbers} ready={kept.ready} status={ai} bots={bots} target={target} scope={scope} draft={aiDraft} onDraftUsed={draftUsed} onCredits={creditsSeen} onTeam={words => { openTeam(target); if (words.trim()) setDraft(d => !d.trim() || d === words ? words : `${d.trimEnd()}\n${words}`) }} onTarget={setTarget} showPlugins={plugins} onPluginsShown={pluginsShown} /></Suspense>
            ) : workspace === 'chat' ? (
              <BotBoardDock bots={bots} log={log} archives={archives} target={target} inputs={inputs} planName={comparing ? `Plan ${active}` : 'your plan'} ask={ask} onAction={reviewAction} onOpenNote={go} onWebsite={openWebsite} />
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
                      <p>Auto picks a specialist. Choose anyone below to stay with them in the same chat.</p></div></div>
                    <form onSubmit={e=>{
                       e.preventDefault()
                       const q=draft.trim()
                       if(!q)return
                       setDraft('')
                       ask(q,'auto')
                    }}>
                      <input name="question" value={draft} onChange={e=>setDraft(e.target.value)} aria-label="Ask the advisory team" maxLength={1000} required placeholder="Ask about your plan…"/>
                      <button aria-label="Ask a question"><ArrowUp size={22}/></button>
                    </form>
                    <div className="ask-options">
                      <button onClick={()=>ask('What if I raise prices by 10%?','auto')}><ChartSpline/>Test a 10% price rise</button>
                      <button onClick={()=>ask('How could I improve customer retention without changing prices?','auto')}><Users/>Retention ideas</button>
                    </div>
                  </section>
                  <div className="team-launch"><BotSelector bots={bots} target="auto" onTarget={selectBot} compact /></div>
                </div>
                <div className="crew-tools"><Appearance bots={bots}/><FlightDeck/></div>
                <section className="daybook">
                    <div><h2>Today</h2><time dateTime={date}>{now.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}</time></div>
                    <button onClick={()=>setView('calendar')}><i className="tile tone1"><CalendarDays/></i><span><strong>{agenda.length?agenda.length+(agenda.length===1?' event today':' events today'):"View calendar"}</strong><small>{calendarNotice||agenda[0]?.title||'No events here today'}</small></span><ArrowRight/></button>
                    {lastQuestion?<button onClick={()=>openTeam('auto')}><i className="tile tone2"><MessageCircle/></i><span><strong>Recent question</strong><small>{lastQuestion.text}</small></span><ArrowRight/></button>:
                    <button onClick={newNote}><i className="tile tone0"><FilePenLine/></i><span><strong>Write a note</strong><small>{notes.length?notes.length+' notes on this device':'Capture an idea for later'}</small></span><ArrowRight/></button>}
                  </section>
                <div className="model-heading"><h2>Plan {active} at a glance</h2><span>Modeled estimates · USD</span></div>
                {(localError||planSave.state!=='quiet')&&<div role="status" className="save-state"><span>{localError?'This browser won’t save the plan. ':''}{
                  planSave.state==='waiting'?'Not saved to your account yet.':planSave.state==='saving'?'Saving to your account…':planSave.state==='saved'?'Saved to your account.'
                  :planSave.state==='conflict'?'A different plan was saved from another device or tab. Which one do you want to keep?':planSave.state==='failed'?planSave.problem.text:''}</span>
                  {planSave.state==='conflict'?<><button onClick={()=>settle(planSave,'theirs')}>Use the other one</button><button onClick={()=>settle(planSave,'mine')}>Keep this one</button></>
                  :planSave.state==='failed'&&planSave.problem.code==='sign_in'?<button onClick={signInAgain}>Sign in again</button>
                  :planSave.state==='failed'?<button onClick={()=>planSave.problem.code==='other_account'?location.reload():void checkPlan(true)}>{planSave.problem.code==='other_account'?'Reload':'Try again'}</button>
                  :planSave.state==='waiting'&&<button onClick={()=>void savePlan()}>Save now</button>}</div>}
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

          {((workspace === 'chat' && !ai) || openNote || toast || deleted || notSaved) && <div className="no-print pointer-events-none inset-x-0 bottom-0 z-30 bg-linear-to-t from-bg from-55% to-transparent px-3 pb-3 pt-6 *:pointer-events-auto max-lg:fixed lg:absolute lg:px-4 lg:pb-4">
            {toast && (
              <p role="status" className="pop mx-auto mb-2 flex w-fit items-center gap-3 rounded-lg border border-rail bg-surface-2 px-4 py-2 text-[12.5px] text-ink shadow-xl">
                {toast}
                <button type="button" onClick={() => setView('calendar')} className="font-medium text-brand-accent underline underline-offset-4">View Calendar</button>
              </p>
            )}
            {deleted && <p role="status" className="pop mx-auto mb-2 flex w-fit items-center gap-3 rounded-full bg-cta px-4 text-[13px] text-cta-ink">Note deleted <button type="button" onClick={() => { setNotes(all => [...all, deleted]); setOpenId(deleted.id); setDeleted(null) }} className="h-10 font-semibold underline underline-offset-4">Undo</button></p>}
            {notSaved && <p role="alert" className="mx-auto mb-2 w-fit rounded-full bg-bad-bg px-4 py-2 text-[13px] text-bad">Your browser is not saving notes. Copy anything you need before closing this page.</p>}
            {((workspace === 'chat' && !ai) || openNote) && <Composer text={draft} setText={setDraft} placeholder={bot ? `Message ${nameOf(bot.bot_id)}` : 'Ask about your business or notes'} busy={false} onAsk={ask} onRecipe={recipe} />}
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
  </>)
}
