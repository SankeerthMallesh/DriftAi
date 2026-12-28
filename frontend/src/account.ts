/**
 * Saving to the signed-in person's account: calendar entries (/api/calendar) and the latest plan
 * (/api/plan). Everything is kept in this browser first; the account copy is what other devices see.
 * A failed save never throws and never signs anyone out. It says what happened, in plain words.
 *
 * `scope` is whose workspace is open ("google:<id>"). It goes with every request, so a tab left open
 * after someone else signs in is refused instead of saving into the other person's account.
 */
import { LIMITS, TEMPLATES } from './fallbackEngine.ts'
import type { BusinessType, CalendarEvent, CalendarEventInput, Inputs, PlanKey, Plans } from './types.ts'

const TIMEOUT = 12_000
/** Why something wasn't saved. `one` means only this entry is affected, so the others can still be sent. */
export interface Problem { text: string; code: string; one?: boolean }
const KEPT: Record<string, Problem> = {
  sign_in: { code: 'sign_in', text: 'Your sign-in has run out. It’s kept on this device; sign in again to save it to your account.' },
  other_account: { code: 'other_account', text: 'A different account is signed in to Drift in this browser now. Your changes are kept on this device. Reload the page to continue.' },
  daily_limit: { code: 'daily_limit', text: 'Today’s saving limit is used up. It’s kept on this device; try again tomorrow.' },
  calendar_full: { code: 'calendar_full', one: true, text: 'Your calendar is full at 500 entries. Delete some old ones, then save again.' },
  not_found: { code: 'not_found', one: true, text: 'This entry was deleted on another device. Delete it here too, or add it again.' },
  not_valid: { code: 'not_valid', one: true, text: 'Drift couldn’t save this entry as it is. Check its date, title and amount.' },
}
const NOT_SAVED: Problem = { code: 'failed', text: 'Drift couldn’t save to your account. It’s kept on this device; try again in a moment.' }
const NOT_DELETED: Record<string, string> = {
  sign_in: 'Your sign-in has run out, so that entry is back in the list. Sign in again to delete it.',
  daily_limit: 'Today’s saving limit is used up, so that entry is back in the list. Try deleting it again tomorrow.',
  other_account: 'A different account is signed in to Drift in this browser now, so that entry is back in the list. Reload the page to continue.',
  failed: 'Drift couldn’t delete that from your account, so it’s back in the list. Try again in a moment.',
}

const UNSURE = 'Drift couldn’t reach your account to delete that, so it’s back in the list. Try again in a moment.'

