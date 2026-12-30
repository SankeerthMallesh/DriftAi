/**
 * Browser side of Drift's Workers AI route (/api/intelligence/ai). No screens here: the workspace
 * and builder can use it once the screens are ready. It never retries, and never replaces a failed
 * answer with a rule-based one. The message always says what happened and whether credits were used.
 */
import type { BotId } from '../types.ts'
import type { FailureCode, IntelligenceProvider, RunEvent, RunRequest } from './contracts.ts'
import { schemaHasSite } from './site/schema.ts'

export const WORKERS_AI_CONSENT = 'drift-workers-ai-consent-1'
export type Difficulty = 'easy' | 'medium' | 'hard'
export type AiTask = 'advisor' | 'site'
export type Speaker = BotId | 'team'
/** 'auto' picks the specialist from the message; 'team' is the general assistant. */
export type AdvisorChoice = Speaker | 'auto'
/** One line of the shared business chat. `advisor` says who wrote an earlier reply. */
export interface ChatLine { role: 'user' | 'assistant'; content: string; advisor?: Speaker }

export interface Credits {
  grant: number
  used: number
  remaining: number
  expired: boolean
  expiresAt: string | null
  resetsAt: string | null
}
export interface AiModel {
  id: string
  label: string
  note: string
  available: boolean
  /** Empty for a kind of work this model isn't used for. */
  credits: Record<AiTask, Record<Difficulty, number>>
  /** Can look at a photo. */
  photos?: boolean
  tasks?: AiTask[]
}
export interface AiAdvisor { id: Speaker; role: string; covers: string; avatar: BotId }
export interface AiStatus {
  ready: boolean
  advisors: AiAdvisor[]
  models: AiModel[]
  /** What "auto" costs per kind of work: its usual price and the most it can be (when its first
   *  model is busy). null inside means no model is usable for that work right now. */
  autoCredits: Record<AiTask, Record<Difficulty, { usual: number; most: number } | null>> | null
  /** What a question or a short answer costs when no website draft was written. */
  shortReply: number
  trial: { grant: number; expiryDays: number; reset: 'none' | 'monthly' } | null
  signedIn: boolean
  /** The sign-in couldn't be checked just now (not the same as signed out). */
  signInCheckFailed: boolean
  credits: Credits | null
  shared: { state: 'ok' | 'low' | 'used_up'; resetsAt: string } | null
  /** Price of a message with a photo, or null when no model can look at one right now. */
  photoCredits?: Record<Difficulty, number> | null
  /** Speech to text, or null when it is off. */
  voice?: { maxSeconds: number; secondsPerCredit: number; credits: number } | null
}

/** Whether a business question can be answered right now: credits left, today's shared allowance open, a model available. */
export const chatCanAnswer = (s: AiStatus) => !(s.credits && (s.credits.expired || s.credits.remaining < 1))
  && s.shared?.state !== 'used_up' && !(s.autoCredits && !Object.values(s.autoCredits.advisor).some(Boolean))

export const AI_STATUS_OFF: AiStatus = { ready: false, advisors: [], models: [], autoCredits: null, shortReply: 1, trial: null, signedIn: false, signInCheckFailed: false, credits: null, shared: null }

/** The one licence that asks for a visible credit. Shown wherever that model may answer. See MODEL-LICENCES.md. */
export const licenceCredit = (alias: string | null | undefined) => (alias?.startsWith('llama') ? 'Built with Llama' : '')

/** Any failure means "not ready". */
export async function fetchAiStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<AiStatus> {
  try {
    const res = await fetchImpl('/api/intelligence/ai', { credentials: 'same-origin' })
    const d = (await res.json()) as Partial<AiStatus>
    if (!res.ok || d.ready !== true || !Array.isArray(d.models)) return AI_STATUS_OFF
    return { ready: true, advisors: Array.isArray(d.advisors) ? d.advisors : [], models: d.models, autoCredits: d.autoCredits ?? null, shortReply: Number.isInteger(d.shortReply) ? d.shortReply! : 1, trial: d.trial ?? null, signedIn: d.signedIn === true, signInCheckFailed: d.signInCheckFailed === true, credits: d.credits ?? null, shared: d.shared ?? null, photoCredits: d.photoCredits ?? null, voice: d.voice ?? null }
  } catch {
    return AI_STATUS_OFF
  }
}

