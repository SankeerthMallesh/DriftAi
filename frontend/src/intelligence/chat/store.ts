/**
 * What the business chat keeps, all of it in this browser: conversations, choices and what was agreed
 * to. Nothing here is ever sent anywhere by itself. Photos are never stored. Storage can be blocked or
 * full, so every write says whether it worked and the screen passes that on.
 */
import type { BusinessReply } from '../../teamHistory.ts'
import type { Inputs } from '../../types.ts'
import { LIMITS } from '../../fallbackEngine.ts'
import { INTENSITIES, MAX_CHARS, MAX_INPUT_BYTES, MAX_MESSAGES, MAX_SHARED, MAX_SHARED_CHARS, PLUGIN_IDS, type AnswerMeta, type ChatTarget, type IntensityChoice, type PluginCard, type PluginId, type ReadFigure, type SentMessage, type SharedKind, type SharedNote } from './contract.ts'

export type Item =
  | { kind: 'you'; id: string; text: string; question: string; photos: number; spoken: boolean; plugins: PluginId[] }
  | { kind: 'card'; id: string; card: PluginCard }
  | { kind: 'answer'; id: string; text: string; meta: AnswerMeta }
  /** Drift's own rules, or a model on this device. Never the online AI. */
  | { kind: 'local'; id: string; reply: BusinessReply; automatic: boolean; onDevice: boolean }
  | { kind: 'reading'; id: string; seen: string; readable: boolean; figures: ReadFigure[]; confirmed: boolean }
  | { kind: 'notice'; id: string; text: string; again: boolean }
export interface Conversation { id: string; title: string; updated: number; items: Item[] }

/** `online`: use the AI on the internet when signed in. Off keeps every message on this device. */
export interface Prefs { intensity: IntensityChoice; online: boolean }
export interface Agreed { chat?: string; photo?: string; voice?: string; companies: string[] }

type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const box = (): Box | null => { try { return globalThis.localStorage ?? null } catch { return null } }
const read = (key: string, from: Box | null): unknown => { try { return JSON.parse(from?.getItem(key) ?? 'null') } catch { return null } }
function write(key: string, value: unknown, to: Box | null): boolean {
  try { if (!to) return false; to.setItem(key, JSON.stringify(value)); return true } catch { return false }
}
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export const MAX_CONVERSATIONS = 40
export const MAX_ITEMS = 80
const chatsKey = (scope: string) => 'drift-advisor-chats:' + scope
const prefsKey = (scope: string) => 'drift-advisor-chat-prefs:' + scope
const agreedKey = (scope: string) => 'drift-advisor-chat-agreed:' + scope

const BOT_IDS = ['finance_bot', 'analyst_bot', 'marketing_bot', 'ops_bot', 'risk_bot', 'supply_chain_bot', 'cx_bot', 'cfo_bot']
const KINDS = ['you', 'card', 'answer', 'local', 'reading', 'notice']
/** Only the shape this version writes is kept; anything else is dropped instead of breaking the screen. */
function soundItem(v: unknown): v is Item {
  if (!isObject(v) || typeof v.id !== 'string' || !KINDS.includes(v.kind as string)) return false
  if (v.kind === 'you') return typeof v.text === 'string' && typeof v.question === 'string' && Array.isArray(v.plugins) && typeof v.photos === 'number'
  if (v.kind === 'card') return isObject(v.card) && (PLUGIN_IDS as readonly unknown[]).includes(v.card.plugin) && isObject(v.card.inputs) && Array.isArray(v.card.figures)
  if (v.kind === 'answer') return typeof v.text === 'string' && isObject(v.meta) && BOT_IDS.includes(v.meta.advisor as string)
  if (v.kind === 'local') return isObject(v.reply) && typeof v.reply.reply === 'string' && typeof v.reply.role === 'string' && BOT_IDS.includes(v.reply.bot_id as string)
  if (v.kind === 'reading') return typeof v.seen === 'string' && Array.isArray(v.figures)
  return typeof v.text === 'string'
}
export function loadConversations(scope: string, from = box()): Conversation[] {
  const list = read(chatsKey(scope), from)
  if (!Array.isArray(list)) return []
  return list.filter((c): c is Conversation => isObject(c) && typeof c.id === 'string' && typeof c.title === 'string' && Number.isFinite(c.updated) && Array.isArray(c.items))
    .map(c => ({ id: c.id, title: c.title, updated: c.updated, items: c.items.filter(soundItem) }))
    .sort((a, b) => b.updated - a.updated)
}
/** Saves the newest conversations. When the browser is full it lets go of the oldest ones and tries again. */
export function saveConversations(scope: string, list: Conversation[], to = box()): boolean {
  let keep = [...list].sort((a, b) => b.updated - a.updated).slice(0, MAX_CONVERSATIONS).map(c => ({ ...c, items: c.items.slice(-MAX_ITEMS) }))
  while (true) {
    if (write(chatsKey(scope), keep, to)) return true
    if (keep.length <= 1) return false
    keep = keep.slice(0, Math.ceil(keep.length / 2))
  }
}

export const DEFAULT_PREFS: Prefs = { intensity: 'balanced', online: true }
export function loadPrefs(scope: string, from = box()): Prefs {
  const p = read(prefsKey(scope), from)
  if (!isObject(p)) return DEFAULT_PREFS
  return { intensity: p.intensity === 'auto' || (INTENSITIES as readonly unknown[]).includes(p.intensity) ? p.intensity as IntensityChoice : 'balanced', online: p.online !== false }
}
export const savePrefs = (scope: string, prefs: Prefs, to = box()): boolean => write(prefsKey(scope), prefs, to)
export function loadAgreed(scope: string, from = box()): Agreed {
  const a = read(agreedKey(scope), from)
  const text = (v: unknown) => typeof v === 'string' ? v : undefined
  return isObject(a) ? { chat: text(a.chat), photo: text(a.photo), voice: text(a.voice), companies: Array.isArray(a.companies) ? a.companies.filter((c): c is string => typeof c === 'string') : [] } : { companies: [] }
}
export const saveAgreed = (scope: string, agreed: Agreed, to = box()): boolean => write(agreedKey(scope), agreed, to)

