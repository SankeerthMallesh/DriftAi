/**
 * Talks to the Drift server (same-origin `/api/*` Cloudflare Pages proxy by default when
 * `VITE_API_URL` is empty or unset) and falls back cleanly to the built-in engine if offline
 * or when `VITE_OFFLINE_MODE === "true"`.
 */
import * as bots from './fallbackBots.ts'
import * as engine from './fallbackEngine.ts'
import { syncCalendar } from './calendarSync.ts'
import type {
  Bot,
  BotId,
  BusinessType,
  CalendarEvent,
  CalendarEventInput,
  ChatReply,
  ReplySource,
  Comparison,
  Inputs,
  Memo,
  Metrics,
  Plans,
  Simulation,
  Template,
} from './types.ts'

const RAW_BASE = import.meta.env.VITE_API_URL as string | undefined
const BASE = RAW_BASE ? RAW_BASE.replace(/\/+$/, '') : ''
const FORCE_OFFLINE = import.meta.env.VITE_OFFLINE_MODE === 'true'
const RETRY_AFTER = 15_000
const CALENDAR_STORAGE_KEY = 'drift-calendar-events:'

function hasVerifiedProfile(): boolean {
  try { const user = JSON.parse(localStorage.getItem('drift-auth-user') ?? 'null'); return user?.provider === 'google' && user?.verified === true } catch { return false }
}

export type Link = 'live' | 'offline' | 'reconnecting'
let link: Link = FORCE_OFFLINE ? 'offline' : 'reconnecting'
let quietUntil = 0
const listeners = new Set<() => void>()
export const onLink = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const getLink = () => link
function setLink(next: Link) {
  if (next !== link) { link = next; listeners.forEach(f => f()) }
}

/** Ties a browser's saved plans together. Scoped by signed-in user.sub when present; server hashes it. */
const anonSessionId = (() => {
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  try {
    const old = localStorage.getItem('drift-session')
    if (!old) localStorage.setItem('drift-session', fresh)
    return old ?? fresh
  } catch { return fresh }
})()

export function getSessionId(): string {
  try {
    const raw = localStorage.getItem('drift-auth-user')
    if (raw) {
      const user = JSON.parse(raw) as { sub?: string; provider?: string } | null
      if (user && typeof user.sub === 'string' && user.sub.trim() && user.provider !== 'guest') {
        return `user:${user.sub.trim()}`.slice(0, 200)
      }
    }
  } catch { /* fallback to anonymous session */ }
  return anonSessionId
}

