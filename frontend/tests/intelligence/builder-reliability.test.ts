/**
 * The website builder's success, failure, retry and edit paths, for the faults seen on a real GPU:
 * stray brackets after a good answer, one invented phone number costing the whole draft, opening
 * hours taken for a phone number, and the person's own instructions printed on their page.
 * The model is a fixture that replays replies. No AI runs here.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { findPhones, ConstraintLedger } from '../../src/intelligence/context.ts'
import { mendJsonText, safeParseJson } from '../../src/intelligence/json.ts'
import { MemoryStore } from '../../src/intelligence/storage.ts'
import { retryAdvice, runBuilderTurn } from '../../src/intelligence/site/builder.ts'
import { directionFor, directionNote } from '../../src/intelligence/site/direction.ts'
import { allText, dataIssues, unsupportedIn, type SiteDocument } from '../../src/intelligence/site/document.ts'
import { builderTurnSchema, schemaHasSite, turnSchemaFor } from '../../src/intelligence/site/schema.ts'
import { cutUnsupported } from '../../src/intelligence/site/supported.ts'
import { bikeDoc, create, FixtureProvider } from './helpers.ts'

const BIKE = 'A site for Spoke & Spanner, a mobile bicycle repair service that comes to your home in the city. Friendly and practical. No prices and no phone numbers.'
const HEADLINE = 'Only change the headline to something warmer and more personal.'

async function session() {
  const store = new MemoryStore()
  const projectId = (await store.createProject('t', 'p')).id
  const ledger = new ConstraintLedger()
  const history: Array<{ role: 'user' | 'assistant'; text: string }> = []
  let n = 0
  return {
    store, projectId, ledger,
    async run(userText: string, provider: FixtureProvider, signal = new AbortController().signal) {
      const out = await runBuilderTurn({ provider, modelId: 'qwen25-1_5b-f16', store, scope: 't', projectId, userText, turnId: `t${++n}`, ledger, history: [...history], signal })
      history.push({ role: 'user', text: userText })
      return out
    },
    head: async () => (await store.head('t', projectId))!.document,
  }
}
const edit = (...operations: unknown[]) => JSON.stringify({ kind: 'edit', operations, assumptions: [] })
const headline = (value: string, targetId = 'intro', field = 'heading') => ({ op: 'replaceText', targetId, field, value })
const page = (d: SiteDocument) => allText(d).join('\n')

describe('punctuation slips after a good answer', () => {
  // The four replies recorded from Qwen 2.5 1.5B on this Mac's GPU, as it wrote them.
  const REAL = [
    '{"kind":"edit","operations":[{"op":"replaceText","targetId":"hero","field":"heading","value":"Ledger Lane, your trusted neighborhood bookkeepers. Trusted for over a decade."}]}"',
    '{"kind":"edit","operations":[{"op":"replaceText","targetId":"hero","field":"heading","value":"Ledger Lane: Trusted and Calm"}}]',
    '{"kind":"edit","operations":[{"op":"replaceText","targetId":"hero","field":"heading","value":"Ledger Lane, your trusted financial partner."}]}"',
    '{"kind":"edit","operations":[{"op":"replaceText","targetId":"hero","field":"heading" ,"value":"Ledger Lane is your trusty financial partner."}]}"',
  ]
  for (const [n, raw] of REAL.entries()) test(`recorded reply ${n + 1} parses with every word intact`, () => {
    assert.throws(() => JSON.parse(raw), 'it really was broken')
    const r = safeParseJson(raw)
    assert.ok(r.ok)
    const op = (r.value as { operations: Array<{ value: string }> }).operations[0]
    assert.ok(raw.includes(`"value":"${op.value}"`))
  })
  test('anything worse than a slip is still refused', () => {
    for (const bad of [
      '{"kind":"edit","operations":[{"op":"replaceText","value":"cut off mid',
      '{"kind":"edit","operations":[{"op":"removeSection","targetId":"a"},',
      '{"a":1} {"b":2}',
      '{"a":1} and then I would also suggest',
      '{"a":[[[[1',
      '{"a":1,,"b":2}',
      '[1,2]',
    ]) assert.equal(safeParseJson(bad).ok, false, bad)
    assert.equal(mendJsonText('{"a":{"b":{"c":{"d":{"e":1}'), null, 'more than three marks is not a slip')
  })
  test('a mend never touches text inside quotes, and forbidden keys stay forbidden', () => {
    const r = safeParseJson('{"a":"brackets ]}} and \\"quotes\\" stay"}"')
    assert.deepEqual(r, { ok: true, value: { a: 'brackets ]}} and "quotes" stay' } })
    assert.equal(safeParseJson('{"__proto__":{"x":1}}"').ok, false)
  })
})

describe('phone numbers', () => {
  test('hours, dates, years and lists of prices are not phone numbers', () => {
    for (const t of ['Open 9.00 - 17.30', 'Open 09:00-17:30 weekdays', 'Since 2019 - 2024', 'On 2026-12-26 at noon', 'On 26/12/2026', '12.50 14.00 16.50', 'Room for 1200 people']) assert.deepEqual(findPhones(t), [], t)
    for (const t of ['(555) 123-4567', '+44 20 7946 0958', '020 7946 0958', '01.23.45.67.89', '555-0123', '9876543210']) assert.equal(findPhones(`Call ${t} today`).length, 1, t)
  })
  test('a site with opening hours is no longer refused when the person asked for no phone number', () => {
    const doc = bikeDoc()
    doc.page.sections[0].body = 'Open 9.00 - 17.30 on weekdays.'
    assert.deepEqual(dataIssues(doc, [{ kind: 'forbid_phone', active: true }] as never, 'Open 9.00 - 17.30 on weekdays. No phone numbers.'), [])
  })
  test('"three nights in a row" is not a street, "12 Railway Street" is', () => {
    assert.deepEqual(unsupportedIn('Fully booked 3 nights in a row', new Set(), ''), [])
    assert.equal(unsupportedIn('Find us at 12 Railway Street', new Set(), '')[0]?.kind, 'address')
  })
})

describe('a new site', () => {
  test('an invented phone number costs its clause, not the draft, and nothing of the kind is left', async () => {
    const s = await session()
    const doc = bikeDoc()
    doc.purpose = 'Mobile bicycle repair. No prices or phone numbers.'
    doc.highlights = ['Mobile bicycle repair', 'no prices or phone numbers']
    doc.page.sections[0].body = 'We come to your home in the city, or call (555) 123-4567.'
    const last = doc.page.sections[doc.page.sections.length - 1]
    last.body = 'Call us at (555) 123-4567 to book.'
    const model = new FixtureProvider([create(doc)])
    const out = await s.run(BIKE, model)
    assert.equal(out.kind, 'committed')
    assert.equal(model.calls.length, 1, 'no second model call was needed')
    const text = page(await s.head())
    assert.deepEqual(findPhones(text), [])
    assert.doesNotMatch(text, /no prices|phone numbers|call us/i)
    assert.match(text, /We come to your home in the city/)
    if (out.kind === 'committed') assert.match(out.assumptions.join(' '), /Left out phone numbers, as you asked/)
  })
  test('the person\'s own phone, email and prices are never cut, even when the model rewrites the number', async () => {
    const said = 'A site for Spoke & Spanner, a mobile bicycle repair service. Call 020 7946 0958 or email hi@spoke.example. Tune-up £45.'
    const doc = bikeDoc()
    doc.page.sections[0].body = 'Tune-up £45. Call +44 20 7946 0958 or email hi@spoke.example.'
    const before = structuredClone(doc)
    assert.deepEqual(cutUnsupported(doc, [], said), [])
    assert.equal(doc.page.sections[0].body, 'Tune-up £45. Call 020 7946 0958 or email hi@spoke.example.')
    before.page.sections[0].body = doc.page.sections[0].body
    assert.deepEqual(doc, before, 'nothing else moved')
  })
  test('a price list whose prices were all invented becomes a plain list of services', () => {
    const doc = bikeDoc()
    doc.page.sections.splice(1, 0, { id: 'prices', kind: 'pricing', heading: 'Prices', layout: 'calculator', items: [{ title: 'Bicycle repair', body: 'At your home.', price: '$49', unit: 'per visit' }] })
    const notes = cutUnsupported(doc, [], BIKE)
    const x = doc.page.sections[1]
    assert.deepEqual([x.kind, x.heading, x.items![0].price, x.items![0].unit], ['services', 'What we offer', undefined, undefined])
    assert.match(notes[0], /Left out a price/)
  })
  test('no page keeps a gallery of blank tiles, even one too short to lose a section', async () => {
    const blank = { id: 'gallery', kind: 'gallery' as const, heading: 'Gallery', layout: 'cards', artwork: 'abstract' as const, items: [] }
    const s = await session()
    const doc = bikeDoc()
    doc.page.sections.splice(1, 0, blank)
    await s.run(BIKE, new FixtureProvider([create(doc)]))
    assert.ok(!(await s.head()).page.sections.some(x => x.kind === 'gallery'))
    const s2 = await session()
    const short = bikeDoc()
    short.page.sections = [short.page.sections[0], short.page.sections[1], blank]
    assert.equal((await s2.run(BIKE, new FixtureProvider([create(short), create(bikeDoc())]))).kind, 'committed')
    assert.ok((await s2.head()).page.sections.every(x => x.kind !== 'gallery' || x.items!.length > 0))
  })
})

describe('retry and failure', () => {
  test('a broken first draft is corrected once, and the correction is told exactly why', async () => {
    const s = await session()
    const model = new FixtureProvider(['not json at all', create(bikeDoc())])
    const out = await s.run(BIKE, model)
    assert.ok(out.kind === 'committed' && out.repaired)
    assert.match(model.calls[1].messages.at(-1)!.content, /rejected for these reasons/)
  })
  test('two bad drafts: nothing is saved, there is no third call, and sending again works', async () => {
    const s = await session()
    const model = new FixtureProvider(['nope', 'nope', create(bikeDoc())])
    const out = await s.run(BIKE, model)
    assert.ok(out.kind === 'failed' && out.code === 'rejected')
    assert.equal(model.calls.length, 2)
    assert.equal(await s.store.head('t', s.projectId), null)
    assert.equal(retryAdvice('rejected').again, 'now')
    assert.equal((await s.run(BIKE, model)).kind, 'committed')
  })
  test('offline, used-up and stopped turns are never repaired and keep the site', async () => {
    const s = await session()
    await s.run(BIKE, new FixtureProvider([create(bikeDoc())]))
    const before = JSON.stringify(await s.head())
    for (const code of ['offline', 'quota', 'deadline', 'canceled'] as const) {
      const model = new FixtureProvider([{ error: { kind: 'error', code, retryable: false } }])
      const out = await s.run('Make the intro shorter', model)
      assert.ok(out.kind === 'failed' && out.code === code)
      assert.equal(model.calls.length, 1)
    }
    assert.equal(JSON.stringify(await s.head()), before)
    assert.deepEqual([retryAdvice('quota').again, retryAdvice('storage_full').again, retryAdvice('unsupported_device').again], ['later', 'change', 'no'])
  })
})

describe('follow-up edits', () => {
  const opened = async () => { const s = await session(); await s.run(BIKE, new FixtureProvider([create(bikeDoc())])); return s }

  test('the recorded headline edit now lands, and only the headline changes', async () => {
    const s = await opened()
    const before = await s.head()
    const out = await s.run(HEADLINE, new FixtureProvider(['{"kind":"edit","operations":[{"op":"replaceText","targetId":"intro","field":"heading|body","value":"Bicycle repair that comes home to you"}]}"']))
    assert.equal(out.kind, 'committed')
    const after = await s.head()
    assert.equal(after.page.sections[0].heading, 'Bicycle repair that comes home to you')
    after.page.sections[0].heading = before.page.sections[0].heading
    assert.deepEqual(after, before)
  })
  test('extra changes on a headline-only request are left out and named, not a reason to fail', async () => {
    const s = await opened()
    const model = new FixtureProvider([edit(headline('Repairs at your home, by a friend'), { op: 'removeSection', targetId: 'visit' })])
    const out = await s.run(HEADLINE, model)
    assert.ok(out.kind === 'committed')
    assert.equal(model.calls.length, 1)
    assert.deepEqual(out.changes.map(c => c.type), ['text'])
    assert.match(out.assumptions.join(' '), /left out 1 other change/)
  })
  test('a headline-only request answered with a body change is still refused', async () => {
    const s = await opened()
    const wrong = edit({ op: 'replaceText', targetId: 'intro', field: 'body', value: 'We repair bicycles at your home.' })
    assert.equal((await s.run(HEADLINE, new FixtureProvider([wrong, wrong]))).kind, 'failed')
  })
  test('"add my phone number" without the number invents none and says what is needed', async () => {
    const s = await session()
    await s.run('A site for Spoke & Spanner, a mobile bicycle repair service in the city.', new FixtureProvider([create(bikeDoc())]))
    const before = JSON.stringify(await s.head())
    const bad = edit({ op: 'replaceText', targetId: 'intro', field: 'body', value: 'Call 555-123-4567.' })
    const out = await s.run('Add my phone number', new FixtureProvider([bad, bad]))
    assert.ok(out.kind === 'failed')
    assert.match(out.message, /Tell me exactly what it should say/)
    assert.equal(JSON.stringify(await s.head()), before)
  })
  test('and with the number, it is added as written', async () => {
    const s = await session()
    await s.run('A site for Spoke & Spanner, a mobile bicycle repair service in the city.', new FixtureProvider([create(bikeDoc())]))
    const out = await s.run('Add my phone number, 020 7946 0958', new FixtureProvider([edit({ op: 'replaceText', targetId: 'intro', field: 'body', value: 'Mobile bicycle repair in the city. Call 020 7946 0958.' })]))
    assert.equal(out.kind, 'committed')
    assert.match(page(await s.head()), /020 7946 0958/)
  })
  test('an answer about the site may not make up a phone number either', async () => {
    const s = await opened()
    const say = (reply: string) => JSON.stringify({ kind: 'answer', reply, evidenceNodeIds: [] })
    const out = await s.run('How do people reach me?', new FixtureProvider([say('Your page has a contact section. They can call 555-123-4567.')]))
    assert.ok(out.kind === 'answer')
    assert.equal(out.reply, 'Your page has a contact section.')
  })
})

describe('formats and fresh looks', () => {
  test('a follow-up asks for a much smaller format, and the servers still learn a site is open', () => {
    const full = builderTurnSchema(true).length
    assert.ok(turnSchemaFor('edit').length < full * 0.65, `${turnSchemaFor('edit').length} of ${full}`)
    assert.ok(turnSchemaFor('headline', 'intro').length < 600)
    assert.deepEqual([schemaHasSite(turnSchemaFor('edit')), schemaHasSite(turnSchemaFor('headline', 'x')), schemaHasSite(turnSchemaFor('restart')), schemaHasSite(turnSchemaFor('new')), schemaHasSite('{}'), schemaHasSite(undefined)], [true, true, true, false, undefined, undefined])
  })
  test('starting over gets a whole site\'s room; a small edit does not', async () => {
    const s = await session()
    await s.run(BIKE, new FixtureProvider([create(bikeDoc())]))
    const small = new FixtureProvider([edit(headline('Bicycle repair at home'))])
    await s.run('Change the headline', small)
    const again = new FixtureProvider([create(bikeDoc())])
    await s.run('Start over with a new site', again)
    assert.ok(again.calls[0].maxOutputTokens > small.calls[0].maxOutputTokens)
    assert.match(again.calls[0].messages[1].content, /For a fresh look/)
    assert.doesNotMatch(small.calls[0].messages[1].content, /For a fresh look/)
  })
  test('looks vary between tries, fit the words used, and avoid the one being replaced', () => {
    const tries = Array.from({ length: 40 }, (_, i) => directionFor('A calm yoga studio', `t${i}`))
    assert.ok(new Set(tries.map(d => JSON.stringify(d))).size > 20)
    assert.ok(tries.every(d => ['ocean', 'paper', 'forest'].includes(d.palette)))
    assert.deepEqual(directionFor('A calm yoga studio', 'same'), directionFor('A calm yoga studio', 'same'))
    const old = bikeDoc()
    assert.ok(Array.from({ length: 20 }, (_, i) => directionFor('Bike repair', `t${i}`, old)).every(d => d.palette !== old.theme.palette))
    assert.doesNotMatch(directionNote('A dark green shop', 'x'), /palette/)
  })
})
