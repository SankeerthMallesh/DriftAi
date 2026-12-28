/**
 * How hard to think about a message when the person leaves intensity on Auto. Plain rules, so choosing
 * never costs a model call. The screen and the server both use this file, so the price shown before
 * sending is the price charged.
 */
import type { Intensity } from './contract.ts'

const HARD_WORDS = /\b(compare|trade-?offs?|scenario|forecast|projection|strateg\w+|prioriti[sz]e|negotiat\w+|business plan|pros and cons|step[- ]by[- ]step|worst case|lease|loan|expand\w*|second (?:shop|store|location))\b/gi
const WHAT_IF = /\bwhat if\b|\bshould i\b|\bhow (?:do|can|should|much)\b|\bwhy\b/i
const FOLLOW_UP = /^\s*(?:and|so|but|why|why not|how so|go on|tell me more|explain|what about|then)\b/i

export function intensityFor(text: string, previous: Intensity | null = null): Intensity {
  const t = text.trim()
  const signals = new Set((t.match(HARD_WORDS) ?? []).map(w => w.toLowerCase())).size
  const numbers = (t.match(/\d[\d,.]*/g) ?? []).length
  const questions = (t.match(/\?/g) ?? []).length
  if (signals >= 2 || t.length > 900 || questions >= 3 || (signals >= 1 && numbers >= 3)) return 'deep'
  if (signals || t.length > 160 || numbers >= 3 || questions === 2 || WHAT_IF.test(t)) return 'balanced'
  // "Why not?" after a careful answer deserves the same care, but never the dearest kind by itself.
  if (previous && previous !== 'quick' && FOLLOW_UP.test(t)) return 'balanced'
  return 'quick'
}
