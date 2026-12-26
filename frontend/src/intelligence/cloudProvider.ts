/**
 * OPTIONAL same-origin adapter for the free cloud route. Disabled unless the public display flag
 * is on AND the user gave consent for this turn AND the server says it is ready. Even then the
 * server re-checks every gate. Never retries, never falls back silently, never suggests upgrading.
 * (The website builder may call this twice for one message: its draft and one correction.)
 */
import type { IntelligenceProvider, RunEvent, RunRequest } from './contracts.ts'
import type { ClientFlags } from './router.ts'
import { builderTurnSchema } from './site/schema.ts'

export const CLOUD_CONSENT_VERSION = 'drift-cloud-consent-1'

export interface CloudTurnConsent {
  version: string
  /** Exactly what the user saw and approved leaving the device. */
  approvedText: string
}

/** Tells the server which site grammar the builder asked for, so it can use JSON Mode with it. */
function hasSiteOf(request: RunRequest): { hasSite?: boolean } {
  if (request.task !== 'site' || !request.jsonSchema) return {}
  if (request.jsonSchema === builderTurnSchema(true)) return { hasSite: true }
  if (request.jsonSchema === builderTurnSchema(false)) return { hasSite: false }
  return {}
}

export interface CloudStatus {
  ready: boolean
  modelAlias: string | null
  /** Which company runs the model, so the chat can say where messages go. */
  provider?: 'groq' | 'google' | 'cloudflare' | null
  /** A second free cloud AI tried when the first is busy (Google's free tier). */
  fallback?: 'google' | null
}

/** Asks the server whether the free cloud route is configured. Any failure means "not ready". */
export async function fetchCloudStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<CloudStatus> {
  try {
    const res = await fetchImpl('/api/intelligence/capabilities', { credentials: 'same-origin' })
    const data = (await res.json()) as { freeCloud?: { ready?: unknown; modelAlias?: unknown; provider?: unknown; fallback?: unknown } }
    const ready = res.ok && data.freeCloud?.ready === true && typeof data.freeCloud.modelAlias === 'string'
    return { ready, modelAlias: ready ? (data.freeCloud!.modelAlias as string) : null, provider: ready ? (data.freeCloud!.provider === 'groq' || data.freeCloud!.provider === 'google' ? data.freeCloud!.provider : 'cloudflare') : null, fallback: ready && data.freeCloud!.fallback === 'google' ? 'google' : null }
  } catch {
    return { ready: false, modelAlias: null, provider: null, fallback: null }
  }
}

/**
 * Wraps the cloud provider for a turn the person sent with the cloud option switched on: the send
 * button is the approval, and it covers that turn's model calls (the draft and at most one format
 * repair). Each call is approved for exactly the text it sends.
 */
export function approvedForTurn(cloud: CloudProvider): IntelligenceProvider {
  return {
    origin: cloud.origin,
    prepare: () => cloud.prepare(),
    dispose: () => cloud.dispose(),
    generate(request, signal) {
      const approvedText = request.messages.filter(m => m.role !== 'system').map(m => m.content).join('\n\n')
      cloud.grantConsentForNextTurn({ version: CLOUD_CONSENT_VERSION, approvedText })
      return cloud.generate(request, signal)
    },
  }
}

export class CloudProvider implements IntelligenceProvider {
  readonly origin = 'free_cloud_ai' as const
  private flags: ClientFlags
  private consent: CloudTurnConsent | null = null
  private fetchImpl: typeof fetch

  constructor(flags: ClientFlags, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.flags = flags
    this.fetchImpl = fetchImpl
  }

  /** Consent is single-use: it covers one turn only. */
  grantConsentForNextTurn(consent: CloudTurnConsent) {
    this.consent = consent
  }

  async prepare() {}
  async dispose() {}

  async *generate(request: RunRequest, signal: AbortSignal): AsyncGenerator<RunEvent> {
    const consent = this.consent
    this.consent = null
    if (!this.flags.freeCloudDisplay) {
      yield { kind: 'error', code: 'not_configured', retryable: false, detail: 'Free cloud AI is off.' }
      return
    }
    const outgoing = request.messages.filter(m => m.role !== 'system')
    if (!consent || consent.version !== CLOUD_CONSENT_VERSION || consent.approvedText !== outgoing.map(m => m.content).join('\n\n')) {
      yield { kind: 'error', code: 'blocked', retryable: false, detail: 'Cloud use needs your approval for this exact message.' }
      return
    }
    let res: Response
    try {
      res = await this.fetchImpl('/api/intelligence/free-chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' },
        body: JSON.stringify({ requestId: request.runId.replace(/[^A-Za-z0-9_-]/g, '').padEnd(8, '0').slice(0, 64), task: request.task, modelAlias: request.modelId, consentVersion: CLOUD_CONSENT_VERSION, messages: outgoing, maxOutputTokens: request.maxOutputTokens, ...hasSiteOf(request), ...(request.afterFormatRefusal ? { afterFormatRefusal: true } : {}) }),
        signal,
      })
    } catch {
      yield { kind: 'error', code: signal.aborted ? 'canceled' : 'offline', retryable: true }
      return
    }
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string; reason?: string; message?: string; formatRejected?: boolean }
    if (res.ok && typeof data.text === 'string') {
      yield { kind: 'complete', text: data.text, finishReason: 'stop', modelId: request.modelId, origin: 'free_cloud_ai', ...(data.formatRejected === true ? { formatRejected: true } : {}) }
      return
    }
    const code = res.status === 429 ? 'quota' : res.status === 503 ? (data.error === 'capacity' ? 'capacity' : 'not_configured') : res.status === 504 ? 'deadline' : res.status === 403 ? 'blocked' : 'invalid_output'
    // The host threw the answer away for its format and had no draft to hand back: the builder may ask once more.
    const formatRejected = res.status === 502 && data.error === 'invalid_output' && data.reason === 'format_rejected'
    yield { kind: 'error', code, retryable: false, detail: data.message ?? 'The free cloud model is unavailable. The local model still works.', ...(formatRejected ? { formatRejected: true } : {}) }
  }
}
