/**
 * What the advisor chat screen and its server agree on. Types and constants only: no logic, no React,
 * so the server and the tests can import it as it is. Prices, model names and company names are never
 * written here. They come from the server's status reply, so the screen can't promise something stale.
 */
import type { BotId, Inputs } from '../../types.ts'

export const CHAT_ROUTE = '/api/intelligence/chat'
export const TRANSCRIBE_ROUTE = '/api/intelligence/transcribe'

export const INTENSITIES = ['quick', 'balanced', 'deep'] as const
export type Intensity = typeof INTENSITIES[number]
/** The names customers see. Which model answers behind each one is the server's business. */
export const TIER_NAME: Record<Intensity, string> = { quick: 'Deep', balanced: 'Flow', deep: 'Spark' }
export type IntensityChoice = Intensity | 'auto'
export type AdvisorChoice = BotId | 'auto'
/**
 * Who the person is talking to.
 *   'auto'   Free chat: Drift picks the advisor who knows the topic, and says why
 *   'team'   the whole Team: one answer that weighs every advisor's side (one model, one price)
 *   a bot    that specialist, always
 */
export type ChatTarget = AdvisorChoice | 'team'
export type Speaker = BotId | 'team'
export type RoutedBy = 'you' | 'topic' | 'follow_up' | 'general'

export const PLUGIN_IDS = ['my_numbers', 'break_even', 'what_if', 'best_price', 'ad_spend', 'add_up', 'compare'] as const
export type PluginId = typeof PLUGIN_IDS[number]

export const MAX_CHARS = 4000
export const MAX_MESSAGES = 12
export const MAX_INPUT_BYTES = 12_000
export const MAX_PLUGINS_PER_MESSAGE = 4
export const MAX_ASKED = 3
export const MAX_SHARED = 24
export const MAX_SHARED_CHARS = 240

/**
 * Something the person confirmed about their business. Every advisor and every model gets the same
 * list, in every conversation. Only the person adds to it: an advisor's reply never does.
 */
export type SharedKind = 'fact' | 'goal' | 'limit' | 'decision'
export interface SharedNote { kind: SharedKind; text: string }

export type Unit = 'money' | 'count' | 'percent' | 'ratio' | 'days'
export interface Figure { key: string; label: string; value: number; unit: Unit }
export type PluginOrigin = 'auto' | 'picked' | 'asked'
/** One calculator result. Made only by plugins.ts, never by a model. */
export interface PluginCard { id: string; plugin: PluginId; origin: PluginOrigin; inputs: Record<string, number>; figures: Figure[]; note?: string }

export interface Company { id: string; name: string; keeps: string }
export interface Credits { allowance: number; used: number; remaining: number; resetsAt: string }
export interface IntensityInfo { id: Intensity; label: string; blurb: string; price: number; open: boolean; retryAt: string | null; next: { company: string } | null }
export interface ModelInfo { alias: string; label: string; company: string; tier: string; price: number; sees: boolean; hears: boolean; preview: boolean; pickable: boolean; open: boolean; why: string | null; note: string }
export interface PhotoAbility { open: boolean; why: string | null; company: string; maxPhotos: number; maxBytes: number; maxSide: number; minSide: number; retryAt: string | null }
export interface VoiceAbility { open: boolean; why: string | null; company: string; maxSeconds: number; retryAt: string | null }

/** Why the chat can't answer with AI. An older server sends none of these, which reads as 'not_configured'. */
export const WHY = ['not_configured', 'switched_off', 'paused', 'sign_in_check_failed'] as const
export type Why = typeof WHY[number] | 'unreachable'

export interface ChatStatus {
  ready: boolean
  signedIn: boolean
  why?: Why
  /** Set only when the server takes skills with a message. */
  skills?: { max: number; maxChars: number }
  consent: { chat: string; photo: string; voice: string }
  companies: Company[]
  credits: Credits | null
  photoPrice: number
  voicePrice: number
  intensities: IntensityInfo[]
  models: ModelInfo[]
  photos: PhotoAbility
  voice: VoiceAbility
}

/** `by`: which advisor wrote an earlier answer, so the next one knows whose advice it is reading. */
export interface SentMessage { role: 'user' | 'assistant'; content: string; by?: Speaker }
export interface SentPhoto { type: 'image/jpeg'; width: number; height: number; data: string }
export interface ReadFigure { label: string; value: number; unit: Unit }

export interface ChatRequest {
  consent: { chat: string; photo?: string }
  providers: string[]
  advisor: ChatTarget
  /** What every advisor should know. Left out, the server treats it as empty. */
  shared?: SharedNote[]
  intensity: IntensityChoice
  model: string | null
  input: 'typed' | 'voice'
  messages: SentMessage[]
  photos: SentPhoto[]
  plugins: PluginCard[]
  figures: ReadFigure[]
  allowPluginRequests: boolean
  continues: string | null
  previous: { advisor: Speaker; intensity: Intensity } | null
  maxCredits: number
  /** Only when the server's status offered it. */
  skills?: { name: string; text: string }[]
}

export interface AnswerMeta {
  /** Whose picture to show. For the Team this is the Virtual CFO's; `speaker` says it was the Team. */
  advisor: BotId
  /** Missing on answers saved before the Team could answer. */
  speaker?: Speaker
  routedBy?: RoutedBy
  advisorRole: string
  modelLabel: string
  company: string
  preview: boolean
  intensity: Intensity | null
  intensityChosenBy: 'auto' | 'person'
  switchedFromLabel: string | null
  price: number | null
  removed: number
  cutShort: boolean
  skillsUsed?: string[]
}
export interface PhotoReading { seen: string; readable: boolean; figures: ReadFigure[] }
export interface AskedPlugin { id: string; plugin: PluginId; args: Record<string, unknown> }

export type ChatResult =
  | { kind: 'answer'; text: string; meta: AnswerMeta; photo: PhotoReading | null; credits: Credits | null }
  | { kind: 'plugin_request'; requestId: string; asked: AskedPlugin[]; meta: AnswerMeta; credits: Credits | null }
  | { kind: 'problem'; code: string; message: string; credits: Credits | null }

export type PlanKeyName = keyof Inputs
