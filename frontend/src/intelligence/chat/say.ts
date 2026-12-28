/** The sentences the chat screen shows about itself. No model is ever named here. */
import type { ChatStatus, Intensity, IntensityChoice, Why } from './contract.ts'
import { TIER_NAME } from './contract.ts'

export const LEVELS: { id: Intensity; about: string }[] = [
  { id: 'deep', about: 'Thinks longest. For hard decisions.' },
  { id: 'balanced', about: 'Some thought. For most questions.' },
  { id: 'quick', about: 'Short and fast. For small things.' },
]
export const levelName = (i: IntensityChoice) => i === 'auto' ? 'Auto' : TIER_NAME[i]
export const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`
export const clock = (iso: string | null): string => !iso || Number.isNaN(Date.parse(iso)) ? '' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

const REASON: Record<Why, string> = {
  not_configured: 'AI answers aren’t set up here yet.',
  switched_off: 'AI answers are switched off right now.',
  paused: 'AI answers are paused right now.',
  sign_in_check_failed: 'Drift couldn’t check your sign-in.',
  unreachable: 'Drift can’t reach its server.',
}
export const STANDARD = 'You’ll get Drift’s standard replies.'
export type Offer = 'signin' | 'retry' | 'online' | null

/** One line about where answers come from right now, and the one thing that would change it. Null when the AI answers. */
export function standing(status: ChatStatus | null, online: boolean): { text: string; offer: Offer } | null {
  if (!status) return null
  if (!status.ready) { const why = status.why ?? 'not_configured'; return { text: `${REASON[why]} ${STANDARD}`, offer: why === 'unreachable' || why === 'sign_in_check_failed' ? 'retry' : null } }
  if (!status.signedIn) return { text: `AI answers need a sign-in. ${STANDARD}`, offer: 'signin' }
  if (!online) return { text: `AI answers are off. ${STANDARD}`, offer: 'online' }
  return null
}
export function closedWhy(status: ChatStatus | null, ability: { why: string | null; retryAt: string | null }, what: 'Photos' | 'Voice'): string {
  if (!status) return 'Still checking what’s available.'
  if (!status.ready) return `${what} ${what === 'Photos' ? 'need' : 'needs'} AI answers. ${REASON[status.why ?? 'not_configured']}`
  if (!status.signedIn) return `Sign in to use ${what.toLowerCase()}.`
  return ability.retryAt ? `${what} will be back at ${clock(ability.retryAt)}.` : `${what} ${what === 'Photos' ? 'aren’t' : 'isn’t'} available right now.`
}

/**
 * True when a sentence does nothing but repeat the break-even number already shown large above it.
 * Anything that adds to it, such as a reason, a condition or a second number, is not a repeat.
 */
export function repeatsBreakEven(sentence: string, units: number): boolean {
  const said = sentence.match(/\d[\d,]*(?:\.\d+)?/g)?.map(n => Number(n.replace(/,/g, '')))
  if (said?.length !== 1 || said[0] !== units) return false
  const plain = sentence.toLowerCase().replace(/^to break[ -]even,\s*/, 'break even ').replace(/\d[\d,]*/, '')
  if (/[,;:]\s|\b(?:but|so|because|if|which|and|or|unless|until|before|after|by|only|not|now|already|than)\b|n[’']t\b/.test(plain)) return false
  return plain.split(/\s+/).length <= 16 && /\bbreak(?:s|ing)?[ -]?even\b|\b(?:need|have) to sell\b|\bmust sell\b/.test(plain)
}