/** Rejects only when `signal` aborts. Any server trouble falls back to the local engine. */
async function ask<T>(
  path: string,
  body: unknown,
  local: () => T,
  { timeout = 6_000, signal, method, withResponse }: { timeout?: number; signal?: AbortSignal; withResponse?: (value: T, response: Response) => T; method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' } = {},
): Promise<T> {
  if (FORCE_OFFLINE) {
    setLink('offline')
    return local()
  }
  // The calendar has its own server: trouble with the other addresses must not hold back a save, and
  // the calendar's own answers say nothing about them.
  const calendar = path.startsWith('/api/calendar')
  if (!calendar && Date.now() < quietUntil && !(body as {save?:boolean}|null)?.save) {
    return local()
  }
  const httpMethod = method ?? (body !== null && body !== undefined ? 'POST' : 'GET')
  try {
    if (!calendar && link === 'offline') setLink('reconnecting')
    const response = await fetch(BASE + path, {
      method: httpMethod,
      credentials: hasVerifiedProfile() ? 'same-origin' : 'omit',
      headers: body !== null && body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== null && body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]),
    })
    if(response.status===401&&hasVerifiedProfile())window.dispatchEvent(new Event('drift-expired'))
    if (!response.ok) throw new Error(`${path} answered ${response.status}`)
    if (response.status === 204) {
      if(httpMethod !== 'DELETE') throw new Error('Missing response body')
      if (!calendar) setLink('live')
      const result = local()
      return withResponse ? withResponse(result, response) : result
    }
    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('application/json')) {
      throw new Error(`${path} returned non-JSON content`)
    }
    const data = (await response.json()) as T
    if (data == null || typeof data !== 'object') throw new Error('Empty API response')
    if ((path==='/api/templates' || path==='/api/bots') && (!Array.isArray(data) || !data.length)) throw new Error('Missing directory')
    if (calendar && httpMethod!=='DELETE') {
      const events: unknown = httpMethod==='GET' ? data : [data]
      if(!Array.isArray(events) || events.some(e=>!e || typeof e.id!=='string' || typeof e.date!=='string' || typeof e.title!=='string' || !Number.isFinite(e.amount))) throw new Error('Invalid calendar response')
    }
    if (path==='/api/simulate' && (!('curve_points' in data) || !Array.isArray(data.curve_points) || !data.curve_points.length)) throw new Error('Missing simulation')
    if (path==='/api/compare' && !('delta' in data)) throw new Error('Missing comparison')
    if (path==='/api/bots/chat' && (!('reply' in data) || typeof data.reply!=='string' || !('quick_actions' in data) || !Array.isArray(data.quick_actions))) throw new Error('Missing response')
    if (path==='/api/decision-brief' && (!('bot_opinions' in data)||!Array.isArray(data.bot_opinions))) throw new Error('Missing opinions')
    if (!calendar) {
      quietUntil = 0
      setLink('live')
    }
    return withResponse ? withResponse(data, response) : data
  } catch (e) {
    if (signal?.aborted) throw e
    console.warn('Using local fallback engine:', e)
    if (!calendar) {
      quietUntil = Date.now() + RETRY_AFTER
      setLink('offline')
    }
    return local()
  }
}

const label = (plan: 'A' | 'B') => (plan === 'A' ? 'Plan A - Current' : 'Plan B - What if')
const plan = (key: 'A' | 'B', business_type: BusinessType, inputs: Inputs) => ({ session_id: getSessionId(), business_type, plan_label: label(key), inputs })

export const getTemplates = () => ask<Template[]>('/api/templates', null, () => engine.TEMPLATES)
export const getBots = () => ask<Bot[]>('/api/bots', null, () => bots.BOTS)

export const simulate = (key: 'A' | 'B', type: BusinessType, inputs: Inputs, signal?: AbortSignal) =>
  ask<Simulation>('/api/simulate', { ...plan(key, type, inputs), save: false }, () => engine.simulate(inputs), { signal })

/** Stores a plan the owner has settled on. Does nothing when offline. */
export const savePlan = (key: 'A' | 'B', type: BusinessType, inputs: Inputs) => ask<{snapshot_saved?:boolean}|null>('/api/simulate', { ...plan(key, type, inputs), save: true }, () => null,{timeout:12000})

export const compare = (type: BusinessType, plans: Plans, signal?: AbortSignal) =>
  ask<Comparison>('/api/compare', { plan_a: plan('A', type, plans.A), plan_b: plan('B', type, plans.B) }, () => engine.compare(plans.A, plans.B), { signal })

/** One earlier line of a chat thread, sent so an advisor can follow a follow-up. */
export type ChatTurn = { speaker: 'owner' | 'advisor'; text: string }

export const chat = (bot_id: BotId | 'auto', message: string, business_name: string, business_type: BusinessType, current_inputs: Inputs, current_metrics: Metrics, evidence_context:import('./supplied').Evidence='unknown', recent_turns: ChatTurn[] = []) =>
  ask<ChatReply>('/api/bots/chat', { session_id: getSessionId(), bot_id, message, business_name, business_type, current_inputs, current_metrics, evidence_context, recent_turns },
    () => {
      const local=bots.chat(bot_id,message,current_inputs,evidence_context)
      return {...local,source:local.source??'device-model',wording:'local'}
    }, {
      timeout: 60_000, withResponse: (reply, response) => {
        const kind = response.headers.get('X-Reply-Source')
        const source: ReplySource = kind==='supplied'||kind==='purchases'||kind==='clarify'||kind==='evidence'||kind==='guidance' ? kind : kind === 'rules' ? 'server-model' : kind === 'openai' || kind === 'gemini' || kind === 'anthropic' ? 'ai-wording' : 'server-unknown'
        const providerName=kind==='openai'?'OpenAI':kind==='anthropic'?'Anthropic':kind==='gemini'?'Gemini':undefined
        return { ...reply, source, providerName, wording:response.headers.get('X-Reply-Wording')??undefined }
      },
    })