/** Who the person last chose to talk to, with the Team included. Free chat until then. */
const targetKey = (scope: string) => 'drift-advisor-chat-target:' + scope
export function loadTarget(scope: string, from = box()): ChatTarget {
  const t = read(targetKey(scope), from)
  return t === 'team' || t === 'auto' || BOT_IDS.includes(t as string) ? t as ChatTarget : 'auto'
}
export const saveTarget = (scope: string, target: ChatTarget, to = box()): boolean => write(targetKey(scope), target, to)

/**
 * What the person confirmed about their business. It goes with every message, to whichever advisor and
 * model answers, in every conversation in this browser. Never fill it from an AI answer by itself.
 */
const KINDS_SHARED: SharedKind[] = ['fact', 'goal', 'limit', 'decision']
const sharedKey = (scope: string) => 'drift-advisor-chat-shared:' + scope
const soundNotes = (v: unknown): SharedNote[] => {
  const seen = new Set<string>()
  return (Array.isArray(v) ? v : []).flatMap((n): SharedNote[] => {
    if (!isObject(n) || !KINDS_SHARED.includes(n.kind as SharedKind) || typeof n.text !== 'string') return []
    const text = n.text.replace(/\s+/g, ' ').trim().slice(0, MAX_SHARED_CHARS), key = `${n.kind}:${text.toLowerCase()}`
    if (!text || seen.has(key)) return []
    seen.add(key)
    return [{ kind: n.kind as SharedKind, text }]
  }).slice(0, MAX_SHARED)
}
export const loadShared = (scope: string, from = box()): SharedNote[] => soundNotes(read(sharedKey(scope), from))
export const saveShared = (scope: string, notes: SharedNote[], to = box()): boolean => write(sharedKey(scope), soundNotes(notes), to)

/** The plan the workspace saved, read only. Any doubt about it means "no plan". */
export function readPlan(scope: string, from = box()): Inputs | null {
  const doc = read('drift-plans:' + scope, from)
  if (!isObject(doc) || !isObject(doc.plans) || (doc.active !== 'A' && doc.active !== 'B')) return null
  const plan = doc.plans[doc.active]
  if (!isObject(plan)) return null
  const ok = (Object.keys(LIMITS) as Array<keyof Inputs>).every(k => {
    const v = plan[k]
    return typeof v === 'number' && Number.isFinite(v) && v >= LIMITS[k][0] && v <= LIMITS[k][1] && (k !== 'capacity_per_worker' || Number.isInteger(v))
  })
  return ok ? Object.fromEntries((Object.keys(LIMITS) as Array<keyof Inputs>).map(k => [k, plan[k]])) as unknown as Inputs : null
}

/** A title from the first message: its first line, cut at a word. */
export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (!line) return 'New conversation'
  if (line.length <= 48) return line
  const cut = line.slice(0, 48)
  return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut) + '…'
}

const bytes = (s: string) => new TextEncoder().encode(s).length
/** What the AI is asked when a photo comes without words. */
export const PHOTO_ONLY = 'Please look at this photo.'
/** The latest turns that fit the server's limits. The newest message always goes; `cut` says earlier ones did not. */
export function messagesFor(items: Item[]): { messages: SentMessage[]; cut: boolean } {
  const all: SentMessage[] = items.flatMap((i): SentMessage[] => i.kind === 'you' ? [{ role: 'user', content: i.text.slice(0, MAX_CHARS) || PHOTO_ONLY }] : i.kind === 'answer' ? [{ role: 'assistant', content: i.text.slice(0, MAX_CHARS), by: i.meta.speaker ?? i.meta.advisor }] : i.kind === 'local' ? [{ role: 'assistant', content: i.reply.reply.slice(0, MAX_CHARS), by: i.reply.bot_id }] : [])
  const kept: SentMessage[] = []
  let size = 0
  for (let i = all.length - 1; i >= 0 && kept.length < MAX_MESSAGES; i--) {
    size += bytes(all[i].content)
    if (size > MAX_INPUT_BYTES && kept.length) break
    kept.unshift(all[i])
  }
  while (kept.length > 1 && kept[0].role === 'assistant') kept.shift()
  return { messages: kept, cut: kept.length < all.length }
}

/** Conversations under the day they were last used, newest first. */
export function byDay(list: Conversation[], now = new Date()): Array<{ label: string; chats: Conversation[] }> {
  const start = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime()
  const groups = [['Today', start(0)], ['Yesterday', start(1)], ['Last 7 days', start(7)], ['Older', -Infinity]] as const
  return groups.map(([label, from], n) => ({ label, chats: list.filter(c => c.updated >= from && (n === 0 || c.updated < groups[n - 1][1])) })).filter(g => g.chats.length)
}
/** The last thing said, on one line. */
export function peek(c: Conversation): string {
  const last = [...c.items].reverse().find(i => i.kind === 'answer' || i.kind === 'local' || (i.kind === 'you' && i.text))
  return (last?.kind === 'local' ? last.reply.reply : last && 'text' in last ? last.text : '').replace(/[*#]/g, '').replace(/\s+/g, ' ').slice(0, 120)
}