interface Answer { ok: boolean; status: number; data: unknown }
async function send(scope: string, method: string, path: string, body?: unknown, timeout = TIMEOUT): Promise<Answer> {
  try {
    const res = await fetch(path, {
      method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(timeout),
      headers: { 'x-drift-account': scope.replace(/^google:/, ''), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data: unknown = res.status === 204 ? null : await res.json().catch(() => undefined)
    return { ok: res.ok && data !== undefined, status: res.status, data }
  } catch { return { ok: false, status: 0, data: null } }
}
const why = (r: Answer): Problem => KEPT[String((r.data as { error?: unknown } | null | undefined)?.error)] ?? NOT_SAVED

// ───────── Calendar ─────────

/** An id this site's account storage gave out. Earlier versions had shorter "ev-" ids; the account has never seen those. */
export const isAccountId = (id: string) => /^ev-[0-9a-f]{32}$/.test(id)
const isExample = (id: string) => id.startsWith('seed-')
const isEvent = (e: unknown): e is CalendarEvent => {
  const v = e as CalendarEvent | null
  return !!v && typeof v.id === 'string' && typeof v.date === 'string' && typeof v.title === 'string' && Number.isFinite(v.amount)
}
const fieldsOf = ({ date, title, category, amount, notes, source }: CalendarEventInput) => ({ date, title, category, amount, notes: notes ?? '', source: source ?? 'manual' })
const same = (a: CalendarEventInput, b: CalendarEventInput) => JSON.stringify(fieldsOf(a)) === JSON.stringify(fieldsOf(b))
const saved = (e: CalendarEvent, at?: number): CalendarEvent => ({ ...e, syncState: 'confirmed', ...(at && { at }) })

export async function listEvents(scope: string): Promise<{ events: CalendarEvent[] } | { problem: Problem }> {
  const r = await send(scope, 'GET', '/api/calendar')
  return r.ok && Array.isArray(r.data) && r.data.every(isEvent) ? { events: r.data } : { problem: why(r) }
}
const change = (scope: string, id: string, event: CalendarEvent) => send(scope, 'PATCH', '/api/calendar/' + encodeURIComponent(id), fieldsOf(event))
/** Adds the entry, or changes it when the account already has it. "confirmed" only when the account said so. */
export async function saveEvent(scope: string, event: CalendarEvent): Promise<{ event: CalendarEvent; problem?: Problem }> {
  let r = await (isAccountId(event.id) ? change(scope, event.id, event) : send(scope, 'POST', '/api/calendar', { ...fieldsOf(event), client_id: event.id }))
  // An earlier try had arrived after all, and the entry was edited here since. The account keeps its own copy until told.
  if (r.ok && isEvent(r.data) && event.edited && !same(r.data, event)) {
    const id = r.data.id
    r = await change(scope, id, event)
    if (!r.ok) return { event: { ...event, id, client_id: event.id, syncState: 'unconfirmed' }, problem: why(r) }
  }
  return r.ok && isEvent(r.data) ? { event: saved(r.data, event.at) } : { event: { ...event, syncState: 'unconfirmed' }, problem: why(r) }
}
/** Works with an account id, or with the id an entry had here before the account answered. */
export async function removeEvent(scope: string, id: string): Promise<{ ok: true } | { ok: false; problem: Problem; unsure?: true }> {
  const r = await send(scope, 'DELETE', '/api/calendar/' + encodeURIComponent(id))
  if (r.ok) return { ok: true }
  const { code } = why(r)
  if (code === 'failed') {
    // The answer may have been lost after the account deleted it, so ask what the account has now. That only proves
    // something for an entry the account had: one it is still being told about isn't in the list yet either.
    const now = await listEvents(scope)
    if ('problem' in now) return { ok: false, unsure: true, problem: { code, text: UNSURE } }
    if (isAccountId(id) && !now.events.some(e => e.id === id)) return { ok: true }
    // No answer at all: the deletion may still be on its way.
    if (!r.status) return { ok: false, unsure: true, problem: { code, text: UNSURE } }
  }
  return { ok: false, problem: { code, text: NOT_DELETED[code] ?? NOT_DELETED.failed } }
}
/**
 * Account entries, plus anything on this device the account doesn't have yet. An unsaved change here wins.
 * `gone` are ids deleted here that the account hasn't confirmed deleting.
 */
export function mergeEvents(remote: CalendarEvent[], local: CalendarEvent[], gone: string[] = []): CalendarEvent[] {
  const kept = remote.filter(e => !gone.includes(e.id) && !gone.includes(e.client_id ?? ''))
  const byId = new Map(kept.map(e => [e.id, saved(e)])), byOldId = new Map(kept.filter(e => e.client_id).map(e => [e.client_id!, e]))
  for (const e of local) {
    // Confirmed and missing from the account means deleted on another device. That can only be said of the account's own ids.
    if (gone.includes(e.id) || (e.syncState === 'confirmed' && isAccountId(e.id))) continue
    const arrived = byOldId.get(e.id) ?? byId.get(e.id)
    if (!arrived) byId.set(e.id, { ...e, syncState: isExample(e.id) ? 'device' : 'unconfirmed' })
    else if ((e.edited || isAccountId(e.id)) && !same(arrived, e)) byId.set(arrived.id, { ...e, id: arrived.id, client_id: arrived.client_id, syncState: 'unconfirmed' })
  }
  return [...byId.values()]
}
/**
 * Another tab of this browser wrote its list. Each tab writes the whole list, so what only the other one
 * has would be lost. The newest words win, and for the same words "saved" wins, so both tabs end up equal.
 */
export function mergeTabs(mine: CalendarEvent[], theirs: CalendarEvent[], gone: string[]): CalendarEvent[] {
  let all = mine
  for (const e of theirs) {
    if (isExample(e.id) || gone.includes(e.id) || (e.client_id && gone.includes(e.client_id))) continue
    const done = e.syncState === 'confirmed', at = e.at ?? 0, twin = all.find(x => x.id === e.id || x.client_id === e.id || (e.client_id && x.id === e.client_id))
    if (!twin) {
      // A saved one without a time came from the account at an earlier load, and may have been deleted since.
      if (!done || at) all = [...all, e]
      continue
    }
    // Never edited and still without an account id: that is only the copy from before the account had it.
    const early = (x: CalendarEvent) => x.syncState !== 'confirmed' && !x.edited && !isAccountId(x.id)
    if (twin.syncState === 'confirmed' && (early(e) || (!done && same(e, twin)))) continue
    const twinAt = twin.at ?? 0, newer = done && twin.syncState !== 'confirmed' && (early(twin) || same(e, twin)) ? true : !done ? at > twinAt : twin.syncState !== 'confirmed' ? at >= twinAt : twinAt > 0 && at > twinAt
    const named = isAccountId(e.id) ? e : isAccountId(twin.id) ? twin : null
    if (newer || (named === e && twin.id !== e.id)) all = all.map(x => (x === twin ? { ...(newer ? e : twin), ...(named && { id: named.id, client_id: named.client_id }) } : x))
  }
  return all
}
export const waiting = (events: CalendarEvent[]) => events.filter(e => e.syncState !== 'confirmed' && !isExample(e.id))
/**
 * Puts a finished save back in the list. A change made while it was on its way stays marked as unsaved. So does
 * one another tab saved meanwhile: this save may have landed on top of it, so the newer words are sent once more.
 * `lost` means no clear answer came, so it may have landed or not.
 */
export function placeSaved(all: CalendarEvent[], sent: CalendarEvent, done: CalendarEvent, lost = false): CalendarEvent[] {
  const now = all.find(e => e.id === sent.id)
  if (!now) return all
  const over = (lost || done.syncState === 'confirmed') && now.syncState === 'confirmed' && !same(now, done)
  const next: CalendarEvent = now === sent ? done : now.id === done.id && !over ? now : { ...now, ...(now.id !== done.id && { id: done.id, client_id: sent.id }), ...(over && { syncState: 'unconfirmed' }) }
  return all.filter(e => e === now || e.id !== done.id).map(e => (e === now ? next : e))
}

// ───────── Plan ─────────

/** What the account keeps of a plan. The business name stays on the device. */
export interface AccountPlan { type: BusinessType; plans: Plans; comparing: boolean; active: PlanKey }
export type Found = { version: number; plan: AccountPlan }
export type PlanSave = { state: 'saved'; version: number } | ({ state: 'conflict' } & Found) | { state: 'failed'; problem: Problem }

const KEYS = Object.keys(LIMITS) as (keyof Inputs)[]
export const isInputs = (x: unknown): x is Inputs => !!x && KEYS.every(k => {
  const v = (x as Inputs)[k]
  return typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1] && (k !== 'capacity_per_worker' || Number.isInteger(v))
})
/** A plan saved by an earlier version may lack a number that was added since, or sit outside a limit that was tightened. */
function inputsOf(x: unknown, type: BusinessType): Inputs | null {
  if (!x || typeof x !== 'object' || !KEYS.some(k => typeof (x as Inputs)[k] === 'number')) return null
  const usual = (TEMPLATES.find(t => t.business_type === type) ?? TEMPLATES[0]).inputs
  return Object.fromEntries(KEYS.map(k => {
    const v = (x as Inputs)[k], n = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], Number.isFinite(v) ? v : usual[k]))
    return [k, k === 'capacity_per_worker' ? Math.round(n) : n]
  })) as unknown as Inputs
}
function planOf(data: unknown): Found | null {
  const d = data as { version?: number; plan?: AccountPlan } | null | undefined
  if (!d?.plan || !Number.isSafeInteger(d.version) || d.version! < 1) return null
  const type = TEMPLATES.some(t => t.business_type === d.plan!.type) ? d.plan.type : 'other'
  const A = inputsOf(d.plan.plans?.A, type), B = inputsOf(d.plan.plans?.B, type)
  return A && B ? { version: d.version!, plan: { type, plans: { A, B }, comparing: d.plan.comparing === true, active: d.plan.active === 'B' ? 'B' : 'A' } } : null
}

