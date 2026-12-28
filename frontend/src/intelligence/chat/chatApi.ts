/**
 * The chat's calls to Drift's own server. Nothing is retried here, and no other engine ever stands in
 * for a failed answer: the person sees the server's own sentence. A reply that is not in the agreed
 * shape counts as "not available", never as an answer.
 */
import type { BotId } from '../../types.ts'
import { CHAT_ROUTE, INTENSITIES, TRANSCRIBE_ROUTE, WHY, type Why, type AnswerMeta, type AskedPlugin, type ChatRequest, type ChatResult, type ChatStatus, type Credits, type Intensity, type IntensityInfo, type ModelInfo, type PhotoReading, type Unit } from './contract.ts'
import { isPluginId } from './plugins.ts'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}
const list = (v: unknown): Obj[] => Array.isArray(v) ? v.map(obj) : []
const str = (v: unknown, or = ''): string => typeof v === 'string' ? v : or
const text = (v: unknown): string | null => typeof v === 'string' && v ? v : null
const num = (v: unknown, or: number): number => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : or
const BOT_IDS = ['finance_bot', 'analyst_bot', 'marketing_bot', 'ops_bot', 'risk_bot', 'supply_chain_bot', 'cx_bot', 'cfo_bot']
const ROUTED = ['you', 'topic', 'follow_up', 'general']
const UNITS = ['money', 'count', 'percent', 'ratio', 'days']

export const NOT_READY: ChatStatus = {
  ready: false, signedIn: false, consent: { chat: '', photo: '', voice: '' }, companies: [], credits: null, photoPrice: 0, voicePrice: 0, intensities: [], models: [],
  photos: { open: false, why: 'not_ready', company: '', maxPhotos: 0, maxBytes: 0, maxSide: 1280, minSide: 64, retryAt: null },
  voice: { open: false, why: 'not_ready', company: '', maxSeconds: 30, retryAt: null },
}

export function readCredits(v: unknown): Credits | null {
  const c = obj(v)
  const allowance = num(c.allowance, -1), remaining = num(c.remaining, -1)
  if (allowance <= 0 || remaining < 0 || typeof c.resetsAt !== 'string' || Number.isNaN(Date.parse(c.resetsAt))) return null
  return { allowance, remaining: Math.min(remaining, allowance), used: num(c.used, allowance - remaining), resetsAt: c.resetsAt }
}

export function readStatus(v: unknown): ChatStatus {
  const d = obj(v)
  if (d.ok !== true || d.ready !== true) return { ...NOT_READY, signedIn: d.signedIn === true, why: (WHY as readonly unknown[]).includes(d.why) ? d.why as Why : 'not_configured' }
  const consent = obj(d.consent), prices = obj(d.prices), abilities = obj(d.abilities), photos = obj(abilities.photos), voice = obj(abilities.voice)
  const intensities = list(d.intensities).filter(i => (INTENSITIES as readonly unknown[]).includes(i.id)).map((i): IntensityInfo => {
    const next = obj(i.next)
    return { id: i.id as Intensity, label: str(i.label), blurb: str(i.blurb), price: num(i.price, 0), open: i.open === true, retryAt: text(i.retryAt), next: text(next.company) ? { company: str(next.company) } : null }
  })
  if (!intensities.length || !text(consent.chat)) return { ...NOT_READY, signedIn: d.signedIn === true }
  return {
    ready: true, signedIn: d.signedIn === true,
    ...(num(obj(d.skills).max, 0) > 0 && num(obj(d.skills).maxChars, 0) > 0 ? { skills: { max: Math.min(3, num(obj(d.skills).max, 0)), maxChars: num(obj(d.skills).maxChars, 0) } } : {}),
    consent: { chat: str(consent.chat), photo: str(consent.photo), voice: str(consent.voice) },
    companies: list(d.companies).filter(c => text(c.id) && text(c.name)).map(c => ({ id: str(c.id), name: str(c.name), keeps: str(c.keeps) })),
    credits: readCredits(d.credits),
    photoPrice: num(prices.photo, 0), voicePrice: num(prices.voicePer30s, 0),
    intensities,
    models: list(d.models).filter(m => text(m.alias) && text(m.label)).map((m): ModelInfo => ({ alias: str(m.alias), label: str(m.label), company: str(m.company), tier: str(m.tier), price: num(m.price, 0), sees: m.sees === true, hears: m.hears === true, preview: m.preview === true, pickable: m.pickable === true, open: m.open === true, why: text(m.why), note: str(m.note) })),
    photos: { open: photos.open === true, why: text(photos.why), company: str(photos.company), maxPhotos: num(photos.maxPhotos, 1), maxBytes: num(photos.maxBytes, 307_200), maxSide: num(photos.maxSide, 1280), minSide: num(photos.minSide, 64), retryAt: text(photos.retryAt) },
    voice: { open: voice.open === true, why: text(voice.why), company: str(voice.company), maxSeconds: num(voice.maxSeconds, 30), retryAt: text(voice.retryAt) },
  }
}

