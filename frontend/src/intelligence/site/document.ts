/**
 * Canonical site document and builder turns. The model proposes these as untrusted JSON; nothing
 * here is HTML. Validation is strict (unknown fields rejected) and section-specific: each section
 * kind allows only its own layouts and fields.
 */
import { LIMITS } from '../contracts.ts'
import { EMAIL_RE, findPhones, PRICE_RE, type Constraint } from '../context.ts'
import { isObj, oneOf, onlyKeys, str, type Issue, type Obj } from '../json.ts'
import { ILLUSTRATIONS, type Illustration } from './illustrations.ts'
import { LOGO_MARKS, LOGO_SHAPES, LOGO_TONES, type Logo } from './logo.ts'
import { ACCENT_RE, STYLES, type SiteStyle } from './theme.ts'

export { ILLUSTRATIONS, type Illustration }

export const PALETTES = ['paper', 'midnight', 'ocean', 'warm', 'forest', 'rose', 'ink', 'ember'] as const
export const DISPLAYS = ['sans', 'serif'] as const
export const DENSITIES = ['airy', 'compact'] as const
export const CORNERS = ['soft', 'square'] as const
export const SECTION_KINDS = ['hero', 'text', 'services', 'steps', 'pricing', 'faq', 'gallery', 'cta', 'contact'] as const
/** Extra text limits for the richer design fields. */
export const EXTRA_LIMITS = { eyebrow: 60, highlight: 40, maxHighlights: 6, tag: 30, price: 16, unit: 24, photo: 160 } as const
/** A price as the business wrote it: a currency amount, or Free. */
export const PRICE_TEXT = /^(?:[$€£]\s?\d{1,6}(?:[.,]\d{1,2})?|Free)$/
export const ARTWORK = ['none', 'abstract', 'geometry'] as const

export type Palette = (typeof PALETTES)[number]
export type SectionKind = (typeof SECTION_KINDS)[number]
export type Artwork = (typeof ARTWORK)[number]

export interface Theme { palette: Palette; display: (typeof DISPLAYS)[number]; density: (typeof DENSITIES)[number]; corners: (typeof CORNERS)[number]
  /** A whole look: casual, professional, simple or bold (high attention). */
  style?: SiteStyle
  /** The person's own colour as #rrggbb, used instead of the palette's main colour. */
  accent?: string }
export interface Item { title: string; body: string; art?: Illustration; tag?: string; price?: string; unit?: string; photo?: string }
export interface Link { label: string; targetId: string }

export interface Section {
  id: string
  kind: SectionKind
  heading: string
  body?: string
  layout: string
  items?: Item[]
  link?: Link
  artwork?: Artwork
  eyebrow?: string
  art?: Illustration
  /** What an AI picture for this section should show (also its alt text). */
  photo?: string
}

export interface SiteDocument {
  schemaVersion: 1
  name: string
  purpose: string
  theme: Theme
  /** Left out: Drift picks one that fits the business. */
  logo?: Logo
  /** Short phrases for the moving band under the header. */
  highlights?: string[]
  page: { id: string; title: string; description: string; sections: Section[] }
}

export type Edit =
  | { op: 'replaceText'; targetId: string; field: 'heading' | 'body'; value: string }
  | { op: 'setTheme'; theme: Theme }
  | { op: 'setLogo'; logo: Logo }
  | { op: 'insertSection'; afterId: string | null; section: Section }
  | { op: 'moveSection'; targetId: string; afterId: string | null }
  | { op: 'removeSection'; targetId: string }
  /** New picture description for a section (item null) or for the card with that exact title. */
  | { op: 'setPhoto'; targetId: string; item: string | null; value: string }

/** A short question asked before the first draft, with tap-to-answer options. */
export interface Question {
  ask: string
  options: string[]
}

export type BuilderTurn =
  | { kind: 'create'; document: SiteDocument; assumptions: string[] }
  | { kind: 'edit'; operations: Edit[]; assumptions: string[] }
  | { kind: 'answer'; reply: string; evidenceNodeIds: string[] }
  | { kind: 'clarify'; question: string; questions?: Question[] }
  | { kind: 'unsupported'; reason: string }

/** Per-kind rules. `items`: [min,max] or null (not allowed). `art`: may show an illustration.
 *  `itemFields`: extra item fields allowed; `price` in `required` makes every item need a price. */
type ItemField = 'art' | 'tag' | 'price' | 'unit' | 'photo'
export const KIND_RULES: Record<SectionKind, { layouts: string[]; body: 'required' | 'optional' | 'none'; items: [number, number] | null; link: 'required' | 'optional' | 'none'; artwork: Artwork[] | null; art: boolean; itemFields: ItemField[]; itemRequired: ItemField[] }> = {
  hero: { layouts: ['split', 'centered', 'editorial', 'image-led'], body: 'optional', items: null, link: 'optional', artwork: ['none', 'abstract', 'geometry'], art: true, itemFields: [], itemRequired: [] },
  text: { layouts: ['editorial', 'centered', 'split'], body: 'required', items: null, link: 'optional', artwork: null, art: true, itemFields: [], itemRequired: [] },
  services: { layouts: ['cards', 'rows'], body: 'optional', items: [1, LIMITS.maxItems], link: 'optional', artwork: null, art: false, itemFields: ['art', 'tag', 'price', 'unit', 'photo'], itemRequired: [] },
  steps: { layouts: ['numbered'], body: 'optional', items: [2, LIMITS.maxItems], link: 'optional', artwork: null, art: true, itemFields: [], itemRequired: [] },
  pricing: { layouts: ['cards', 'calculator'], body: 'optional', items: [1, LIMITS.maxItems], link: 'optional', artwork: null, art: false, itemFields: ['art', 'tag', 'price', 'unit', 'photo'], itemRequired: ['price'] },
  faq: { layouts: ['rows'], body: 'optional', items: [1, LIMITS.maxFaqItems], link: 'none', artwork: null, art: false, itemFields: [], itemRequired: [] },
  gallery: { layouts: ['cards', 'editorial'], body: 'optional', items: [0, LIMITS.maxItems], link: 'none', artwork: ['abstract', 'geometry'], art: false, itemFields: ['art', 'photo'], itemRequired: [] },
  cta: { layouts: ['centered', 'split'], body: 'optional', items: null, link: 'required', artwork: null, art: true, itemFields: [], itemRequired: [] },
  contact: { layouts: ['centered', 'editorial'], body: 'required', items: null, link: 'none', artwork: null, art: false, itemFields: [], itemRequired: [] },
}

export const LAYOUTS_BY_KIND: Record<SectionKind, string[]> = Object.fromEntries(SECTION_KINDS.map(k => [k, KIND_RULES[k].layouts])) as Record<SectionKind, string[]>

