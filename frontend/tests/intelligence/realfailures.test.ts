/**
 * Regressions from the first real-GPU run (Qwen2.5 1.5B on a MacBook Air, 2026-12-20):
 *  - bike:        cta with `items` and no `link`, hero not first
 *  - bookkeeping: services / faq sections without `items`
 *  - pottery:     repair prompt (with the whole rejected draft) overflowed the 4096-token window
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeTurnShape, parseBuilderTurn } from '../../src/intelligence/site/document.ts'
import { builderTurnSchema } from '../../src/intelligence/site/schema.ts'
import { bikeDoc } from './helpers.ts'

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

test('bike-style draft: cta with items + no link, hero second → tidied and valid', () => {
  const doc = clone(bikeDoc()) as any
  const hero = doc.page.sections.find((s: any) => s.kind === 'hero')
  const rest = doc.page.sections.filter((s: any) => s !== hero)
  doc.page.sections = [{ id: 'book', kind: 'cta', heading: 'Book a visit', layout: 'centered', items: [{ title: 'x', body: 'y' }] }, hero, ...rest]
  const turn = { kind: 'create', document: doc, assumptions: [] }
  assert.equal(parseBuilderTurn(clone(turn)).ok, false)
  const notes = normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  assert.equal((turn.document as any).page.sections[0].kind, 'hero')
  const cta = (turn.document as any).page.sections.find((s: any) => s.kind === 'cta')
  assert.equal(cta.items, undefined)
  assert.ok(cta.link && cta.link.targetId !== 'book')
  assert.ok(notes.some(n => /banner to the top/.test(n)))
})

test('bookkeeping-style draft: services/faq without items are left out, rest kept', () => {
  const doc = clone(bikeDoc()) as any
  doc.page.sections.push({ id: 'svc2', kind: 'services', heading: 'What we do', layout: 'cards' }, { id: 'faq2', kind: 'faq', heading: 'Questions', layout: 'rows' })
  const turn = { kind: 'create', document: doc, assumptions: [] }
  const notes = normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  assert.ok(!(turn.document as any).page.sections.some((s: any) => s.id === 'svc2' || s.id === 'faq2'))
  assert.ok(notes.some(n => /Left out 2/.test(n)))
})

test('tidy-up never invents content: a draft with no hero still fails', () => {
  const doc = clone(bikeDoc()) as any
  doc.page.sections = doc.page.sections.filter((s: any) => s.kind !== 'hero')
  const turn = { kind: 'create', document: doc, assumptions: [] }
  normalizeTurnShape(turn)
  assert.equal(parseBuilderTurn(turn).ok, false)
})

test('grammar schema is per section kind (cta has no items and requires link)', () => {
  const s = JSON.parse(builderTurnSchema(false))
  const create = s.anyOf.find((k: any) => k.properties.kind.const === 'create')
  const kinds = create.properties.document.properties.page.properties.sections.items.anyOf
  const cta = kinds.find((k: any) => k.properties.kind.const === 'cta')
  assert.equal(cta.properties.items, undefined)
  assert.ok(cta.required.includes('link'))
  const faq = kinds.find((k: any) => k.properties.kind.const === 'faq')
  assert.ok(faq.required.includes('items'))
})

/**
 * Regressions from the second real-GPU run (same Mac, 2026-12-20 00:13):
 *  - bike:             no hero at all, and the last section's button pointed at a missing "contact"
 *  - edit bookkeeping: "GrammarMatcherInitError ... Aborted()" on the first streamed chunk
 *                      (edit-mode grammar was twice the size of the create grammar)
 */
test('bike, second run: no hero + last button to a missing section → opening section becomes the banner, button retargeted', () => {
  const doc = clone(bikeDoc()) as any
  doc.page.sections = [
    { id: 'about', kind: 'text', heading: 'Repairs where your bike is', body: 'We come to you with tools and parts.', layout: 'editorial' },
    doc.page.sections[1],
    { id: 'short-id', kind: 'cta', heading: 'Book a repair', layout: 'centered', link: { label: 'Book now', targetId: 'contact' } },
  ]
  const turn = { kind: 'create', document: doc, assumptions: [] }
  assert.equal(parseBuilderTurn(clone(turn)).ok, false)
  const notes = normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  const secs = (turn.document as any).page.sections
  assert.equal(secs[0].kind, 'hero')
  assert.equal(secs[0].heading, 'Repairs where your bike is') // its own words, nothing added
  const cta = secs.find((s: any) => s.id === 'short-id')
  assert.notEqual(cta.link.targetId, 'short-id')
  assert.ok(secs.some((s: any) => s.id === cta.link.targetId))
  assert.ok(notes.some(n => /opening section as the main banner/.test(n)))
})

test('a button pointing at its own section is retargeted, never left pointing at itself', () => {
  const doc = clone(bikeDoc()) as any
  doc.page.sections.push({ id: 'book', kind: 'cta', heading: 'Book', layout: 'centered', link: { label: 'Book', targetId: 'book' } })
  const turn = { kind: 'create', document: doc, assumptions: [] }
  normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  assert.notEqual((turn.document as any).page.sections.at(-1).link.targetId, 'book')
})

test('edit-mode grammar is no larger than the create grammar that worked on the real GPU', () => {
  const editMode = builderTurnSchema(true)
  const createMode = builderTurnSchema(false)
  assert.ok(editMode.length <= createMode.length, `${editMode.length} > ${createMode.length}`)
  const s = JSON.parse(editMode)
  const edit = s.anyOf.find((k: any) => k.properties.kind.const === 'edit')
  const ops = edit.properties.operations.items.anyOf.map((o: any) => o.properties.op.const)
  assert.deepEqual(ops, ['replaceText', 'setTheme', 'setLogo', 'insertSection', 'moveSection', 'removeSection', 'setPhoto'])
  const insert = edit.properties.operations.items.anyOf.find((o: any) => o.properties.op.const === 'insertSection').properties.section
  assert.ok(insert.properties.kind.enum.includes('cta') && insert.properties.kind.enum.includes('hero'))
})

// Real GPU replies to "Only change the headline to something warmer" (smoke test 2026-12-20).
test('an extra field on a change is dropped, and said so in the assumptions', () => {
  const turn = JSON.parse('{"kind":"edit","operations":[{"op":"replaceText","targetId":"hero","field":"heading","value":"Ledger Lane is your trusted advisor.","layout":"centered"}],"assumptions":[]}')
  const notes = normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  assert.deepEqual(turn.operations[0], { op: 'replaceText', targetId: 'hero', field: 'heading', value: 'Ledger Lane is your trusted advisor.' })
  assert.ok(notes.some(n => /Ignored "layout" on a replaceText change/.test(n)))
})

test('a single change sent without its wrapper is wrapped as an edit', () => {
  const turn = JSON.parse('{"op":"replaceText","targetId":"hero","field":"heading","value":"Ledger Lane: Trusted Advice for Small Businesses"}')
  normalizeTurnShape(turn)
  const r = parseBuilderTurn(turn)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  assert.ok(r.ok && r.turn.kind === 'edit' && r.turn.operations.length === 1)
})

test('wrapping and tidying never let a bad change through', () => {
  for (const raw of ['{"op":"deleteEverything","targetId":"hero"}', '{"op":"replaceText","targetId":"hero","field":"price","value":"x"}', '{"kind":"edit","operations":[{"op":"removeSection"}],"assumptions":[]}']) {
    const turn = JSON.parse(raw)
    normalizeTurnShape(turn)
    assert.equal(parseBuilderTurn(turn).ok, false, raw)
  }
})