type Fetch = typeof fetch
const plainFetch: Fetch = (...a) => fetch(...a)

export async function getStatus(fetchImpl: Fetch = plainFetch): Promise<ChatStatus> {
  try {
    const res = await fetchImpl(CHAT_ROUTE, { credentials: 'same-origin', signal: AbortSignal.timeout(12_000) })
    return res.ok ? readStatus(await res.json()) : { ...NOT_READY, why: 'not_configured' }
  } catch { return { ...NOT_READY, why: 'unreachable' } }
}

function metaOf(d: Obj): AnswerMeta | null {
  if (!BOT_IDS.includes(d.advisor as string)) return null
  const credits = obj(d.credits)
  return {
    advisor: d.advisor as BotId, speaker: d.speaker === 'team' ? 'team' : d.advisor as BotId,
    ...(ROUTED.includes(d.routedBy as string) ? { routedBy: d.routedBy as AnswerMeta['routedBy'] } : {}), advisorRole: str(d.advisorRole), modelLabel: str(d.modelLabel), company: str(d.company), preview: d.preview === true,
    intensity: (INTENSITIES as readonly unknown[]).includes(d.intensity) ? d.intensity as Intensity : null,
    intensityChosenBy: d.intensityChosenBy === 'person' ? 'person' : 'auto',
    switchedFromLabel: text(d.switchedFromLabel), price: typeof credits.charged === 'number' ? credits.charged : null,
    removed: num(obj(d.numbers).removed, 0), cutShort: d.finishReason === 'length',
    ...(Array.isArray(d.skillsUsed) ? { skillsUsed: d.skillsUsed.filter((x): x is string => typeof x === 'string').slice(0, 3) } : {}),
  }
}
function readingOf(v: unknown): PhotoReading | null {
  if (!v || typeof v !== 'object') return null
  const p = obj(v)
  return { seen: str(p.seen), readable: p.readable === true, figures: list(p.figures).filter(f => text(f.label) && typeof f.value === 'number' && Number.isFinite(f.value)).slice(0, 12).map(f => ({ label: str(f.label).slice(0, 40), value: f.value as number, unit: (UNITS.includes(f.unit as string) ? f.unit : 'count') as Unit })) }
}

export const UNREADABLE = 'Drift’s server sent back something this page could not read, so no answer is shown.'
export const UNREACHABLE = 'Drift could not reach its server. Check your connection and try again.'

/** Turns the server's reply into something the screen can show. */
export function readReply(status: number, body: unknown): ChatResult {
  const d = obj(body), credits = readCredits(d.credits)
  if (d.ok !== true) return { kind: 'problem', code: str(d.error, status === 404 || status === 503 ? 'not_configured' : 'unreadable'), message: text(d.message) ?? (status === 404 ? 'The AI advisors are not available right now. Nothing was sent to an AI.' : UNREADABLE), credits }
  const meta = metaOf(d)
  if (meta && d.kind === 'answer' && text(d.text)) return { kind: 'answer', text: str(d.text), meta, photo: readingOf(d.photo), credits }
  if (meta && d.kind === 'tool_request' && text(d.requestId)) {
    const asked = list(d.toolRequests).filter(r => isPluginId(r.tool)).slice(0, 3).map((r, i): AskedPlugin => ({ id: str(r.id, 'a' + (i + 1)), plugin: r.tool as AskedPlugin['plugin'], args: obj(r.args) }))
    return { kind: 'plugin_request', requestId: str(d.requestId), asked, meta, credits }
  }
  return { kind: 'problem', code: 'unreadable', message: UNREADABLE, credits }
}