/**
 * What one website message can cost with this choice ('auto' or a model id): the cheapest and the
 * dearest. The server picks the exact price from the request, and it is never above `max`.
 * null means that choice can't be used right now.
 */
export function sitePriceRange(status: AiStatus, model: string): { min: number; max: number } | null {
  const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0
  const pairs: Array<{ usual: unknown; most: unknown }> = model === 'auto'
    ? Object.values(status.autoCredits?.site ?? {}).filter(p => p !== null)
    : Object.values(status.models.find(m => m.id === model && m.available)?.credits.site ?? {}).map(n => ({ usual: n, most: n }))
  const ok = pairs.filter(p => whole(p.usual) && whole(p.most))
  if (!ok.length) return null
  // One message can be two paid calls: a short reply that Drift's checks turn down, then the draft.
  const extra = whole(status.shortReply) ? status.shortReply : 0
  return { min: Math.min(...ok.map(p => p.usual as number)), max: Math.max(...ok.map(p => p.most as number)) + extra }
}

/** What a first website costs with this choice (the server never prices a new site as a small edit). */
export function newSitePrice(status: AiStatus, model: string): number | null {
  const n = model === 'auto' ? status.autoCredits?.site.medium?.usual : status.models.find(m => m.id === model && m.available)?.credits.site.medium
  return Number.isInteger(n) && (n as number) > 0 ? (n as number) : null
}

export interface PickCheck {
  range: { min: number; max: number } | null
  /** Credits a first website needs with this choice. Drift may ask a few questions first, which costs a short reply. */
  need: number | null
  /** The balance doesn't cover even the cheapest message. */
  short: boolean
  /** The balance doesn't cover a first website. */
  tooFew: boolean
  /** Everyone's shared daily allowance is used up. */
  sharedOut: boolean
  /** "Turn on" must stay off. */
  blocked: boolean
}

/**
 * Whether this choice can be turned on with the credits the person has. `aiDraft`: an AI-written
 * site is open, so the next message can be a small edit that costs less than a first website.
 */
export function pickCheck(status: AiStatus, model: string, aiDraft: boolean): PickCheck {
  const range = sitePriceRange(status, model)
  const left = status.credits
  const price = range ? newSitePrice(status, model) : null
  const ask = Number.isInteger(status.shortReply) && status.shortReply > 0 ? status.shortReply : 0
  const need = price === null ? null : price + (aiDraft ? 0 : ask)
  const sharedOut = status.shared?.state === 'used_up'
  const short = !!left && !!range && left.remaining < range.min
  const tooFew = !!left && need !== null && left.remaining < need
  return { range, need, short, tooFew, sharedOut, blocked: !range || sharedOut || !left || left.expired || short || (tooFew && !aiDraft) }
}

const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const plural = (n: number) => `${n} trial credit${n === 1 ? '' : 's'}`

/** One plain sentence or two about what is left. */
export function creditText(c: Credits): string {
  if (c.expired) return `Your trial credits expired${c.expiresAt ? ` on ${dayText(c.expiresAt)}` : ''}. You can still edit by hand.`
  const again = c.resetsAt ? ` You get ${c.grant} new ones on ${dayText(c.resetsAt)}.` : ''
  if (c.remaining === 0) return `You’ve used all ${plural(c.grant)}.${again} You can still edit by hand.`
  return `${c.remaining} of ${plural(c.grant)} left.${again || (c.expiresAt ? ` They expire on ${dayText(c.expiresAt)}.` : '')}`
}

export interface AskOptions {
  /** The person saw where the message goes and what it costs, and pressed send. */
  approved: boolean
  /** The most credits this may use: the price that was on screen. */
  maxCredits: number
  /** Business chat only. Default 'auto'. */
  advisor?: AdvisorChoice
  model?: string
  difficulty?: Difficulty | 'auto'
  onCredits?: (credits: Partial<Credits> & { price?: number; charged?: number }) => void
  /** Which model really answered, and which one it replaced when that was busy. */
  onModel?: (label: string, switchedFrom: string | null) => void
  /**
   * A request was sent and no answer came back (stopped, or the connection dropped). The server may
   * still finish it and charge. `free`: it was the free correction, so nothing more can be charged.
   */
  onUnanswered?: (free: boolean) => void
}