export const brief = (business_name: string, business_type: BusinessType, a: [Inputs, Metrics], b?: [Inputs, Metrics]) =>
  ask<Memo & {origin?: string}>('/api/decision-brief', {
    session_id: getSessionId(), business_name, business_type, plan_a_inputs: a[0], plan_a_metrics: a[1], plan_b_inputs: b?.[0] ?? null, plan_b_metrics: b?.[1] ?? null,
  }, () => ({...bots.council(a[0], b?.[0]),origin:'On-device calculation'}), { timeout: 120_000,
    withResponse: (memo,response) => ({...memo,origin:response.headers.get('X-Memo-Source')==='rules'?'Server calculation':Number(response.headers.get('X-Llm-Opinions'))>0?'AI-assisted summary':'Server response'})
  })

// ───────── Calendar API (optimistic localStorage cache synced with /api/calendar, server/calendar/calendar.js) ─────────

export function readLocalCalendar(scope: string): CalendarEvent[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CALENDAR_STORAGE_KEY + scope) ?? 'null')
    if (!Array.isArray(raw)) return null
    return raw.filter((e): e is CalendarEvent => !!e && typeof e.id === 'string' && typeof e.date === 'string' && typeof e.title === 'string' && typeof e.amount === 'number')
  } catch {
    return null
  }
}

export function writeLocalCalendar(events: CalendarEvent[], scope: string): boolean {
  try {
    localStorage.setItem(CALENDAR_STORAGE_KEY + scope, JSON.stringify(events))
    return true
  } catch { return false }
}

/** `v=2` tells the server this page keeps events the server doesn't list (server/calendar/calendar.js). */
const calendarPath = (id?: string) => `/api/calendar${id === undefined ? '' : '/' + encodeURIComponent(id)}?v=2`

/** `client_id` lets a repeated upload replace the same event and not add a second one. */
const uploadCalendarEvent = ({ id, date, title, category, amount, notes, source }: CalendarEvent) =>
  ask<CalendarEvent | null>(calendarPath(), { client_id: id, date, title, category, amount, notes, source }, () => null, { method: 'POST' })

export async function listCalendarEvents(scope: string, onUnavailable?: () => void): Promise<CalendarEvent[]> {
  const local = readLocalCalendar(scope) ?? []
  if (!hasVerifiedProfile()) return local
  const { events, read } = await syncCalendar(local, uploadCalendarEvent, () => ask<CalendarEvent[] | null>(calendarPath(), null, () => null, { method: 'GET' }))
  if (!read) onUnavailable?.()
  return events
}

export const createCalendarEvent = (input: CalendarEventInput, localEvent: CalendarEvent) =>
  !hasVerifiedProfile() ? Promise.resolve({...localEvent, syncState: 'device' as const}) : ask<CalendarEvent>(calendarPath(), { client_id: localEvent.id, ...input }, () => ({...localEvent, syncState: 'unconfirmed'}), { method: 'POST', withResponse: e => ({...e, syncState: 'confirmed'}) })

export const updateCalendarEvent = (id: string, input: CalendarEventInput, localEvent: CalendarEvent) =>
  !hasVerifiedProfile() ? Promise.resolve({...localEvent, syncState: 'device' as const}) : ask<CalendarEvent>(calendarPath(id), input, () => ({...localEvent, syncState: 'unconfirmed'}), { method: 'PATCH', withResponse: e => ({...e, syncState: 'confirmed'}) })

export const deleteCalendarEvent = (id: string) =>
  !hasVerifiedProfile() ? Promise.resolve({ok: true}) : ask<{ ok: boolean }>(calendarPath(id), null, () => ({ok: false}), { method: 'DELETE', withResponse: () => ({ok: true}) })
