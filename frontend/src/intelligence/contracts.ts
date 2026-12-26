/**
 * Drift Intelligence contracts. Everything the rest of the feature agrees on lives here:
 * provenance labels, failure codes, run requests/events, provider interface and hard limits.
 *
 * Provenance is stamped by the transport adapter from the real transport, never from model text.
 */

/** Where an answer came from. The UI must show this label on every reply. */
export type Origin = 'local_ai' | 'free_cloud_ai' | 'deterministic' | 'fixture'

export type Task = 'site' | 'advisor' | 'general'

export type FailureCode =
  | 'unsupported_device'
  | 'download_failed'
  | 'storage_full'
  | 'gpu_lost'
  | 'capacity'
  | 'quota'
  | 'canceled'
  | 'deadline'
  | 'invalid_output'
  | 'blocked'
  | 'offline'
  | 'not_configured'

export type ChatRole = 'system' | 'user' | 'assistant'
export interface ChatMessage { role: ChatRole; content: string }

export interface RunRequest {
  runId: string
  task: Task
  modelId: string
  messages: ReadonlyArray<ChatMessage>
  maxOutputTokens: number
  deadlineMs: number
  /** Ask the engine for JSON mode. Output is still validated independently. */
  jsonMode?: boolean
  /** Optional JSON Schema (string) for grammar-constrained decoding. Validation still runs after. */
  jsonSchema?: string
  temperature?: number
  seed?: number
  /** Set by the website builder on its one correction call when the model's host refused the
   *  first draft for its format. The free cloud route then keeps this call away from its backup
   *  model: a format failure is never passed on to another model. */
  afterFormatRefusal?: boolean
}

export type RunEvent =
  | { kind: 'progress'; stage: string; fraction?: number }
  | { kind: 'delta'; text: string }
  | {
      kind: 'complete'
      text: string
      finishReason: string
      modelId: string
      origin: Origin
      /** This text is a draft the model's host refused for its format and handed back as it was. */
      formatRejected?: boolean
    }
  | {
      kind: 'error'
      code: FailureCode
      retryable: boolean
      detail?: string
      /** The model's host threw the answer away for breaking the output format and had nothing
       *  to hand back. The website builder may spend its one correction call on this; nothing
       *  else retries. */
      formatRejected?: boolean
    }

export interface PrepareOptions {
  onProgress?: (stage: string, fraction?: number) => void
  /** Separate, user-visible download/initialisation timeout. */
  downloadTimeoutMs?: number
}

export interface IntelligenceProvider {
  readonly origin: Origin
  prepare(modelId: string, signal: AbortSignal, options?: PrepareOptions): Promise<void>
  generate(request: RunRequest, signal: AbortSignal): AsyncIterable<RunEvent>
  dispose(): Promise<void>
}

export class IntelligenceError extends Error {
  readonly code: FailureCode
  readonly retryable: boolean
  constructor(code: FailureCode, message: string, retryable = false) {
    super(message)
    this.name = 'IntelligenceError'
    this.code = code
    this.retryable = retryable
  }
}

/** Hard limits from the handoff (section 8). Changing these changes the security envelope. */
export const LIMITS = {
  maxSections: 10,
  minSections: 3,
  maxItems: 6,
  maxFaqItems: 6,
  maxHeading: 120,
  maxBody: 800,
  maxItemTitle: 120,
  maxItemBody: 800,
  maxEdits: 12,
  maxAssumptions: 6,
  maxAssumptionLength: 240,
  maxReply: 1_500,
  maxQuestion: 400,
  maxName: 80,
  maxPurpose: 200,
  maxTitle: 120,
  maxDescription: 300,
  maxLinkLabel: 40,
  maxAggregateText: 24_000,
  maxRawOutputBytes: 64 * 1024,
  // Room for up to 5 inline AI pictures (each re-encoded to ≤ ~400 KB as a data: URL).
  maxRenderedHtmlBytes: 2_600_000,
  maxJsonDepth: 8,
  maxIdLength: 32,
  maxRevisions: 16,
  maxMessages: 40,
  maxUserMessage: 2_000,
} as const

/** Output-token budgets (handoff section 5 example defaults). */
// Richer designed sites (highlights, art, tags, prices) need ~1.5–2K tokens of JSON.
export const OUTPUT_BUDGET = { advisor: 384, siteCreate: 2_048, siteEdit: 768, general: 384 } as const

export const DEADLINES = {
  generationMs: 120_000,
  /** A whole new site is ~1,000-1,300 output tokens. The light model on an Apple GPU wrote 9-17
   *  tokens/s in real runs (2026-12-20), so 120 s cut off drafts that were nearly done. */
  siteCreateMs: 240_000,
  /** Model download + init. Large first downloads on slow links can legitimately take a while. */
  downloadMs: 30 * 60_000,
  cancelGraceMs: 3_000,
} as const

export const ORIGIN_LABEL: Record<Origin, string> = {
  local_ai: 'Local AI (on this device)',
  free_cloud_ai: 'Free cloud AI',
  deterministic: 'Calculator / app logic',
  fixture: 'Test fixture',
}