/** "none" only when the account really has no plan. Not being able to look is not the same thing. */
export async function loadPlan(scope: string, timeout = 6000): Promise<({ state: 'found' } & Found) | { state: 'none' } | { state: 'failed'; problem: Problem }> {
  const r = await send(scope, 'GET', '/api/plan', undefined, timeout), found = r.ok ? planOf(r.data) : null
  if (found) return { state: 'found', ...found }
  return r.ok && (r.data as { plan?: unknown }).plan === null ? { state: 'none' } : { state: 'failed', problem: why(r) }
}
export async function savePlan(scope: string, { type, plans, comparing, active }: AccountPlan, base: number): Promise<PlanSave> {
  const r = await send(scope, 'PUT', '/api/plan', { plan: { type, plans, comparing, active }, base })
  const version = (r.data as { version?: unknown } | null | undefined)?.version
  if (r.ok && typeof version === 'number' && version > 0) return { state: 'saved', version }
  const theirs = r.status === 409 ? planOf(r.data) : null
  return theirs ? { state: 'conflict', ...theirs } : { state: 'failed', problem: why(r) }
}

/** The parts of a plan that are saved, as one string. Two plans are the same when these are. */
export const planKey = ({ type, plans, comparing, active }: AccountPlan) => JSON.stringify([type, KEYS.map(k => plans.A[k]), KEYS.map(k => plans.B[k]), comparing, active])
/**
 * Which account version the plan here started from (0: none), and what that version said. The plan here
 * holds unsaved changes when it says something else, whoever changed it. `tried` are saves that got no
 * answer: when the account turns out to hold one of those, it is this device's own and not a clash.
 */