const ID_RE = /^[a-z][a-z0-9-]{0,31}$/
/** Anything that looks like markup, a URL, a script scheme or CSS escape hatch. */
const UNSAFE_TEXT = /<\s*[a-z!/?]|(?:https?|ftp|javascript|data|vbscript|file|mailto|tel):|www\.|\burl\s*\(|@import|\bexpression\s*\(|&#|\{\{/i

function checkText(value: string | undefined, path: string, issues: Issue[]) {
  if (value !== undefined && UNSAFE_TEXT.test(value)) issues.push(`${path}: markup, links or URLs are not allowed in text`)
}

function parseTheme(v: unknown, path: string, issues: Issue[]): Theme | undefined {
  if (!isObj(v)) {
    issues.push(`${path}: required object`)
    return undefined
  }
  onlyKeys(v, ['palette', 'display', 'density', 'corners', 'style', 'accent'], path, issues)
  const palette = oneOf(v, 'palette', PALETTES, path, issues)
  const display = oneOf(v, 'display', DISPLAYS, path, issues)
  const density = oneOf(v, 'density', DENSITIES, path, issues)
  const corners = oneOf(v, 'corners', CORNERS, path, issues)
  const style = oneOf(v, 'style', STYLES, path, issues, true)
  if (v.accent !== undefined && (typeof v.accent !== 'string' || !ACCENT_RE.test(v.accent))) issues.push(`${path}.accent: must be a colour like #1f7a5c`)
  const accent = typeof v.accent === 'string' ? v.accent.toLowerCase() : undefined
  return palette && display && density && corners ? { palette, display, density, corners, ...(style ? { style } : {}), ...(accent ? { accent } : {}) } : undefined
}

function parseLogo(v: unknown, path: string, issues: Issue[]): Logo | undefined {
  if (!isObj(v)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  onlyKeys(v, ['mark', 'shape', 'tone'], path, issues)
  const mark = oneOf(v, 'mark', LOGO_MARKS, path, issues)
  const shape = oneOf(v, 'shape', LOGO_SHAPES, path, issues)
  const tone = oneOf(v, 'tone', LOGO_TONES, path, issues)
  return mark && shape && tone ? { mark, shape, tone } : undefined
}

function parseId(o: Obj, key: string, path: string, issues: Issue[]): string | undefined {
  const v = o[key]
  if (typeof v !== 'string' || !ID_RE.test(v)) {
    issues.push(`${path}.${key}: must be a short id (a-z, 0-9, -; starts with a letter; max ${LIMITS.maxIdLength})`)
    return undefined
  }
  return v
}

export function parseSection(v: unknown, path: string, issues: Issue[]): Section | undefined {
  if (!isObj(v)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  onlyKeys(v, SECTION_FIELDS, path, issues)
  const id = parseId(v, 'id', path, issues)
  const kind = oneOf(v, 'kind', SECTION_KINDS, path, issues)
  const heading = str(v, 'heading', path, LIMITS.maxHeading, issues)
  checkText(heading, `${path}.heading`, issues)
  if (!kind) return undefined
  const rule = KIND_RULES[kind]
  const layout = oneOf(v, 'layout', rule.layouts, path, issues)
  const section: Section = { id: id ?? '', kind, heading: heading ?? '', layout: layout ?? '' }

  if (rule.body === 'none' && v.body !== undefined) issues.push(`${path}.body: not allowed for ${kind}`)
  else if (v.body !== undefined || rule.body === 'required') {
    const body = str(v, 'body', path, LIMITS.maxBody, issues, { optional: rule.body !== 'required' })
    checkText(body, `${path}.body`, issues)
    if (body !== undefined) section.body = body
  }

  if (rule.items === null) {
    if (v.items !== undefined) issues.push(`${path}.items: not allowed for ${kind}`)
  } else if (v.items !== undefined || rule.items[0] > 0) {
    const raw = v.items
    if (!Array.isArray(raw)) issues.push(`${path}.items: required list for ${kind}`)
    else {
      const [min, max] = rule.items
      if (raw.length < min || raw.length > max) issues.push(`${path}.items: needs ${min}–${max} entries`)
      section.items = []
      raw.slice(0, max).forEach((it, n) => {
        const p = `${path}.items[${n}]`
        if (!isObj(it)) {
          issues.push(`${p}: must be an object`)
          return
        }
        onlyKeys(it, ['title', 'body', ...rule.itemFields], p, issues)
        const title = str(it, 'title', p, LIMITS.maxItemTitle, issues)
        const body = str(it, 'body', p, LIMITS.maxItemBody, issues)
        checkText(title, `${p}.title`, issues)
        checkText(body, `${p}.body`, issues)
        const item: Item = { title: title ?? '', body: body ?? '' }
        if (rule.itemFields.includes('art') && it.art !== undefined) {
          const a = oneOf(it, 'art', ILLUSTRATIONS, p, issues)
          if (a) item.art = a
        }
        for (const [key, max] of [['tag', EXTRA_LIMITS.tag], ['unit', EXTRA_LIMITS.unit], ['photo', EXTRA_LIMITS.photo]] as const) {
          if (!rule.itemFields.includes(key) || (it[key] === undefined && !rule.itemRequired.includes(key))) continue
          const t = str(it, key, p, max, issues)
          checkText(t, `${p}.${key}`, issues)
          if (t) item[key] = t
        }
        if (rule.itemFields.includes('price') && (it.price !== undefined || rule.itemRequired.includes('price'))) {
          const pr = str(it, 'price', p, EXTRA_LIMITS.price, issues)
          if (pr !== undefined && !PRICE_TEXT.test(pr.trim())) issues.push(`${p}.price: write a currency sign then digits, or Free`)
          else if (pr) item.price = pr.trim()
        }
        section.items!.push(item)
      })
    }
  }

  if (rule.link === 'none') {
    if (v.link !== undefined) issues.push(`${path}.link: not allowed for ${kind}`)
  } else if (v.link !== undefined || rule.link === 'required') {
    if (!isObj(v.link)) issues.push(`${path}.link: required object for ${kind}`)
    else {
      onlyKeys(v.link, ['label', 'targetId'], `${path}.link`, issues)
      const label = str(v.link, 'label', `${path}.link`, LIMITS.maxLinkLabel, issues)
      checkText(label, `${path}.link.label`, issues)
      const targetId = parseId(v.link, 'targetId', `${path}.link`, issues)
      if (label && targetId) section.link = { label, targetId }
    }
  }

  if (v.eyebrow !== undefined) {
    const e = str(v, 'eyebrow', path, EXTRA_LIMITS.eyebrow, issues)
    checkText(e, `${path}.eyebrow`, issues)
    if (e) section.eyebrow = e
  }
  if (v.photo !== undefined) {
    if (!rule.art) issues.push(`${path}.photo: not allowed for ${kind}`)
    else {
      const ph = str(v, 'photo', path, EXTRA_LIMITS.photo, issues)
      checkText(ph, `${path}.photo`, issues)
      if (ph) section.photo = ph
    }
  }
  if (!rule.art) {
    if (v.art !== undefined) issues.push(`${path}.art: not allowed for ${kind}`)
  } else if (v.art !== undefined) {
    const a = oneOf(v, 'art', ILLUSTRATIONS, path, issues)
    if (a) section.art = a
  }

  if (rule.artwork === null) {
    if (v.artwork !== undefined) issues.push(`${path}.artwork: not allowed for ${kind}`)
  } else if (v.artwork !== undefined || kind === 'gallery') {
    const art = oneOf(v, 'artwork', rule.artwork, path, issues)
    if (art) section.artwork = art
  }
  return section
}

export function parseDocument(v: unknown, issues: Issue[], path = 'document'): SiteDocument | undefined {
  if (!isObj(v)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  onlyKeys(v, ['schemaVersion', 'name', 'purpose', 'theme', 'logo', 'highlights', 'page'], path, issues)
  if (v.schemaVersion !== 1) issues.push(`${path}.schemaVersion: must be 1`)
  const name = str(v, 'name', path, LIMITS.maxName, issues)
  const purpose = str(v, 'purpose', path, LIMITS.maxPurpose, issues)
  checkText(name, `${path}.name`, issues)
  checkText(purpose, `${path}.purpose`, issues)
  const theme = parseTheme(v.theme, `${path}.theme`, issues)
  const logo = v.logo === undefined ? undefined : parseLogo(v.logo, `${path}.logo`, issues)
  if (!isObj(v.page)) {
    issues.push(`${path}.page: required object`)
    return undefined
  }
  const page = v.page
  onlyKeys(page, ['id', 'title', 'description', 'sections'], `${path}.page`, issues)
  const pageId = parseId(page, 'id', `${path}.page`, issues)
  const title = str(page, 'title', `${path}.page`, LIMITS.maxTitle, issues)
  const description = str(page, 'description', `${path}.page`, LIMITS.maxDescription, issues)
  checkText(title, `${path}.page.title`, issues)
  checkText(description, `${path}.page.description`, issues)
  if (!Array.isArray(page.sections)) {
    issues.push(`${path}.page.sections: required list`)
    return undefined
  }
  const sections: Section[] = []
  page.sections.slice(0, LIMITS.maxSections + 1).forEach((s, n) => {
    const parsed = parseSection(s, `${path}.page.sections[${n}]`, issues)
    if (parsed) sections.push(parsed)
  })
  let highlights: string[] | undefined
  if (v.highlights !== undefined) {
    if (!Array.isArray(v.highlights) || v.highlights.length > EXTRA_LIMITS.maxHighlights) issues.push(`${path}.highlights: list of up to ${EXTRA_LIMITS.maxHighlights} short phrases`)
    else {
      highlights = []
      v.highlights.forEach((h, n) => {
        if (typeof h !== 'string' || !h.trim() || h.length > EXTRA_LIMITS.highlight) issues.push(`${path}.highlights[${n}]: short phrase (max ${EXTRA_LIMITS.highlight})`)
        else {
          checkText(h, `${path}.highlights[${n}]`, issues)
          highlights!.push(h.trim())
        }
      })
    }
  }
  if (!name || !purpose || !theme || !pageId || !title || !description) return undefined
  return { schemaVersion: 1, name, purpose, theme, ...(logo ? { logo } : {}), ...(highlights?.length ? { highlights } : {}), page: { id: pageId, title, description, sections } }
}

/** Whole-document semantic rules, applied after every create and every edit. */
export function semanticIssues(doc: SiteDocument): Issue[] {
  const issues: Issue[] = []
  const s = doc.page.sections
  if (s.length < LIMITS.minSections || s.length > LIMITS.maxSections) issues.push(`page needs ${LIMITS.minSections}–${LIMITS.maxSections} sections`)
  if (s[0]?.kind !== 'hero') issues.push('the first section must be the hero')
  if (s.filter(x => x.kind === 'hero').length > 1) issues.push('only one hero section is allowed')
  const ids = new Set<string>()
  for (const x of s) {
    if (ids.has(x.id) || x.id === doc.page.id) issues.push(`duplicate id "${x.id}"`)
    ids.add(x.id)
  }
  for (const x of s) {
    if (x.link && !ids.has(x.link.targetId)) issues.push(`section "${x.id}" links to missing section "${x.link.targetId}"`)
    if (x.link && x.link.targetId === x.id) issues.push(`section "${x.id}" links to itself`)
  }
  const total = allText(doc).reduce((n, t) => n + t.length, 0)
  if (total > LIMITS.maxAggregateText) issues.push('the page has too much text in total')
  return issues
}

export function allText(doc: SiteDocument): string[] {
  const out = [doc.name, doc.purpose, doc.page.title, doc.page.description, ...(doc.highlights ?? [])]
  for (const x of doc.page.sections) {
    out.push(x.heading)
    if (x.eyebrow) out.push(x.eyebrow)
    if (x.photo) out.push(x.photo)
    if (x.body) out.push(x.body)
    if (x.link) out.push(x.link.label)
    for (const it of x.items ?? []) {
      out.push(it.title, it.body)
      for (const extra of [it.tag, it.price, it.unit, it.photo]) if (extra) out.push(extra)
    }
  }
  return out
}

/**
 * Deterministic checks for forbidden or invented data. `supplied` is the user's own text: a phone
 * number or email the user typed may appear; anything else that looks like one is invented.
 */
const FAQ_STOP = new Set(['yes', 'just', 'our', 'your', 'you', 'the', 'and', 'for', 'with', 'are', 'can', 'all', 'any', 'during', 'from', 'this', 'that', 'have', 'will', 'also', 'about', 'there', 'their', 'them', 'what', 'when', 'where', 'which', 'who', 'how', 'not', 'but', 'get', 'may', 'more', 'some', 'very', 'each', 'every', 'other', 'into', 'over', 'out', 'both', 'yet', 'here', 'need', 'please', 'than', 'then', 'they', 'its', 'were', 'was', 'been', 'being', 'has', 'had', 'does', 'did', 'too', 'only', 'one', 'off'])
const faqWords = (t: string) => t.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ').split(' ')
  .filter(w => /^\d+$/.test(w) || (w.length >= 3 && !FAQ_STOP.has(w))).map(w => w.replace(/(?<=.)ies$/, 'y').replace(/(?<=..)s$/, ''))

/** Models answer FAQs with policies the person never stated ("No, just walk in", "We service all
 *  mountain bikes") or tack an extra claim onto a true answer ("on Elm Road, easy to find with
 *  plenty of parking"). Each answer is cut to what the person wrote: a clause after a comma, a
 *  semicolon or "and" with none of their words goes, then a sentence goes unless most of its words
 *  are theirs. An answer with nothing left is dropped, and an FAQ with no answers left goes too. */
export function keepSupportedFaq(doc: SiteDocument, supplied: string): string[] {
  const said = new Set(faqWords(supplied))
  const mostlySaid = (w: string[]) => w.filter(x => said.has(x)).length * 2 >= w.length
  const trimClauses = (sentence: string) => {
    const end = sentence.match(/[.!?]+\s*$/)?.[0] ?? ''
    const parts = sentence.slice(0, sentence.length - end.length).split(/(,\s+|;\s+|\s+and\s+)/)
    let out = parts[0]
    for (let i = 1; i < parts.length; i += 2) {
      const w = faqWords(parts[i + 1])
      if (w.length && !w.some(x => said.has(x))) continue
      out += parts[i] + parts[i + 1]
    }
    return out + end.trim()
  }
  /** The answer cut to what the person said, or '' when none of it is theirs. */
  const cut = (body: string | undefined) => {
    const kept: string[] = []
    let backed = false
    for (const raw of (body ?? '').trim().split(/(?<=[.!?])\s+/)) {
      const s = trimClauses(raw)
      const w = faqWords(s)
      if (!w.length) { kept.push(s); continue }
      if (!mostlySaid(w)) continue
      kept.push(s)
      backed = true
    }
    return backed ? kept.join(' ') : ''
  }
  const emptied = doc.page.sections.filter(sec => sec.kind === 'faq' && sec.items && !sec.items.some(it => cut(it.body)))
  // An FAQ with nothing left goes, unless the page would then be too short; then it stays as it was.
  const canDrop = doc.page.sections.length - emptied.length >= LIMITS.minSections
  let dropped = 0
  let trimmed = 0
  for (const sec of doc.page.sections) {
    if (sec.kind !== 'faq' || !sec.items || (emptied.includes(sec) && !canDrop)) continue
    const kept = []
    for (const it of sec.items) {
      const body = cut(it.body)
      if (!body) { dropped++; continue }
      if (body !== it.body.trim()) trimmed++
      kept.push({ ...it, body })
    }
    sec.items = kept
  }
  if (canDrop) doc.page.sections = doc.page.sections.filter(sec => !emptied.includes(sec))
  const notes: string[] = []
  if (dropped) notes.push(`Left out ${dropped} FAQ answer(s) that weren't in your own words.`)
  if (trimmed) notes.push(`Cut ${trimmed} FAQ answer(s) back to what you told me.`)
  return notes
}

const BOAST = /^(?:fast|faster|quick|speedy|expert|experienced|skilled|certified|trusted|gentle|precise|precision|meticulous|professional|premium|best|top[- ]quality|world[- ]class|award[- ]winning)\s+(?=\S)/i
/** Claims that are puffery wherever they sit in a sentence ("with premium shampoo"). */
const PUFF = /\b(an?\s+)?(premium|professional|expert|experienced|skilled|talented|certified|precise|meticulous|world[- ]class|top[- ]quality|award[- ]winning|state[- ]of[- ]the[- ]art|carefully curated|curated|hand[- ]picked|ever[- ]changing)\s+(?=([a-z]))/gi
/** Vague promises tacked onto the end of a clause ("complete the work with precision"). */
const PROMISE = /,?\s+(?:with (?:precision|care and precision|expert care|expertise)|quickly and (?:discreetly|reliably|efficiently)|quickly|discreetly|flawlessly|perfectly|to perfection)(?=\s*(?:[.,;!?]|$))/gi
/** Staff the model invents ("Our skilled seamstresses complete..."). Only plural nouns, so the
 *  verb after them still agrees once the phrase becomes "we". */
const STAFF = /\b(our)\s+(?:[a-z-]+\s+){0,2}?(seamstresses|tailors|technicians|mechanics|groomers|stylists|barbers|chefs|cooks|bakers|baristas|experts|specialists|craftsmen|craftspeople|artisans|staff members|team members)\b/gi
/** A state or country tacked onto a town the person named without one ("Portsmouth, New Hampshire"
 *  when they only said Portsmouth, which could as well be in England). */
const PLACE = /,\s*(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|USA|U\.S\.A?\.?|United States|UK|U\.K\.|United Kingdom|England|Scotland|Wales|Ireland|Northern Ireland|Canada|Australia|New Zealand|AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b(?![a-z])/g
/** Where stock came from, invented ("stories collected from our community"). */
const SOURCE = /\s+(?:collected|sourced|gathered|hand[- ]?picked|donated|selected|chosen)\s+(?:from|by)\s+[^.,;!?]+/gi
/** A setting the person never described ("story time in a cozy corner"). */
const SETTING = /,?\s+in (?:a|our) (?:cozy|cosy|quiet|sunny|comfy|comfortable|welcoming|charming|friendly|relaxed|bright) (?:corner|nook|space|room|setting|spot|atmosphere|area)\b/gi
/** A sentence ruling out ways to reach or buy ("No online orders or phone calls needed") that the
 *  person never ruled out. */
const NEGATIVE = /\b(?:no|without|don't|do not|never|not)\b[^.!?]*\b(?:phone|calls?|online|orders?|ordering|appointments?|bookings?|booking|reservations?|e-?mails?|website)\b/i
/** Highlights that only praise ("Wedding dress perfection") say nothing the person gave. */
const PRAISE = /\b(?:perfection|perfect|flawless|ultimate|unmatched|unbeatable|exceptional|superior|finest)\b/i
const undash = (t: string) => t.replace(/^\s*\u2014\s*/, '').replace(/\s*\u2014\s*$/, '').replace(/\s*\u2014\s*/g, ', ').replace(/,\s*,/g, ',')

/** Copy rules a model keeps slipping on, fixed in place: no em dashes anywhere on the page
 *  ("Just stop by, no phone needed"), no boast word leading a label or sentence ("Fast flat-tyre
 *  fixes" becomes "Flat-tyre fixes"), no puffery inside one ("with premium shampoo" becomes
 *  "with shampoo"), no vague promise on the end ("with precision", "quickly and discreetly"),
 *  no invented staff ("Our skilled seamstresses complete" becomes "We complete"), no praise-only
 *  highlight and no badge the person didn't give, unless the person used those words themselves. */
export function tidyCopy(doc: SiteDocument, supplied: string): void {
  const said = supplied.toLowerCase()
  const unpuff = (t: string) => {
    const out = t.replace(PUFF, (m, art: string | undefined, word: string, next: string) => {
      if (said.includes(word.toLowerCase())) return m
      if (!art) return ''
      const an = /[aeiou]/i.test(next) ? 'an ' : 'a '
      return art[0] === 'A' ? 'A' + an.slice(1) : an
    })
    // A dropped word that opened a sentence leaves the next one in lower case.
    return out === t ? t : out.replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase())
  }
  const unclaim = (t: string) => {
    let out = t.replace(PROMISE, m => (said.includes(m.replace(/^,?\s+/, '').toLowerCase()) ? m : ''))
    out = out.replace(STAFF, (m, our: string, who: string) => (said.includes(who.toLowerCase()) ? m : our[0] === 'O' ? 'We' : 'we'))
    out = out.replace(PLACE, m => (said.includes(m.replace(/^,\s*/, '').toLowerCase()) ? m : ''))
    out = out.replace(SOURCE, m => (said.includes(m.trim().toLowerCase()) ? m : ''))
    out = out.replace(SETTING, m => (said.includes(m.replace(/^,?\s+in (?:a|our) /i, '').toLowerCase()) ? m : ''))
    return out
  }
  const label = (t: string) => {
    const m = t.match(BOAST)
    if (!m || said.includes(m[0].trim().toLowerCase())) return unpuff(unclaim(undash(t)))
    const rest = unpuff(unclaim(undash(t.slice(m[0].length))))
    return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : t
  }
  const saidWords = new Set(faqWords(supplied))
  const yours = (t: string) => faqWords(t).some(w => saidWords.has(w))
  /** A list in a sentence keeps its first item (it carries the verb) and every item with any of the
   *  person's words: "used novels, classic literature, and kids' books" loses only the one the model
   *  added. An item with some of their words stays, so a real fact is never cut. */
  const trimList = (sentence: string) => {
    const end = sentence.match(/[.!?]+\s*$/)?.[0] ?? ''
    const parts = sentence.slice(0, sentence.length - end.length).split(/,\s+/)
    const last = parts[parts.length - 1].match(/^(and|or)\s+(.+)$/)
    if (parts.length < 3 || !last) return sentence
    const conj = last[1]
    const items = [...parts.slice(0, -1), last[2]]
    const kept = [items[0], ...items.slice(1).filter(x => !faqWords(x).length || yours(x))]
    if (kept.length === items.length) return sentence
    const body = kept.length === 1 ? kept[0] : kept.length === 2 ? `${kept[0]} ${conj} ${kept[1]}` : `${kept.slice(0, -1).join(', ')}, ${conj} ${kept[kept.length - 1]}`
    return body + end.trim()
  }
  const negOk = NEGATIVE.test(supplied)
  /** Running text: lists trimmed, and a sentence ruling out phones or online orders dropped unless
   *  the person ruled them out (and unless it is the only sentence). */
  const prose = (t: string) => {
    const sentences = label(t).split(/(?<=[.!?])\s+/).map(trimList)
    const kept = negOk ? sentences : sentences.filter(x => !NEGATIVE.test(x))
    return (kept.length ? kept : sentences).join(' ')
  }
  doc.page.title = undash(doc.page.title)
  doc.page.description = prose(doc.page.description)
  if (doc.highlights) {
    const hs = doc.highlights.map(label)
    const plain = hs.filter(h => { const w = h.match(PRAISE)?.[0]; return !w || said.includes(w.toLowerCase()) })
    doc.highlights = plain.length >= 2 ? plain : hs
  }
  for (const x of doc.page.sections) {
    x.heading = label(x.heading)
    if (x.eyebrow) x.eyebrow = label(x.eyebrow)
    if (x.body) x.body = prose(x.body)
    if (x.photo) x.photo = undash(x.photo)
    if (x.link) x.link.label = label(x.link.label)
    for (const it of x.items ?? []) {
      it.title = label(it.title)
      it.body = x.kind === 'faq' ? label(it.body) : prose(it.body)
      // A badge such as "Standard" or "Most popular" is a claim; keep it only if it is the person's.
      if (it.tag) { const tag = label(it.tag); if (yours(tag)) it.tag = tag; else delete it.tag }
    }
  }
}

export type UnsupportedKind = 'price' | 'phone' | 'email' | 'address'
/** One detail that may not be shown. `text` is as written; `forbidden`: the person ruled this kind out. */
export interface Unsupported { kind: UnsupportedKind; text: string; forbidden: boolean }

/** Street words that are also everyday words ("three nights in a row"): an address writes them with a capital. */
const EVERYDAY_STREET = /\b(?:way|drive|place|square|court|close|row|hill|walk|gardens|yard|parade|st|dr|ct|sq|pl)\.?$/

/** Every price, phone number, email address and street address in `text` that the person ruled out or never gave. */
export function unsupportedIn(text: string, active: ReadonlySet<Constraint['kind']>, supplied: string): Unsupported[] {
  const out: Unsupported[] = []
  // A full stop that ends a sentence ("puncture fix £12.") is not part of the number.
  const suppliedNumbers = supplied.replace(/[^\d.]/g, ' ').split(/\s+/).map(d => d.replace(/^\.+|\.+$/g, '')).filter(Boolean)
  for (const p of text.match(new RegExp(PRICE_RE.source, 'gi')) ?? []) {
    const amount = (p.match(/\d+(?:[.,]\d+)?/) ?? [''])[0].replace(',', '.')
    const forbidden = active.has('forbid_prices')
    if (forbidden || !amount || !suppliedNumbers.some(d => d === amount || d === amount.replace(/\.0+$/, ''))) out.push({ kind: 'price', text: p.trim(), forbidden })
  }
  for (const p of findPhones(text)) {
    const forbidden = active.has('forbid_phone')
    if (forbidden || !supplied.replace(/\D/g, '').includes(p.replace(/\D/g, ''))) out.push({ kind: 'phone', text: p, forbidden })
  }
  for (const m of text.match(new RegExp(EMAIL_RE.source, 'gi')) ?? []) {
    const forbidden = active.has('forbid_email')
    if (forbidden || !supplied.toLowerCase().includes(m.toLowerCase())) out.push({ kind: 'email', text: m, forbidden })
  }
  // Street addresses and postcodes: only ones the user typed (models invent "12 Railway Street, LS1 4AB").
  const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const said = flat(supplied)
  const streets = (text.match(new RegExp(STREET_RE.source, 'gi')) ?? []).filter(m => !EVERYDAY_STREET.test(m))
  for (const m of [...streets, ...(text.match(new RegExp(POSTCODE_RE.source, 'g')) ?? [])]) if (!said.includes(flat(m))) out.push({ kind: 'address', text: m.trim(), forbidden: false })
  return out
}

/**
 * The final guard for forbidden or invented data: whatever was mended before, a page with any of
 * these is never saved. `supplied` is the user's own text: a number they typed may appear.
 */
export function dataIssues(doc: SiteDocument, constraints: ReadonlyArray<Constraint>, supplied: string): Issue[] {
  const active = new Set(constraints.filter(c => c.active).map(c => c.kind))
  const issues = allText(doc).flatMap(t => unsupportedIn(t, active, supplied)).map(u => {
    if (u.kind === 'price') return u.forbidden ? 'the page shows a price, but the user said no prices' : `the page shows a price the user never supplied ("${u.text}")`
    if (u.kind === 'phone') return u.forbidden ? 'the page shows a phone number, but the user said no phone numbers' : `invented phone number "${u.text}"`
    if (u.kind === 'email') return u.forbidden ? 'the page shows an email address, but the user said no email' : `invented email address "${u.text}"`
    return `invented address "${u.text}": use only an address the user wrote, or leave it out`
  })
  return [...new Set(issues)]
}

export const STREET_RE = /\b\d{1,5}[a-z]?,?\s+(?:[A-Z][A-Za-z'’-]+\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Way|Drive|Dr|Place|Pl|Square|Sq|Boulevard|Blvd|Court|Ct|Terrace|Close|Crescent|Row|Parade|Hill|Walk|Gardens|Grove|Mews|Yard|Arcade|Highway|Hwy|Parkway|Pkwy)\b\.?/
export const POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/

const STATIC_CANT = /\b(?:forms?|online (?:booking|ordering|orders|payments?|checkout|store|shop)|book(?:ing)? online|order online|pay online|checkout|live chat|chat ?bot)\b/i

export const QUESTION_LIMITS = { count: 4, ask: 140, options: 5, option: 48 } as const

function parseQuestions(v: unknown, issues: Issue[]): Question[] {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > QUESTION_LIMITS.count) {
    issues.push(`questions: list of up to ${QUESTION_LIMITS.count}`)
    return []
  }
  const out: Question[] = []
  v.forEach((q, n) => {
    const path = `questions[${n}]`
    if (!isObj(q)) return issues.push(`${path}: must be an object`)
    onlyKeys(q, ['ask', 'options'], path, issues)
    const ask = str(q, 'ask', path, QUESTION_LIMITS.ask, issues)
    const opts = q.options === undefined ? [] : q.options
    if (!Array.isArray(opts) || opts.length > QUESTION_LIMITS.options || opts.some(o => typeof o !== 'string' || !o.trim() || o.length > QUESTION_LIMITS.option)) {
      issues.push(`${path}.options: up to ${QUESTION_LIMITS.options} short answers`)
      return
    }
    // Answers a static draft can't deliver (a working form, online ordering) are dropped, so the
    // person never picks one and gets a page that only talks about it.
    if (ask) out.push({ ask, options: [...new Set((opts as string[]).map(o => o.trim()))].filter(o => !STATIC_CANT.test(o)) })
  })
  return out
}

function parseAssumptions(o: Obj, issues: Issue[]): string[] {
  const v = o.assumptions
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > LIMITS.maxAssumptions) {
    issues.push(`assumptions: list of up to ${LIMITS.maxAssumptions}`)
    return []
  }
  return v.map((a, n) => {
    if (typeof a !== 'string' || !a.trim() || a.length > LIMITS.maxAssumptionLength) issues.push(`assumptions[${n}]: short text`)
    else checkText(a, `assumptions[${n}]`, issues)
    return typeof a === 'string' ? a.trim() : ''
  })
}

function parseEdit(v: unknown, path: string, issues: Issue[]): Edit | undefined {
  if (!isObj(v)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  switch (v.op) {
    case 'replaceText': {
      onlyKeys(v, ['op', 'targetId', 'field', 'value'], path, issues)
      const targetId = parseId(v, 'targetId', path, issues)
      const field = oneOf(v, 'field', ['heading', 'body'] as const, path, issues)
      const value = str(v, 'value', path, field === 'heading' ? LIMITS.maxHeading : LIMITS.maxBody, issues)
      checkText(value, `${path}.value`, issues)
      return targetId && field && value !== undefined ? { op: 'replaceText', targetId, field, value } : undefined
    }
    case 'setTheme': {
      onlyKeys(v, ['op', 'theme'], path, issues)
      const theme = parseTheme(v.theme, `${path}.theme`, issues)
      return theme ? { op: 'setTheme', theme } : undefined
    }
    case 'setLogo': {
      onlyKeys(v, ['op', 'logo'], path, issues)
      const logo = parseLogo(v.logo, `${path}.logo`, issues)
      return logo ? { op: 'setLogo', logo } : undefined
    }
    case 'insertSection': {
      onlyKeys(v, ['op', 'afterId', 'section'], path, issues)
      const afterId = v.afterId === null ? null : parseId(v, 'afterId', path, issues)
      const section = parseSection(v.section, `${path}.section`, issues)
      return section && afterId !== undefined ? { op: 'insertSection', afterId, section } : undefined
    }
    case 'moveSection': {
      onlyKeys(v, ['op', 'targetId', 'afterId'], path, issues)
      const targetId = parseId(v, 'targetId', path, issues)
      const afterId = v.afterId === null ? null : parseId(v, 'afterId', path, issues)
      return targetId && afterId !== undefined ? { op: 'moveSection', targetId, afterId } : undefined
    }
    case 'setPhoto': {
      onlyKeys(v, ['op', 'targetId', 'item', 'value'], path, issues)
      const targetId = parseId(v, 'targetId', path, issues)
      let item: string | null | undefined = null
      if (v.item !== null && v.item !== undefined) {
        item = str(v, 'item', path, LIMITS.maxHeading, issues)
        checkText(item, `${path}.item`, issues)
      }
      const value = str(v, 'value', path, EXTRA_LIMITS.photo, issues)
      checkText(value, `${path}.value`, issues)
      return targetId && item !== undefined && value !== undefined ? { op: 'setPhoto', targetId, item, value } : undefined
    }
    case 'removeSection': {
      onlyKeys(v, ['op', 'targetId'], path, issues)
      const targetId = parseId(v, 'targetId', path, issues)
      return targetId ? { op: 'removeSection', targetId } : undefined
    }
    default:
      issues.push(`${path}.op: unknown operation`)
      return undefined
  }
}

export type TurnResult = { ok: true; turn: BuilderTurn } | { ok: false; issues: Issue[] }

/**
 * Structural tidy-up of a model's raw turn BEFORE strict validation. It never invents content:
 * it only removes fields a section kind doesn't allow, drops sections missing content they
 * require (when enough sections remain), fills a missing or broken button target with an existing
 * section, and moves the hero to the top. Everything left still goes through every strict check.
 * Returns the notes of what it changed (shown to the user as assumptions).
 */
/** The fields each edit operation may carry (matches parseOperation below). */
const OP_FIELDS = {
  replaceText: ['op', 'targetId', 'field', 'value'],
  setTheme: ['op', 'theme'],
  setLogo: ['op', 'logo'],
  insertSection: ['op', 'afterId', 'section'],
  moveSection: ['op', 'targetId', 'afterId'],
  removeSection: ['op', 'targetId'],
  setPhoto: ['op', 'targetId', 'item', 'value'],
} as const satisfies Record<Edit['op'], readonly string[]>

const SECTION_FIELDS = ['id', 'kind', 'heading', 'body', 'layout', 'items', 'link', 'artwork', 'eyebrow', 'art', 'photo']
/** Layout names a model sometimes sends as the section type ("kind": "cards"). */
const LAYOUT_NAMES = new Set(Object.values(KIND_RULES).flatMap(r => r.layouts))
const ID_KINDS: [RegExp, SectionKind][] = [[/hero|banner|intro/, 'hero'], [/faq|question/, 'faq'], [/pric/, 'pricing'], [/step|how|process/, 'steps'], [/service|offer|menu|what/, 'services'], [/galler|photo|work/, 'gallery'], [/contact|visit|find|location|reach/, 'contact'], [/about|story|text/, 'text']]

/** Puts the section type back when a model wrote a layout name there instead, judging by the
 *  section's id, then its place and content. Returns true when it changed the type. */
function fixKind(sec: Record<string, unknown>, i: number, total: number): boolean {
  if ((SECTION_KINDS as readonly unknown[]).includes(sec.kind) || typeof sec.kind !== 'string' || !LAYOUT_NAMES.has(sec.kind)) return false
  const layout = sec.kind
  const id = typeof sec.id === 'string' ? sec.id.toLowerCase() : ''
  const items = Array.isArray(sec.items) ? sec.items.filter(isObj) : []
  const asks = items.length > 0 && items.every(it => typeof it.title === 'string' && it.title.trim().endsWith('?'))
  let kind: SectionKind | undefined = i === 0 ? 'hero' : ID_KINDS.find(([re]) => re.test(id))?.[1]
  if (!kind) {
    if (layout === 'numbered') kind = 'steps'
    else if (layout === 'calculator') kind = 'pricing'
    else if (asks) kind = 'faq'
    else if (items.length) kind = 'services'
    else kind = i === total - 1 ? 'contact' : 'text'
  }
  sec.kind = kind
  if (typeof sec.layout !== 'string') sec.layout = layout
  return true
}

/** A made-up style, colour or logo choice is dropped, so the rest of a good draft still counts. */
function fixLook(theme: unknown, holder?: Record<string, unknown>) {
  if (isObj(theme)) {
    if ('style' in theme && !(STYLES as readonly unknown[]).includes(theme.style)) delete theme.style
    if ('accent' in theme && (typeof theme.accent !== 'string' || !ACCENT_RE.test(theme.accent))) delete theme.accent
  }
  if (holder && 'logo' in holder && !parseLogo(holder.logo, 'logo', [])) delete holder.logo
}

export function normalizeTurnShape(v: unknown): string[] {
  const notes: string[] = []
  if (!isObj(v)) return notes
  let stray = 0
  const fixSection = (sec: Record<string, unknown>): 'keep' | 'drop' => {
    const kind = sec.kind as SectionKind
    const rule = KIND_RULES[kind]
    if (!rule) return 'keep'
    // A field Drift doesn't use ("editorial": "editorial") is never shown, so it goes rather than
    // failing the draft; when it names one of this section's layouts it is taken as the layout.
    for (const k of Object.keys(sec)) {
      if (SECTION_FIELDS.includes(k)) continue
      const named = [k, sec[k]].find((x): x is string => typeof x === 'string' && rule.layouts.includes(x))
      if (named && (typeof sec.layout !== 'string' || !rule.layouts.includes(sec.layout))) sec.layout = named
      delete sec[k]
      stray++
    }
    if (rule.body === 'none' && 'body' in sec) delete sec.body
    if (rule.items === null && 'items' in sec) delete sec.items
    if (rule.link === 'none' && 'link' in sec) delete sec.link
    if (rule.artwork === null && 'artwork' in sec) delete sec.artwork
    if ('art' in sec && (!rule.art || !(ILLUSTRATIONS as readonly unknown[]).includes(sec.art))) delete sec.art
    if ('photo' in sec && (!rule.art || typeof sec.photo !== 'string' || !sec.photo.trim() || sec.photo.length > EXTRA_LIMITS.photo)) delete sec.photo
    if ('eyebrow' in sec && (typeof sec.eyebrow !== 'string' || !sec.eyebrow.trim() || sec.eyebrow.length > EXTRA_LIMITS.eyebrow)) delete sec.eyebrow
    if (typeof sec.layout !== 'string' || !rule.layouts.includes(sec.layout)) sec.layout = rule.layouts[0]
    if (rule.items && Array.isArray(sec.items)) {
      const allowed = new Set(['title', 'body', ...rule.itemFields])
      sec.items = (sec.items as unknown[]).filter(isObj).filter(it => {
        for (const k of Object.keys(it)) if (!allowed.has(k)) delete it[k]
        if ('art' in it && !(ILLUSTRATIONS as readonly unknown[]).includes(it.art)) delete it.art
        if ('price' in it && (typeof it.price !== 'string' || !PRICE_TEXT.test(it.price.trim()))) delete it.price
        for (const k of ['tag', 'unit', 'photo'] as const) if (k in it && (typeof it[k] !== 'string' || !(it[k] as string).trim() || (it[k] as string).length > EXTRA_LIMITS[k])) delete it[k]
        // The page numbers steps itself; a title of "1. Drop in" would show as "11. Drop in".
        if (kind === 'steps' && typeof it.title === 'string') it.title = it.title.replace(/^\s*(?:step\s*)?\d{1,2}\s*[.):-]\s*/i, '') || it.title
        return rule.itemRequired.every(k => typeof it[k] === 'string')
      })
    }
    // A gallery with no cards would show three blank tiles.
    if (kind === 'gallery' && (!Array.isArray(sec.items) || !sec.items.length)) return 'drop'
    if (rule.items && rule.items[0] > 0 && (!Array.isArray(sec.items) || sec.items.length < rule.items[0])) return 'drop'
    if (rule.body === 'required' && (typeof sec.body !== 'string' || !sec.body.trim())) return 'drop'
    return 'keep'
  }
  // A small model sometimes sends a single change, or a list of changes, without the
  // {"kind":"edit",...} wrapper around it (seen on a real GPU). Wrap it; it is checked as usual.
  if (!('kind' in v) && typeof v.op === 'string' && v.op in OP_FIELDS) {
    const op = { ...v }
    for (const k of Object.keys(v)) delete v[k]
    Object.assign(v, { kind: 'edit', operations: [op], assumptions: [] })
  }
  const page = isObj(v.document) && isObj(v.document.page) ? v.document.page : null
  if (v.kind === 'create' && isObj(v.document) && Array.isArray(v.document.highlights)) {
    v.document.highlights = (v.document.highlights as unknown[]).filter((h): h is string => typeof h === 'string' && !!h.trim() && h.length <= EXTRA_LIMITS.highlight).slice(0, EXTRA_LIMITS.maxHighlights)
  }
  if (v.kind === 'create' && isObj(v.document)) fixLook(v.document.theme, v.document)
  if (v.kind === 'create' && page && Array.isArray(page.sections)) {
    let secs = page.sections.filter(isObj) as Record<string, unknown>[]
    const mixed = secs.filter((sec, i) => fixKind(sec, i, secs.length)).length
    if (mixed) notes.push(`Fixed ${mixed} section type(s) the model mixed up with their layouts.`)
    const kept = secs.filter(sec => fixSection(sec) === 'keep')
    if (stray) notes.push(`Ignored ${stray} field(s) in the model's sections that Drift doesn't use.`)
    if (kept.length >= LIMITS.minSections && kept.length < secs.length) {
      notes.push(`Left out ${secs.length - kept.length} section(s) that were missing their content.`)
      secs = kept
    }
    let heroAt = secs.findIndex(sec => sec.kind === 'hero')
    if (heroAt < 0) {
      // No banner at all: turn the first opening-style section (text or call to action) into the
      // banner. Its own heading and text are kept as written; nothing is added.
      const n = secs.findIndex(sec => sec.kind === 'text' || sec.kind === 'cta')
      if (n >= 0) {
        const sec = secs[n]
        sec.kind = 'hero'
        fixSection(sec)
        heroAt = n
        notes.push('Used the opening section as the main banner.')
      }
    }
    if (heroAt > 0) {
      secs.unshift(...secs.splice(heroAt, 1))
      notes.push('Moved the main banner to the top.')
    }
    // A banner sent without its headline: use its own short label line, else the business name.
    const hero = secs[0]
    if (hero?.kind === 'hero' && (typeof hero.heading !== 'string' || !hero.heading.trim())) {
      const name = isObj(v.document) && typeof v.document.name === 'string' ? v.document.name.trim() : ''
      if (typeof hero.eyebrow === 'string' && hero.eyebrow.trim()) {
        hero.heading = hero.eyebrow.trim()
        delete hero.eyebrow
        notes.push('The main banner had no headline, so its small label line is used as the headline.')
      } else if (name) {
        hero.heading = name
        notes.push('The main banner had no headline, so it uses the business name.')
      }
    }
    const ids = secs.map(sec => sec.id).filter((x): x is string => typeof x === 'string')
    // A button goes to the contact section if there is one, otherwise to the last section that
    // isn't the button's own section.
    const targetFor = (own: unknown) => {
      const contact = secs.find(sec => sec.kind === 'contact' && sec.id !== own && typeof sec.id === 'string')
      if (contact) return contact.id as string
      return [...ids].reverse().find(x => x !== own)
    }
    for (const sec of secs) {
      const rule = KIND_RULES[sec.kind as SectionKind]
      if (!rule || rule.link === 'none') continue
      const link = sec.link
      const target = targetFor(sec.id)
      if (isObj(link)) {
        if (typeof link.targetId !== 'string' || !ids.includes(link.targetId) || link.targetId === sec.id) {
          if (target) link.targetId = target
        }
      } else if (rule.link === 'required' && target) {
        sec.link = { label: 'Get in touch', targetId: target }
      }
    }
    page.sections = secs
  }
  if (v.kind === 'edit' && Array.isArray(v.operations)) {
    for (const op of v.operations) {
      if (!isObj(op) || typeof op.op !== 'string' || !(op.op in OP_FIELDS)) continue
      // Extra fields on a change (e.g. "layout" on a text change) do nothing: drop them, and say so.
      const allowed: readonly string[] = OP_FIELDS[op.op as keyof typeof OP_FIELDS]
      const extra = Object.keys(op).filter(k => !allowed.includes(k))
      for (const k of extra) delete op[k]
      if (extra.length) notes.push(`Ignored ${extra.map(k => `"${k}"`).join(', ')} on a ${op.op} change (it has no effect there).`)
      if (op.op === 'insertSection' && isObj(op.section)) fixSection(op.section)
      if (op.op === 'setTheme') fixLook(op.theme)
    }
    if (!Array.isArray(v.assumptions)) v.assumptions = []
  }
  return notes
}

export function parseBuilderTurn(v: unknown): TurnResult {
  const issues: Issue[] = []
  if (!isObj(v)) return { ok: false, issues: ['turn must be a JSON object'] }
  switch (v.kind) {
    case 'create': {
      onlyKeys(v, ['kind', 'document', 'assumptions'], 'turn', issues)
      const document = parseDocument(v.document, issues)
      const assumptions = parseAssumptions(v, issues)
      if (document) issues.push(...semanticIssues(document))
      return issues.length || !document ? { ok: false, issues } : { ok: true, turn: { kind: 'create', document, assumptions } }
    }
    case 'edit': {
      onlyKeys(v, ['kind', 'operations', 'assumptions'], 'turn', issues)
      const raw = v.operations
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > LIMITS.maxEdits) return { ok: false, issues: [...issues, `operations: 1–${LIMITS.maxEdits} required`] }
      const operations: Edit[] = []
      raw.forEach((e, n) => {
        const parsed = parseEdit(e, `operations[${n}]`, issues)
        if (parsed) operations.push(parsed)
      })
      const assumptions = parseAssumptions(v, issues)
      return issues.length ? { ok: false, issues } : { ok: true, turn: { kind: 'edit', operations, assumptions } }
    }
    case 'answer': {
      onlyKeys(v, ['kind', 'reply', 'evidenceNodeIds'], 'turn', issues)
      const reply = str(v, 'reply', 'turn', LIMITS.maxReply, issues)
      const ev = v.evidenceNodeIds
      if (!Array.isArray(ev) || ev.length > 12 || ev.some(x => typeof x !== 'string' || !ID_RE.test(x))) issues.push('evidenceNodeIds: list of section ids')
      return issues.length || reply === undefined ? { ok: false, issues } : { ok: true, turn: { kind: 'answer', reply, evidenceNodeIds: ev as string[] } }
    }
    case 'clarify': {
      onlyKeys(v, ['kind', 'question', 'questions'], 'turn', issues)
      const question = str(v, 'question', 'turn', LIMITS.maxQuestion, issues)
      const questions = parseQuestions(v.questions, issues)
      return issues.length || question === undefined ? { ok: false, issues } : { ok: true, turn: questions.length ? { kind: 'clarify', question, questions } : { kind: 'clarify', question } }
    }
    case 'unsupported': {
      onlyKeys(v, ['kind', 'reason'], 'turn', issues)
      const reason = str(v, 'reason', 'turn', LIMITS.maxReply, issues)
      return issues.length || reason === undefined ? { ok: false, issues } : { ok: true, turn: { kind: 'unsupported', reason } }
    }
    default:
      return { ok: false, issues: ['kind must be one of create, edit, answer, clarify, unsupported'] }
  }
}

/** A compact JSON description of the schema for prompts (small models need it spelled out). */
export const SCHEMA_GUIDE = `One JSON object, one of:
{"kind":"create","document":DOC,"assumptions":[text]}
{"kind":"edit","operations":[OP,...1-12],"assumptions":[text]}
{"kind":"answer","reply":text,"evidenceNodeIds":[section ids]}
{"kind":"clarify","question":text, optional "questions":[{"ask":short question,"options":[2-5 short tap-to-answer choices]}, 1-4 items]}
{"kind":"unsupported","reason":text}
DOC = {"schemaVersion":1,"name":text,"purpose":text,
 "theme":{"palette":"paper|midnight|ocean|warm|forest|rose|ink|ember","display":"sans|serif","density":"airy|compact","corners":"soft|square", optional "style":"casual|professional|simple|bold", "accent":"#rrggbb"},
 optional "logo":LOGO,
 optional "highlights":[3-6 short phrases, max 40 chars, moving band ONLY when requested],
 "page":{"id":"home","title":text,"description":text,"sections":[SECTION, 3-10 items, first is hero]}}
SECTION = {"id":ID,"kind":K,"heading":text,"layout":L, optional "eyebrow":short label above the heading, "body":text, "art":ART, "photo":PHOTO, "items":[ITEM], "link":{"label":text,"targetId":"other-section-id"}}
ID = lowercase words joined by hyphens, different for every section (for example classes, visit-us)
ITEM = {"title":text,"body":text, optional "art":ART, "photo":PHOTO, "tag":short label, "price":PRICE, "unit":what the price is for}
PRICE = only a price the person wrote, copied exactly (a currency sign then digits), or "Free"; leave "price" out when the person gave none
PHOTO = what a picture of this should show, max 160 chars, concrete and visual, no people's names, no text in the picture (e.g. "a scruffy dog asleep on a cream sofa while a tabby cat watches")
ART = one built-in illustration: ${ILLUSTRATIONS.join('|')}
LOGO = {"mark":${LOGO_MARKS.join('|')},"shape":"circle|square|arch|hexagon|none","tone":"solid|soft|outline"}
Kinds and layouts: hero: split|centered|editorial|image-led (art, link to the most useful section) · text: editorial|centered|split (body required; split shows art beside it) · services: cards|rows (1-6 items; items may have art, tag, price, unit) · steps: numbered (2-6 items, title + body each) · pricing: cards|calculator (1-6 items, every item needs a price the person gave; calculator lets visitors add up a total) · faq: rows (1-6 items, title=question, body=answer, no link) · gallery: cards|editorial (items may have art, no link) · cta: centered|split (link required, may have art) · contact: centered|editorial (body required, no items, no link)
OP = {"op":"replaceText","targetId":id,"field":"heading|body","value":text} | {"op":"setTheme","theme":THEME} | {"op":"setLogo","logo":LOGO} | {"op":"insertSection","afterId":id|null,"section":SECTION} | {"op":"moveSection","targetId":id,"afterId":id|null} | {"op":"removeSection","targetId":id} | {"op":"setPhoto","targetId":id,"item":exact card title or null for the section's own picture,"value":PHOTO}
Headings max 120 characters, body max 800. Plain text only. Prices only if the person gave them.`
