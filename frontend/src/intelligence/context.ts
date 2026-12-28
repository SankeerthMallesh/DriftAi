/**
 * Bounded, isolated prompt context and the constraint ledger.
 *
 * Token budgeting: this is a PRE-CHECK only. The exact limit is enforced by WebLLM itself, which
 * tokenizes the real prompt and throws a context-window error that we map to a "narrow it down"
 * message (never silent truncation). The pre-check estimates tokens as UTF-8 bytes / 2 plus the chat
 * template's special tokens. Qwen's byte-level BPE averages ~4 bytes per token on English text and
 * ~3 on JSON, so /2 is deliberately generous; it only exists to refuse obviously oversized requests
 * before spending time. (An earlier 1-byte-per-token bound refused every real site request.)
 */
import type { ChatMessage } from './contracts.ts'

const enc = new TextEncoder()
const TEMPLATE_TOKENS_PER_MESSAGE = 8
const TEMPLATE_TOKENS_BASE = 16
const BYTES_PER_TOKEN_FLOOR = 2

export function upperBoundPromptTokens(messages: ReadonlyArray<ChatMessage>): number {
  let bytes = 0
  for (const m of messages) bytes += enc.encode(m.content).length
  return TEMPLATE_TOKENS_BASE + messages.length * TEMPLATE_TOKENS_PER_MESSAGE + Math.ceil(bytes / BYTES_PER_TOKEN_FLOOR)
}

// ───────── Constraint ledger ─────────

export type ConstraintKind = 'forbid_prices' | 'forbid_phone' | 'forbid_email' | 'no_price_change' | 'only_headline'
export type ConstraintScope = 'site' | 'advisor' | 'shared'

export interface Constraint {
  id: string
  kind: ConstraintKind
  text: string
  scope: ConstraintScope
  sourceTurn: string
  /** 'turn' constraints apply only to the turn that stated them. */
  lifecycle: 'persistent' | 'turn'
  active: boolean
  supersededBy?: string
}