export interface Basis { version: number; of: string; tried: string[] }
const basisKey = (scope: string) => 'drift-plan-saved:' + scope, goneKey = (scope: string) => 'drift-calendar-gone:' + scope
const parsed = (text: string | null): unknown => { try { return JSON.parse(text ?? 'null') } catch { return null } }
const read = (key: string): unknown => { try { return parsed(localStorage.getItem(key)) } catch { return null } }
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode: asks again next time */ } }
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
export function readBasis(scope: string): Basis {
  const b = read(basisKey(scope)) as Partial<Basis> | null
  return b && Number.isSafeInteger(b.version) && b.version! > 0 && typeof b.of === 'string' ? { version: b.version!, of: b.of, tried: strings(b.tried) } : { version: 0, of: '', tried: strings(b?.tried) }
}
export const writeBasis = (scope: string, basis: Basis) => write(basisKey(scope), basis)

/** Entries deleted here whose deletion the account hasn't confirmed. They stay hidden and are sent again. */
export const readGone = (scope: string) => strings(read(goneKey(scope)))
export const setGone = (scope: string, id: string, gone: boolean) => write(goneKey(scope), [...readGone(scope).filter(x => x !== id), ...(gone ? [id] : [])].slice(-200))
/** Entries that are gone, for the other open tabs of this browser. Unlike the list above it outlives the account's answer. */
export const deletedKey = (scope: string) => 'drift-calendar-deleted:' + scope
/** Each id with when the deleted words were typed (0: they came from the account). */
export const readDeleted = (scope: string, text?: string | null) => {
  const v = text === undefined ? read(deletedKey(scope)) : parsed(text)
  return new Map((Array.isArray(v) ? v : []).filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number'))
}
type Which = Pick<CalendarEvent, 'id' | 'client_id' | 'at'>
export function setDeleted(scope: string, entries: Which[], gone: boolean) {
  const list = readDeleted(scope), was = JSON.stringify([...list])
  for (const { id, client_id, at } of entries) for (const x of [id, client_id]) if (x && (gone ? list.get(x) !== (at ?? 0) : list.has(x))) { list.delete(x); if (gone) list.set(x, at ?? 0) }
  if (JSON.stringify([...list]) !== was) write(deletedKey(scope), [...list].slice(-500))
}
/** Another tab deleted these. Unsaved words typed here after the ones it deleted stay, and saving them says what happened. */
export const withoutDeleted = (all: CalendarEvent[], gone: Map<string, number>) => all.filter(e => {
  const at = gone.get(e.id) ?? gone.get(e.client_id ?? '')
  return at === undefined || (e.syncState !== 'confirmed' && (e.at ?? 0) > at)
})
