/**
 * Atomic edits: every operation is applied to a copy; if any fails, nothing changes. The result is
 * re-validated as a whole, compared structurally with the base, and checked against the scope the
 * user authorised for this turn.
 */
import { parseSection, semanticIssues, type Edit, type Section, type SiteDocument, type Theme } from './document.ts'
import { STYLE_NAMES } from './theme.ts'

export type Change =
  | { type: 'text'; sectionId: string; field: 'heading' | 'body'; before: string; after: string }
  | { type: 'items'; sectionId: string }
  | { type: 'photo'; sectionId: string; item: string | null }
  | { type: 'section-props'; sectionId: string }
  | { type: 'theme'; before: Theme; after: Theme }
  | { type: 'logo' }
  | { type: 'inserted'; sectionId: string }
  | { type: 'removed'; sectionId: string }
  | { type: 'moved'; sectionId: string }
  | { type: 'page'; field: 'name' | 'purpose' | 'title' | 'description' }

export type EditScope = { kind: 'any' } | { kind: 'headline'; sectionId: string }

export type ApplyResult = { ok: true; document: SiteDocument; changes: Change[] } | { ok: false; issues: string[] }

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

export function applyEdits(base: SiteDocument, operations: ReadonlyArray<Edit>): ApplyResult {
  const doc = clone(base)
  const sections = doc.page.sections
  const issues: string[] = []
  const indexOf = (id: string) => sections.findIndex(s => s.id === id)
  for (const [n, op] of operations.entries()) {
    const at = `operations[${n}]`
    switch (op.op) {
      case 'replaceText': {
        const i = indexOf(op.targetId)
        if (i < 0) {
          issues.push(`${at}: no section "${op.targetId}"`)
          break
        }
        const s = sections[i]
        if (op.field === 'body') {
          const probe: string[] = []
          parseSection({ ...s, body: op.value }, at, probe)
          if (probe.length) {
            issues.push(...probe)
            break
          }
          s.body = op.value
        } else s.heading = op.value
        break
      }
      case 'setTheme':
        // The style and own colour stay unless this change sets new ones; a new palette brings its own colour.
        doc.theme = {
          ...op.theme,
          ...(op.theme.style ?? doc.theme.style ? { style: op.theme.style ?? doc.theme.style } : {}),
          ...(op.theme.accent ? { accent: op.theme.accent } : doc.theme.accent && op.theme.palette === doc.theme.palette ? { accent: doc.theme.accent } : {}),
        }
        break
      case 'setLogo':
        doc.logo = { ...op.logo }
        break
      case 'insertSection': {
        if (indexOf(op.section.id) >= 0) {
          issues.push(`${at}: id "${op.section.id}" already exists`)
          break
        }
        const after = op.afterId === null ? -1 : indexOf(op.afterId)
        if (op.afterId !== null && after < 0) {
          issues.push(`${at}: no section "${op.afterId}" to insert after`)
          break
        }
        sections.splice(after + 1, 0, clone(op.section))
        break
      }
      case 'moveSection': {
        const from = indexOf(op.targetId)
        if (from < 0) {
          issues.push(`${at}: no section "${op.targetId}"`)
          break
        }
        if (op.afterId === op.targetId) {
          issues.push(`${at}: cannot move a section after itself`)
          break
        }
        const [moved] = sections.splice(from, 1)
        const after = op.afterId === null ? -1 : indexOf(op.afterId)
        if (op.afterId !== null && after < 0) {
          issues.push(`${at}: no section "${op.afterId}"`)
          break
        }
        sections.splice(after + 1, 0, moved)
        break
      }
      case 'setPhoto': {
        const i = indexOf(op.targetId)
        if (i < 0) {
          issues.push(`${at}: no section "${op.targetId}"`)
          break
        }
        const s = sections[i]
        if (op.item === null) {
          const probe: string[] = []
          parseSection({ ...s, photo: op.value }, at, probe)
          if (probe.length) {
            issues.push(...probe)
            break
          }
          s.photo = op.value
          break
        }
        const want = op.item.trim().toLowerCase()
        const it = (s.items ?? []).find(x => x.title.trim().toLowerCase() === want)
        if (!it) {
          issues.push(`${at}: no card titled "${op.item}" in "${op.targetId}"`)
          break
        }
        const before = it.photo
        it.photo = op.value
        const probe: string[] = []
        parseSection(s, at, probe)
        if (probe.length) {
          if (before === undefined) delete it.photo
          else it.photo = before
          issues.push(...probe)
        }
        break
      }
      case 'removeSection': {
        const i = indexOf(op.targetId)
        if (i < 0) issues.push(`${at}: no section "${op.targetId}"`)
        else sections.splice(i, 1)
        break
      }
    }
  }
  if (issues.length) return { ok: false, issues }
  const semantic = semanticIssues(doc)
  if (semantic.length) return { ok: false, issues: semantic }
  return { ok: true, document: doc, changes: diffDocuments(base, doc) }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Structural diff used for scope checks and for the reply text. */
export function diffDocuments(a: SiteDocument, b: SiteDocument): Change[] {
  const out: Change[] = []
  for (const f of ['name', 'purpose'] as const) if (a[f] !== b[f]) out.push({ type: 'page', field: f })
  for (const f of ['title', 'description'] as const) if (a.page[f] !== b.page[f]) out.push({ type: 'page', field: f })
  if (!same(a.theme, b.theme)) out.push({ type: 'theme', before: a.theme, after: b.theme })
  if (!same(a.logo, b.logo)) out.push({ type: 'logo' })
  const byId = (d: SiteDocument) => new Map(d.page.sections.map(s => [s.id, s] as [string, Section]))
  const A = byId(a)
  const B = byId(b)
  for (const id of A.keys()) if (!B.has(id)) out.push({ type: 'removed', sectionId: id })
  for (const id of B.keys()) if (!A.has(id)) out.push({ type: 'inserted', sectionId: id })
  for (const [id, sb] of B) {
    const sa = A.get(id)
    if (!sa) continue
    if (sa.heading !== sb.heading) out.push({ type: 'text', sectionId: id, field: 'heading', before: sa.heading, after: sb.heading })
    if ((sa.body ?? '') !== (sb.body ?? '')) out.push({ type: 'text', sectionId: id, field: 'body', before: sa.body ?? '', after: sb.body ?? '' })
    // A changed picture description is its own change, so the reply says so instead of "Updated the list".
    const noPhotos = (s: Section) => (s.items ?? []).map(({ photo: _p, ...rest }) => rest)
    if (!same(noPhotos(sa), noPhotos(sb))) out.push({ type: 'items', sectionId: id })
    else (sb.items ?? []).forEach((it, n) => {
      if ((sa.items?.[n]?.photo ?? '') !== (it.photo ?? '')) out.push({ type: 'photo', sectionId: id, item: it.title })
    })
    if ((sa.photo ?? '') !== (sb.photo ?? '')) out.push({ type: 'photo', sectionId: id, item: null })
    if (sa.kind !== sb.kind || sa.layout !== sb.layout || !same(sa.link, sb.link) || sa.artwork !== sb.artwork) out.push({ type: 'section-props', sectionId: id })
  }
  const orderA = a.page.sections.map(s => s.id).filter(id => B.has(id))
  const orderB = b.page.sections.map(s => s.id).filter(id => A.has(id))
  orderB.forEach((id, n) => {
    if (orderA[n] !== id) out.push({ type: 'moved', sectionId: id })
  })
  return out
}

export function scopeIssues(changes: ReadonlyArray<Change>, scope: EditScope): string[] {
  if (scope.kind === 'any') return []
  const bad = changes.filter(c => !(c.type === 'text' && c.field === 'heading' && c.sectionId === scope.sectionId))
  const issues = bad.map(c => `change outside the requested headline: ${c.type}${'sectionId' in c ? ` on "${c.sectionId}"` : ''}`)
  if (!changes.some(c => c.type === 'text' && c.field === 'heading' && c.sectionId === scope.sectionId)) issues.push('the headline was not changed')
  return issues
}

function describeTheme(a: Theme, b: Theme): string {
  const parts: string[] = []
  if (b.style && a.style !== b.style) parts.push(`Switched to the ${STYLE_NAMES[b.style].toLowerCase()} style.`)
  if (b.accent && a.accent !== b.accent) parts.push(`Changed the main color to ${b.accent}.`)
  else if (a.palette !== b.palette || a.accent !== b.accent) parts.push(`Switched the colors to ${b.palette}.`)
  if (!parts.length) parts.push(`Switched the look to ${b.palette}, ${b.display}, ${b.density}.`)
  return parts.join(' ')
}

export function describeChanges(changes: ReadonlyArray<Change>, doc: SiteDocument): string {
  if (!changes.length) return 'Nothing changed.'
  const name = (id: string) => {
    const s = doc.page.sections.find(x => x.id === id)
    return s ? `“${s.heading.slice(0, 40)}”` : `“${id}”`
  }
  const parts = changes.map(c => {
    switch (c.type) {
      case 'text':
        return c.field === 'heading' ? `Changed the heading to ${name(c.sectionId)}.` : `Rewrote the text in ${name(c.sectionId)}.`
      case 'items':
        return `Updated the list in ${name(c.sectionId)}.`
      case 'photo':
        return c.item ? `Changed the picture for “${c.item.slice(0, 40)}”.` : `Changed the picture in ${name(c.sectionId)}.`
      case 'section-props':
        return `Adjusted the layout or link of ${name(c.sectionId)}.`
      case 'theme':
        return describeTheme(c.before, c.after)
      case 'logo':
        return 'Made a new logo.'
      case 'inserted':
        return `Added the section ${name(c.sectionId)}.`
      case 'removed':
        return `Removed a section (“${c.sectionId}”).`
      case 'moved':
        return `Moved ${name(c.sectionId)}.`
      case 'page':
        return `Updated the page ${c.field}.`
    }
  })
  return [...new Set(parts)].join(' ')
}

export function heroId(doc: SiteDocument): string {
  return doc.page.sections[0]?.id ?? ''
}
