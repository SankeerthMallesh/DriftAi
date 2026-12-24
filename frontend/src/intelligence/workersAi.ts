/**
 * Browser side of Drift's Workers AI route (/api/intelligence/ai). No screens here: the workspace
 * and builder can use it once the screens are ready. It never retries, and never replaces a failed
 * answer with a rule-based one. The message always says what happened and whether credits were used.
 */
import type { BotId } from '../types.ts'
import type { FailureCode, IntelligenceProvider, RunEvent, RunRequest } from './contracts.ts'
import { builderTurnSchema } from './site/schema.ts'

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
  credits: Record<AiTask, Record<Difficulty, number>>
}
export interface AiAdvisor { id: Speaker; role: string; covers: string; avatar: BotId }
export interface AiStatus {
  ready: boolean
  advisors: AiAdvisor[]
  models: AiModel[]
  signedIn: boolean
  credits: Credits | null
  shared: { state: 'ok' | 'low' | 'used_up'; resetsAt: string } | null
}

const OFF: AiStatus = { ready: false, advisors: [], models: [], signedIn: false, credits: null, shared: null }

/** Any failure means "not ready". */
export async function fetchAiStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<AiStatus> {
  try {
    const res = await fetchImpl('/api/intelligence/ai', { credentials: 'same-origin' })
    const d = (await res.json()) as Partial<AiStatus>
    if (!res.ok || d.ready !== true || !Array.isArray(d.models)) return OFF
    return { ready: true, advisors: Array.isArray(d.advisors) ? d.advisors : [], models: d.models, signedIn: d.signedIn === true, credits: d.credits ?? null, shared: d.shared ?? null }
  } catch {
    return OFF
  }
}

const dayText = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const plural = (n: number) => `${n} trial credit${n === 1 ? '' : 's'}`

/** One plain sentence or two about what is left. */
export function creditText(c: Credits): string {
  if (c.expired) return `Your trial credits expired${c.expiresAt ? ` on ${dayText(c.expiresAt)}` : ''}. The calculators and built-in templates still work.`
  const again = c.resetsAt ? ` You get ${c.grant} new ones on ${dayText(c.resetsAt)}.` : ''
  if (c.remaining === 0) return `You’ve used all ${plural(c.grant)}.${again} The calculators and built-in templates still work.`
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
}

export type ChatResult =
  | { ok: true; text: string; advisor: Speaker; advisorRole: string; avatar: BotId; chosenBy: 'you' | 'topic' | 'follow_up' | 'general'; modelLabel: string; switchedFrom: string | null; finishReason: 'stop' | 'length'; credits: Partial<Credits> & { price: number; charged: number } }
  | { ok: false; error: string; message: string; credits?: Partial<Credits> & { price?: number; charged?: number } }

/** One message in the unified business chat. Send the recent lines (at most 12), newest last. */
export async function askBusinessChat(lines: ChatLine[], o: Pick<AskOptions, 'approved' | 'maxCredits' | 'advisor' | 'model' | 'difficulty'>, signal?: AbortSignal, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<ChatResult> {
  if (!o.approved) return { ok: false, error: 'consent_required', message: 'Using Cloudflare’s AI needs your approval for this message.' }
  try {
    const res = await fetchImpl('/api/intelligence/ai', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' },
      body: JSON.stringify({ requestId: `r_${crypto.randomUUID()}`, task: 'advisor', advisor: o.advisor ?? 'auto', model: o.model ?? 'auto', difficulty: o.difficulty ?? 'auto', consentVersion: WORKERS_AI_CONSENT, maxCredits: o.maxCredits, messages: lines.slice(-12) }),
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
          requestId, task, model: o.model ?? 'auto', difficulty: o.difficulty ?? 'auto', consentVersion: WORKERS_AI_CONSENT, maxCredits: o.maxCredits,
          // The server writes its own instructions; anything marked "system" here is left out.
          messages: request.messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: m.content })),
          ...(task === 'site' ? { hasSite: request.jsonSchema === builderTurnSchema(true), ...(repairOf ? { repairOf } : {}) } : { advisor: o.advisor ?? 'auto' }),
        }),
        signal,
      })
    } catch {
      yield { kind: 'error', code: signal.aborted ? 'canceled' : 'offline', retryable: false, detail: signal.aborted ? 'Stopped. If the AI had already started, that answer still counts.' : 'Drift couldn’t be reached. If the AI had already started, that answer may still count.' }
      return
    }
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string; message?: string; finishReason?: string; model?: string; modelLabel?: string; switchedFrom?: string | null; credits?: Partial<Credits> & { price?: number; charged?: number } }
    if (d.credits) o.onCredits?.(d.credits)
    if (res.ok && d.ok === true && typeof d.text === 'string') {
      if (task === 'site' && d.credits?.price && d.credits.charged === d.credits.price) this.lastDraft = requestId
      o.onModel?.(d.modelLabel ?? d.model ?? 'AI', d.switchedFrom ?? null)
      yield { kind: 'complete', text: d.text, finishReason: d.finishReason ?? 'stop', modelId: d.model ?? request.modelId, origin: 'free_cloud_ai' }
      return
    }
    yield { kind: 'error', code: CODES[d.error ?? ''] ?? 'invalid_output', retryable: false, detail: d.message ?? 'The AI is unavailable right now.' }
  }
}
