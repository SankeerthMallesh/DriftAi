/**
 * Takes prices, phone numbers, email addresses and street addresses that the person ruled out or
 * never gave out of a draft, in place, and says what went. One invented phone number used to cost
 * the person the whole draft, twice; now it costs the clause it stands in.
 *
 * Rules: it only removes, or puts the person's own words back. It never writes a new fact. Anything
 * it can't take out cleanly stays, and dataIssues (document.ts) then refuses the draft as before.
 */
import { echoesRule, findPhones, type Constraint, type ConstraintKind } from '../context.ts'
import { LIMITS } from '../contracts.ts'
import { KIND_RULES, unsupportedIn, type Item, type Section, type SiteDocument, type UnsupportedKind } from './document.ts'
import { HEADING_FOR, reachLine, sentences } from './invented.ts'

/** Asking people to ring or write, with no number or address to do it with. */
const CALL_US = /\b(?:call|phone|ring|text|whatsapp)\s+(?:us|me|now|today|ahead)\b|\bgive\s+(?:us|me)\s+a\s+(?:call|ring|buzz)\b|\b(?:by|over the|pick up the)\s+phone\b/i
const EMAIL_US = /\be-?mail\s+(?:us|me|now|today)\b|\b(?:send|drop)\s+(?:us|me)\s+an?\s+e-?mail\b|\b(?:by|via)\s+e-?mail\b/i
/** A clause that can't stand alone once the one after it is gone ("When your bike breaks down, call …"). */
const LEANS = /^(?:when|whenever|if|for|to|while|after|before|once|as|with|because|since|or|and|but|so)\b/i
const WHAT: Record<UnsupportedKind, [singular: string, plural: string]> = { price: ['a price', 'prices'], phone: ['a phone number', 'phone numbers'], email: ['an email address', 'email addresses'], address: ['an address', 'addresses'] }

const upper = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t)

export interface Support {
  /** The text with everything unsupported cut; '' when nothing of it can stay. */
  prose(text: string): string
  label(text: string): string
  /** What was cut so far, in plain sentences. */
  notes(): string[]
}

export function supportFor(constraints: ReadonlyArray<Constraint>, supplied: string): Support {
  const active = new Set<ConstraintKind>(constraints.filter(c => c.active).map(c => c.kind))
  const cut = new Map<UnsupportedKind, { count: number; forbidden: boolean }>()
  let echoed = false
  const count = (kind: UnsupportedKind, forbidden: boolean) => cut.set(kind, { count: (cut.get(kind)?.count ?? 0) + 1, forbidden })
  const ownPhones = findPhones(supplied)
  const mayCall = !active.has('forbid_phone') && (ownPhones.length > 0 || /\b(?:call|phone|telephone|ring|text|whatsapp)\b/i.test(supplied))
  const mayEmail = !active.has('forbid_email') && /\be-?mail\b|@/i.test(supplied)

  /** The person's own number written another way ("+44 20 7946 0958") goes back to how they wrote it. */
  const ownNumber = (t: string) => {
    let out = t
    for (const p of findPhones(t)) {
      const digits = p.replace(/\D/g, '')
      const own = ownPhones.find(o => o.replace(/\D/g, '').slice(-7) === digits.slice(-7))
      if (own && own !== p && !supplied.includes(p)) out = out.split(p).join(own.trim())
    }
    return out
  }
  const bad = (t: string, tally: boolean): boolean => {
    const found = unsupportedIn(t, active, supplied)
    if (tally) for (const u of found) count(u.kind, u.forbidden)
    const calls = !mayCall && CALL_US.test(t)
    const mails = !mayEmail && EMAIL_US.test(t)
    return found.length > 0 || calls || mails
  }
  const sentence = (s: string): string => {
    if (echoesRule(s, active)) { echoed = true; return '' }
    if (!bad(s, true)) return s
    const end = s.match(/[.!?]+\s*$/)?.[0].trim() ?? ''
    const parts = s.slice(0, s.length - (s.match(/[.!?]+\s*$/)?.[0].length ?? 0)).split(/(\s*[,;]\s+(?:(?:or|and|so)\s+)?|\s+(?:or|and)\s+|\s+[–—-]\s+)/)
    let out = ''
    for (let i = 0; i < parts.length; i += 2) if (!bad(parts[i], false)) out += (out ? parts[i - 1] ?? '' : '') + parts[i]
    out = out.trim()
    // What is left has to read as a sentence of its own, and be clean.
    if (out.split(/\s+/).length < 3 || LEANS.test(out) || /\b(?:on|at|to|for|or|and|with|from|in|our|your|the|a)$/i.test(out) || bad(out, false)) return ''
    return `${upper(out)}${end || ''}`
  }
  return {
    prose(text) {
      const t = ownNumber(text)
      const out = sentences(t).map(sentence).filter(Boolean).join(' ')
      return out === t.trim() ? t : out
    },
    label(text) {
      const t = ownNumber(text)
      const out = sentence(t)
      return out === t ? t : out.replace(/[.]+$/, '')
    },
    notes() {
      const out: string[] = []
      for (const forbidden of [true, false]) {
        const kinds = [...cut].filter(([, v]) => v.forbidden === forbidden).map(([k, v]) => WHAT[k][v.count > 1 ? 1 : 0])
        if (!kinds.length) continue
        const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}` : kinds[0]
        out.push(forbidden ? `Left out ${list}, as you asked.` : `Left out ${list} you didn't give me. Tell me the real one if you want it shown.`)
      }
      if (echoed) out.push('Kept your instructions to me off the page itself.')
      return out
    },
  }
}