/** The body the server expects. Card labels stay here: the server has its own list of names. */
export function bodyFor(r: ChatRequest, requestId: string): string {
  const { plugins, allowPluginRequests, ...rest } = r
  return JSON.stringify({ requestId, ...rest, allowToolRequests: allowPluginRequests, tools: plugins.map(p => ({ id: p.id, tool: p.plugin, origin: p.origin, inputs: p.inputs, figures: Object.fromEntries(p.figures.map(f => [f.key, f.value])) })) })
}
const expired = (code: string) => { if (code === 'session_expired' && typeof window !== 'undefined') window.dispatchEvent(new Event('drift-expired')) }

/**
 * What to offer after a problem. Nothing is sent again by itself.
 *   again   the same message can go again now
 *   change  something has to change first (sign in, agree, shorten, pick another model)
 *   later   today's free allowance or model is used up
 */
export function nextStep(code: string): 'again' | 'change' | 'later' {
  if (['allowance_used_up', 'shared_limit', 'personal_limit', 'not_configured', 'ledger_unavailable'].includes(code)) return 'later'
  if (['sign_in_required', 'session_expired', 'consent_required', 'too_large', 'bad_photo', 'model_unavailable', 'price_changed', 'invalid', 'forbidden'].includes(code)) return 'change'
  return 'again'
}

/**
 * Sends one message. Resolves to null when the person pressed stop. After a 'network' problem, send
 * again with the same `requestId`: if the first try did arrive, the server answers 'duplicate' and
 * charges nothing more. That first answer is not stored anywhere, so it can't be fetched later.
 */
export async function sendMessage(request: ChatRequest, signal: AbortSignal, fetchImpl: Fetch = plainFetch, requestId: string = crypto.randomUUID()): Promise<ChatResult | null> {
  try {
    const res = await fetchImpl(CHAT_ROUTE, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' }, body: bodyFor(request, requestId), signal })
    const result = readReply(res.status, await res.json().catch(() => null))
    if (result.kind === 'problem') expired(result.code)
    return result
  } catch {
    return signal.aborted ? null : { kind: 'problem', code: 'network', message: UNREACHABLE, credits: null }
  }
}

export type ClipResult = { ok: true; text: string; credits: Credits | null } | { ok: false; message: string; credits: Credits | null }
export async function sendClip(wav: Uint8Array<ArrayBuffer>, opts: { consent: string; providers: string[]; maxCredits: number; signal: AbortSignal }, fetchImpl: Fetch = plainFetch): Promise<ClipResult | null> {
  try {
    const res = await fetchImpl(TRANSCRIBE_ROUTE, {
      method: 'POST', credentials: 'same-origin', body: wav, signal: opts.signal,
      headers: { 'content-type': 'audio/wav', 'x-drift-request': 'intelligence', 'x-drift-request-id': crypto.randomUUID(), 'x-drift-consent-voice': opts.consent, 'x-drift-providers': opts.providers.join(','), 'x-drift-max-credits': String(opts.maxCredits) },
    })
    const d = obj(await res.json().catch(() => null)), credits = readCredits(d.credits)
    if (d.ok === true && text(d.text)) return { ok: true, text: str(d.text), credits }
    expired(str(d.error))
    return { ok: false, message: text(d.message) ?? (res.status === 404 ? 'Voice is not available right now. You can type instead.' : UNREADABLE), credits }
  } catch {
    return opts.signal.aborted ? null : { ok: false, message: UNREACHABLE, credits: null }
  }
}