const RULES: Array<{ kind: ConstraintKind; scope: ConstraintScope; lifecycle: Constraint['lifecycle']; text: string; re: RegExp }> = [
  { kind: 'forbid_prices', scope: 'site', lifecycle: 'persistent', text: 'No prices on the site', re: /\b(no|without|don'?t (show|list|include|add|put)|never (show|list|include))\s+(any\s+)?(prices?|pricing|rates?|costs?)\b/i },
  { kind: 'forbid_phone', scope: 'site', lifecycle: 'persistent', text: 'No phone numbers', re: /\b(no|without|don'?t (show|list|include|add|put))\s+(any\s+)?(phone|telephone)( numbers?)?\b/i },
  { kind: 'forbid_email', scope: 'site', lifecycle: 'persistent', text: 'No email addresses', re: /\b(no|without|don'?t (show|list|include|add|put))\s+(any\s+)?e-?mail( address(es)?)?\b/i },
  { kind: 'no_price_change', scope: 'shared', lifecycle: 'persistent', text: 'Do not change prices', re: /\b(without|no|not|don'?t|never)\s+(chang\w*|rais\w*|lower\w*|cut\w*|touch\w*|adjust\w*|discount\w*)\s+(my |our |the |any )?(prices?|pricing)\b|\bkeep (my |our |the )?prices? (the same|as is|unchanged)\b/i },
  { kind: 'only_headline', scope: 'site', lifecycle: 'turn', text: 'Change only the headline', re: /\b(only|just)\b.{0,30}\b(headline|main heading|hero heading|title)\b|\b(headline|main heading)\b.{0,30}\b(only|nothing else)\b/i },
]

const REMOVALS: Array<{ kind: ConstraintKind; re: RegExp }> = [
  { kind: 'forbid_prices', re: /\b(you can|ok to|okay to|go ahead and|now)\s+(show|add|include|list)\s+(the\s+)?(prices?|pricing)\b|\b(remove|drop|lift|cancel)\s+the\s+no[- ]prices?\s+rule\b/i },
  { kind: 'forbid_phone', re: /\b(you can|ok to|okay to|now)\s+(show|add|include)\s+(a |the |my )?phone\b|\b(remove|drop|lift)\s+the\s+no[- ]phone\s+rule\b/i },
  { kind: 'forbid_email', re: /\b(you can|ok to|okay to|now)\s+(show|add|include)\s+(an |the |my )?e-?mail\b/i },
  { kind: 'no_price_change', re: /\b(you can|ok to|okay to|now)\s+(change|raise|lower|adjust)\s+(the\s+|my\s+)?prices?\b|\bprice changes are (fine|ok|okay|allowed)\b/i },
]

/** Words that ask for something an active constraint forbids. Used to clarify instead of guessing. */
const CONFLICTS: Array<{ kind: ConstraintKind; re: RegExp }> = [
  { kind: 'forbid_prices', re: /\b(add|show|include|list|put)\b.{0,20}\b(prices?|pricing( table| section)?|rates)\b/i },
  { kind: 'forbid_phone', re: /\b(add|show|include|put)\b.{0,20}\bphone\b/i },
  { kind: 'no_price_change', re: /\b(should i|can i|let'?s|help me)\s+(raise|lower|cut|change|discount)\b.{0,15}\bprices?\b/i },
]

export class ConstraintLedger {
  private items: Constraint[] = []
  private seq = 0

  constructor(initial: Constraint[] = []) {
    this.items = initial.map(c => ({ ...c }))
    this.seq = initial.length
  }

  all(): Constraint[] {
    return this.items.map(c => ({ ...c }))
  }

  active(scope?: 'site' | 'advisor'): Constraint[] {
    return this.items.filter(c => c.active && (!scope || c.scope === scope || c.scope === 'shared'))
  }

  has(kind: ConstraintKind): boolean {
    return this.items.some(c => c.active && c.kind === kind)
  }

  /**
   * Read a user turn. Returns constraints added and removed, and any conflict that needs a
   * clarifying question (the conflicting request must not silently override a constraint).
   */
  observe(text: string, turnId: string): { added: Constraint[]; removed: Constraint[]; conflict: Constraint | null } {
    // Turn-scoped constraints from an earlier turn expire now.
    for (const c of this.items) if (c.active && c.lifecycle === 'turn' && c.sourceTurn !== turnId) c.active = false
    const removed: Constraint[] = []
    for (const r of REMOVALS) {
      if (!r.re.test(text)) continue
      for (const c of this.items) {
        if (c.active && c.kind === r.kind) {
          c.active = false
          c.supersededBy = turnId
          removed.push({ ...c })
        }
      }
    }
    const added: Constraint[] = []
    for (const r of RULES) {
      if (!r.re.test(text) || removed.some(c => c.kind === r.kind)) continue
      if (this.items.some(c => c.active && c.kind === r.kind)) continue
      const c: Constraint = { id: `c${++this.seq}`, kind: r.kind, text: r.text, scope: r.scope, sourceTurn: turnId, lifecycle: r.lifecycle, active: true }
      this.items.push(c)
      added.push({ ...c })
    }
    let conflict: Constraint | null = null
    for (const k of CONFLICTS) {
      if (!k.re.test(text)) continue
      const existing = this.items.find(c => c.active && c.kind === k.kind && c.sourceTurn !== turnId)
      if (existing) {
        conflict = { ...existing }
        break
      }
    }
    return { added, removed, conflict }
  }

  /** Explicit removal from the UI (the user tapped ✕ on a constraint chip). */
  remove(id: string, turnId = 'ui'): Constraint | null {
    const c = this.items.find(x => x.id === id && x.active)
    if (!c) return null
    c.active = false
    c.supersededBy = turnId
    return { ...c }
  }

  describe(scope: 'site' | 'advisor'): string {
    const list = this.active(scope)
    return list.length ? list.map(c => `- ${c.text}`).join('\n') : '- (none)'
  }
}

// ───────── Shared content patterns (deterministic checks) ─────────

export const PRICE_RE = /(?:[$€£¥]\s?\d[\d,]*(?:\.\d+)?)|(?:\b\d+(?:[.,]\d+)?\s?(?:usd|eur|gbp|dollars?|euros?|pounds?)\b)|(?:\b(?:price|pricing|costs?)\s*(?:is|are|:|from|starts? at)\s*\d)/i
export const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/
export const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i

/** Number patterns that look like a phone number and are not: opening hours, dates, spans of years, lists of amounts. */
const NOT_A_PHONE = [
  /\b(?:[01]?\d|2[0-4])[.:][0-5]\d\s*-\s*(?:[01]?\d|2[0-4])[.:][0-5]\d(?!\d)/g,
  /\b(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2}(?!\d)/g,
  /\b\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}(?!\d)/g,
  /\b(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}(?!\d)/g,
  /\b\d{1,4}\.\d{2}(?:\s+\d{1,4}\.\d{2})+(?![\d.])/g,
]
/** Phone numbers in one piece of text. "Open 9.00 - 17.30" has none, although PHONE_RE matches it. */
export function findPhones(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    const rest = NOT_A_PHONE.reduce((t, re) => t.replace(re, m => '|'.repeat(m.length)), line)
    for (const m of rest.match(new RegExp(PHONE_RE.source, 'g')) ?? []) if (m.replace(/\D/g, '').length >= 7) out.push(m)
    for (const m of rest.match(/(?<![\d.-])\d{3}[-.]\d{4}(?![.-]?\d)/g) ?? []) if (!out.some(x => x.includes(m))) out.push(m)
  }
  return out
}

/** True when a line only repeats a rule the person set ("No prices or phone numbers"). It is an
 *  instruction to Drift, not something for the page. */
export function echoesRule(text: string, active: ReadonlySet<ConstraintKind>): boolean {
  return text.trim().length <= 80 && RULES.some(r => r.kind.startsWith('forbid_') && active.has(r.kind) && r.re.test(text))
}