/** Cleans every text on the page. `base`: the site before an edit, whose own words are put back first. */
export function cutUnsupported(doc: SiteDocument, constraints: ReadonlyArray<Constraint>, supplied: string, base: SiteDocument | null = null): string[] {
  const s = supportFor(constraints, supplied)
  const active = new Set<ConstraintKind>(constraints.filter(c => c.active).map(c => c.kind))
  const clean = (t: string | undefined) => (t && s.prose(t) === t ? t : undefined)
  doc.purpose = s.prose(doc.purpose) || doc.name
  doc.page.title = s.label(doc.page.title) || doc.name
  doc.page.description = s.prose(doc.page.description) || clean(base?.page.description) || doc.purpose
  if (doc.highlights) {
    const kept = doc.highlights.map(h => s.label(h)).filter(Boolean)
    if (kept.length) doc.highlights = kept
    else delete doc.highlights
  }
  const empty = new Set<Section>()
  for (const x of doc.page.sections) {
    const was = base?.page.sections.find(b => b.id === x.id)
    const rule = KIND_RULES[x.kind]
    x.heading = s.label(x.heading) || clean(was?.heading) || HEADING_FOR[x.kind] || doc.name
    if (x.eyebrow && !(x.eyebrow = s.label(x.eyebrow))) delete x.eyebrow
    if (x.photo && !(x.photo = s.prose(x.photo))) delete x.photo
    if (x.link) x.link.label = s.label(x.link.label) || (doc.page.sections.find(t => t.id === x.link!.targetId)?.kind === 'contact' ? 'Get in touch' : 'Learn more')
    if (x.body !== undefined) {
      const body = s.prose(x.body) || clean(was?.body)
      if (body) x.body = body
      else if (rule.body !== 'required') delete x.body
      else if (x.kind === 'contact') x.body = reachLine(supplied, doc.name, active)
      else { x.body = `${doc.name}.`; empty.add(x) }
    }
    if (!x.items) continue
    const items: Item[] = []
    for (const it of x.items) {
      const title = s.label(it.title)
      const body = s.prose(it.body)
      // An answer or step with nothing left goes. A card that still has its name keeps it.
      if (!title || (!body && (x.kind === 'faq' || x.kind === 'steps'))) continue
      const next: Item = { ...it, title, body: body || `${title.replace(/[.!?]+$/, '')}.` }
      for (const k of ['tag', 'photo'] as const) if (next[k] && !(next[k] = s.label(next[k]!))) delete next[k]
      if (next.price && !/^free$/i.test(next.price) && !s.label(next.price)) delete next.price
      if (!next.price) delete next.unit
      items.push(next)
    }
    const min = rule.items?.[0] ?? 0
    if (rule.itemRequired.includes('price')) {
      const priced = items.filter(it => it.price)
      if (priced.length) { x.items = priced; continue }
      // A price list with no price left is a plain list of what they offer.
      if (items.length) {
        x.kind = 'services'
        x.layout = 'cards'
        x.items = items
        if (/\b(?:pric|cost|rate|fee|tariff)/i.test(x.heading)) x.heading = HEADING_FOR.services
        continue
      }
    }
    if (items.length >= min) x.items = items
    else empty.add(x)
  }
  // A section left with nothing goes, when the page keeps enough of them. Otherwise it stays as it
  // came, and the final guard turns the draft down.
  for (const x of empty) if (x !== doc.page.sections[0] && doc.page.sections.length > LIMITS.minSections) doc.page.sections = doc.page.sections.filter(o => o !== x)
  const ids = doc.page.sections.map(x => x.id)
  for (const x of doc.page.sections) {
    if (!x.link || (ids.includes(x.link.targetId) && x.link.targetId !== x.id)) continue
    const target = doc.page.sections.find(o => o.kind === 'contact' && o !== x)?.id ?? [...ids].reverse().find(id => id !== x.id)
    if (target) x.link.targetId = target
    else delete x.link
  }
  return s.notes()
}