export type ChatResult =
  | { ok: true; text: string; advisor: Speaker; advisorRole: string; avatar: BotId; chosenBy: 'you' | 'topic' | 'follow_up' | 'general'; modelLabel: string; switchedFrom: string | null; finishReason: 'stop' | 'length'; credits: Partial<Credits> & { price: number; charged: number } }
  | { ok: false; error: string; message: string; credits?: Partial<Credits> & { price?: number; charged?: number } }

export type HeardResult = { ok: true; text: string; credits?: Partial<Credits> & { charged?: number } } | { ok: false; error: string; message: string; credits?: Partial<Credits> }

/** One recording to text. `approved`: the person agreed to send recordings and saw the price. */
export async function transcribeSpeech(wav: Blob, approved: boolean, signal?: AbortSignal, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<HeardResult> {
  if (!approved) return { ok: false, error: 'consent_required', message: 'Sending a recording needs your approval.' }
  try {
    const res = await fetchImpl('/api/intelligence/dictate', {
      method: 'POST', credentials: 'same-origin', body: wav, signal,
      headers: { 'content-type': 'audio/wav', 'x-drift-request': 'intelligence', 'x-drift-request-id': `v_${crypto.randomUUID()}`, 'x-drift-consent': WORKERS_AI_CONSENT },
    })
    const d = await res.json() as HeardResult
    if (res.ok && d.ok === true && typeof d.text === 'string') return d
    const bad = d as { error?: string; message?: string; credits?: Partial<Credits> }
    return { ok: false, error: bad.error ?? 'failed', message: bad.message ?? 'Voice is unavailable right now.', credits: bad.credits }
  } catch {
    return signal?.aborted ? { ok: false, error: 'canceled', message: 'Stopped.' } : { ok: false, error: 'offline', message: 'Drift couldn’t be reached. Check your connection.' }
  }
}

/** One message in the unified business chat. Send the recent lines (at most 12), newest last. */
export async function askBusinessChat(lines: ChatLine[], o: Pick<AskOptions, 'approved' | 'maxCredits' | 'advisor' | 'model' | 'difficulty'> & { photo?: string; spoken?: boolean }, signal?: AbortSignal, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<ChatResult> {
  if (!o.approved) return { ok: false, error: 'consent_required', message: 'Using Cloudflare’s AI needs your approval for this message.' }
  try {
    const res = await fetchImpl('/api/intelligence/ai', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' },
      body: JSON.stringify({ requestId: `r_${crypto.randomUUID()}`, task: 'advisor', advisor: o.advisor ?? 'auto', model: o.model ?? 'auto', difficulty: o.difficulty ?? 'auto', consentVersion: WORKERS_AI_CONSENT, maxCredits: o.maxCredits, messages: lines.slice(-12), ...(o.photo ? { photo: o.photo } : {}), ...(o.spoken ? { spoken: true } : {}) }),
      signal,
    })
    const d = (await res.json()) as ChatResult
    if (res.ok && d.ok === true) return d
    const bad = d as { error?: string; message?: string; credits?: Partial<Credits> }
    return { ok: false, error: bad.error ?? 'failed', message: bad.message ?? 'The AI is unavailable right now.', credits: bad.credits }
  } catch {
    return signal?.aborted
      ? { ok: false, error: 'canceled', message: 'Stopped. If the AI had already started, that answer still counts.' }
      : { ok: false, error: 'offline', message: 'Drift couldn’t be reached. If the AI had already started, that answer may still count.' }
  }
}

const CODES: Record<string, FailureCode> = {
  sign_in_required: 'blocked', consent_required: 'blocked', price_changed: 'blocked',
  credits_used_up: 'quota', credits_expired: 'quota', shared_limit: 'quota', personal_daily_limit: 'quota',
  too_fast: 'capacity', busy: 'capacity', busy_provider: 'capacity', model_unavailable: 'capacity',
  timeout: 'deadline', invalid_output: 'invalid_output', not_configured: 'not_configured',
}

/**
 * One provider per turn. It plugs into runBuilderTurn and AdvisorSession.ask unchanged, so their
 * checks on prices, contact details and the owner's rules still apply to every answer.
 */
export class WorkersAiProvider implements IntelligenceProvider {
  readonly origin = 'free_cloud_ai' as const
  private options: AskOptions
  private fetchImpl: typeof fetch
  /** The last full website draft in this turn. If Drift's checks reject it, one fix is free. */
  private lastDraft: string | null = null
  /** Credits this message has used so far. `maxCredits` is a ceiling for the whole message. */
  private spent = 0

  constructor(options: AskOptions, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.options = options
    this.fetchImpl = fetchImpl
  }

  async prepare() {}
  async dispose() {}

  async *generate(request: RunRequest, signal: AbortSignal): AsyncGenerator<RunEvent> {
    const o = this.options
    if (!o.approved) {
      yield { kind: 'error', code: 'blocked', retryable: false, detail: 'Using Cloudflare’s AI needs your approval for this message.' }
      return
    }
    const task: AiTask = request.task === 'site' ? 'site' : 'advisor'
    const requestId = `r_${crypto.randomUUID()}`
    const repairOf = this.lastDraft
    this.lastDraft = null
    let res: Response
    try {
      res = await this.fetchImpl('/api/intelligence/ai', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' },
        body: JSON.stringify({
          requestId, task, model: o.model ?? 'auto', difficulty: o.difficulty ?? 'auto', consentVersion: WORKERS_AI_CONSENT, maxCredits: Math.max(0, o.maxCredits - this.spent),
          // The server writes its own instructions; anything marked "system" here is left out.
          messages: request.messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: m.content })),
          ...(task === 'site' ? { hasSite: schemaHasSite(request.jsonSchema) === true, ...(repairOf ? { repairOf } : {}) } : { advisor: o.advisor ?? 'auto' }),
        }),
        signal,
      })
    } catch {
      o.onUnanswered?.(repairOf !== null)
      yield { kind: 'error', code: signal.aborted ? 'canceled' : 'offline', retryable: false, detail: signal.aborted ? 'Stopped. If the AI had already started, that answer still counts.' : 'Drift couldn’t be reached. If the AI had already started, that answer may still count.' }
      return
    }
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string; message?: string; finishReason?: string; model?: string; modelLabel?: string; switchedFrom?: string | null; switchedFromLabel?: string | null; credits?: Partial<Credits> & { price?: number; charged?: number } }
    const before = this.spent
    if (typeof d.credits?.charged === 'number' && d.credits.charged > 0) this.spent += d.credits.charged
    if (d.credits) o.onCredits?.(d.credits)
    if (res.ok && d.ok === true && typeof d.text === 'string') {
      if (task === 'site' && d.credits?.price && d.credits.charged === d.credits.price) this.lastDraft = requestId
      o.onModel?.(d.modelLabel ?? 'Drift AI', d.switchedFromLabel ?? (d.switchedFrom ? 'The first choice' : null))
      yield { kind: 'complete', text: d.text, finishReason: d.finishReason ?? 'stop', modelId: d.model ?? request.modelId, origin: 'free_cloud_ai' }
      return
    }
    if (d.error === 'price_changed' && before > 0) {
      // An earlier call of this same message was charged, so "nothing was used" would be untrue.
      yield { kind: 'error', code: 'invalid_output', retryable: false, detail: 'Finishing this message would cost more than the most you were shown, so it stopped here.' }
      return
    }
    // The server speaks about this one call. When an earlier call of the same message was charged,
    // its "no credits were used" would be untrue for the message, so it is left out; the note after
    // the reply gives the total.
    const said = d.message ?? 'The AI is unavailable right now.'
    yield { kind: 'error', code: CODES[d.error ?? ''] ?? 'invalid_output', retryable: false, detail: before > 0 ? said.replace(/ ?(Your credits were not used\.|No credits were used\.|Nothing was sent or used\.)/g, '') : said }
  }
}
