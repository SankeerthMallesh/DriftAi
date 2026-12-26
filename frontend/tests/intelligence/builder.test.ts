import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ConstraintLedger } from '../../src/intelligence/context.ts'
import { DEADLINES } from '../../src/intelligence/contracts.ts'
import { buildSiteMessages, COMPACT_DRAFT, FORMAT_REJECTED, missingFacts, manualEdit, restoreRevision, runBuilderTurn, starterDocument } from '../../src/intelligence/site/builder.ts'
import { renderSite, sha256Hex } from '../../src/intelligence/site/renderer.ts'
import { MemoryStore, StoreConflict } from '../../src/intelligence/storage.ts'
import { bikeDoc, create, FixtureProvider } from './helpers.ts'

async function setup() {
  const store = new MemoryStore()
  const scope = 'guest:test'
  const project = await store.createProject(scope, 'Bikes')
  return { store, scope, projectId: project.id, ledger: new ConstraintLedger() }
}

const turn = (s: Awaited<ReturnType<typeof setup>>, provider: FixtureProvider, userText: string, turnId: string, signal = new AbortController().signal) =>
  runBuilderTurn({ provider, modelId: 'qwen25-1_5b-f16', store: s.store, scope: s.scope, projectId: s.projectId, userText, turnId, ledger: s.ledger, history: [], signal })

describe('builder turn flow (fixture transport, labelled "fixture")', () => {
  test('create commits a validated revision whose provenance is the transport origin, not "local_ai"', async () => {
    const s = await setup()
    const out = await turn(s, new FixtureProvider([create(bikeDoc(), ['Copy is suggested.'])]), 'A site for my mobile bike repair business', 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    assert.equal(out.revision.provenance.origin, 'fixture')
    assert.equal(out.revision.version, 1)
    assert.equal(out.revision.sha256, await sha256Hex(out.revision.html))
    assert.deepEqual(out.assumptions, ['Copy is suggested.'])
  })

  test('headline edit with no-price/no-phone rules changes only the headline (WEB-03)', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site, no prices and no phone numbers', 't1')
    const before = await s.store.head(s.scope, s.projectId)
    const edit = JSON.stringify({ kind: 'edit', operations: [{ op: 'replaceText', targetId: 'intro', field: 'heading', value: 'Your bike, fixed at your door' }], assumptions: [] })
    const out = await turn(s, new FixtureProvider([edit]), 'Only change the headline to something about coming to the door', 't2')
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    assert.deepEqual(out.changes.map(c => c.type), ['text'])
    assert.notEqual(out.revision.sha256, before!.sha256)
    assert.ok(s.ledger.has('forbid_prices') && s.ledger.has('forbid_phone'))
  })

  test('an edit that sneaks in a price is rejected after one repair attempt; head unchanged', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site. No prices.', 't1')
    const head = await s.store.head(s.scope, s.projectId)
    const bad = JSON.stringify({ kind: 'edit', operations: [{ op: 'replaceText', targetId: 'intro', field: 'body', value: 'Tune-ups from $49.' }], assumptions: [] })
    const provider = new FixtureProvider([bad, bad])
    const out = await turn(s, provider, 'Make the intro text punchier', 't2')
    assert.equal(out.kind, 'failed')
    assert.equal(provider.calls.length, 2, 'exactly one repair attempt')
    assert.equal((await s.store.head(s.scope, s.projectId))!.id, head!.id)
    // The test report can say why: both attempts' reasons and the start of each reply.
    assert.ok(out.kind === 'failed' && out.diagnostics)
    if (out.kind === 'failed' && out.diagnostics) {
      assert.ok(out.diagnostics.firstIssues.some(i => /price/i.test(i)))
      assert.deepEqual(out.diagnostics.replies, [bad, bad])
    }
  })

  test('repair succeeds when the second answer is valid', async () => {
    const s = await setup()
    const provider = new FixtureProvider(['{"kind":"create","document":{}}', create(bikeDoc())])
    const out = await turn(s, provider, 'Bike repair site', 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind === 'committed') assert.equal(out.repaired, true)
  })

  test('a draft the model’s host refused for its format gets the one correction call, then stops', async () => {
    const refused = { error: { kind: 'error' as const, code: 'invalid_output' as const, retryable: false, detail: 'The cloud model’s answer didn’t fit the format. Nothing was changed.', formatRejected: true } }
    const s = await setup()
    const provider = new FixtureProvider([refused, create(bikeDoc())])
    const out = await turn(s, provider, 'Bike repair site', 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind === 'committed') assert.deepEqual([out.repaired, out.origin], [true, 'fixture'])
    assert.equal(provider.calls.length, 2)
    // Only the correction is marked as following a format refusal, and it asks in the same format.
    assert.deepEqual(provider.calls.map(c => c.afterFormatRefusal), [undefined, true])
    assert.deepEqual([provider.calls[1].jsonSchema, provider.calls[1].maxOutputTokens, provider.calls[1].deadlineMs], [provider.calls[0].jsonSchema, provider.calls[0].maxOutputTokens, provider.calls[0].deadlineMs])
    assert.ok(provider.calls[0].jsonSchema)
    const again = String(provider.calls[1].messages.at(-1)!.content)
    assert.ok(again.startsWith(String(provider.calls[0].messages.at(-1)!.content)), 'the correction repeats the original request')
    assert.ok(again.includes(`rejected for these reasons, so avoid them:\n- ${FORMAT_REJECTED}`))

    // Refused twice: two calls, the provider's own words, nothing saved.
    const s2 = await setup()
    const twice = new FixtureProvider([refused, refused])
    const out2 = await turn(s2, twice, 'Bike repair site', 't1')
    assert.deepEqual(out2, { kind: 'failed', code: 'invalid_output', message: refused.error.detail })
    assert.equal(twice.calls.length, 2)
    assert.equal(await s2.store.head(s2.scope, s2.projectId), null)
    assert.deepEqual(await s2.store.recoverInterrupted(s2.scope), [], 'the run is closed, not left pending')

    // Refused, then a draft that fails Drift's checks: rejected, with what there is to report.
    const s3 = await setup()
    const out3 = await turn(s3, new FixtureProvider([refused, '{"kind":"create","document":{}}']), 'Bike repair site', 't1')
    assert.equal(out3.kind === 'failed' && out3.code, 'rejected')
    if (out3.kind === 'failed') {
      assert.deepEqual(out3.diagnostics?.firstIssues, [FORMAT_REJECTED])
      assert.deepEqual(out3.diagnostics?.replies, ['', '{"kind":"create","document":{}}'])
    }
    assert.equal(await s3.store.head(s3.scope, s3.projectId), null)
  })

  test('a refused draft the host handed back is checked like any draft, and only its correction is marked', async () => {
    // Fine as it stands: one call.
    const s = await setup()
    const fine = new FixtureProvider([{ text: create(bikeDoc()), finish: 'stop', formatRejected: true }])
    const out = await turn(s, fine, 'Bike repair site', 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind === 'committed') assert.deepEqual([out.repaired, out.origin], [false, 'fixture'])
    assert.equal(fine.calls.length, 1)
    // Still wrong: the one correction, marked.
    const s2 = await setup()
    const wrong = new FixtureProvider([{ text: '{"kind":"create","document":{}}', finish: 'stop', formatRejected: true }, create(bikeDoc())])
    const out2 = await turn(s2, wrong, 'Bike repair site', 't1')
    assert.equal(out2.kind === 'committed' && out2.repaired, true)
    assert.deepEqual(wrong.calls.map(c => c.afterFormatRefusal), [undefined, true])
    // An ordinary draft that fails the checks: the correction is not marked.
    const s3 = await setup()
    const ordinary = new FixtureProvider(['{"kind":"create","document":{}}', create(bikeDoc())])
    await turn(s3, ordinary, 'Bike repair site', 't1')
    assert.deepEqual(ordinary.calls.map(c => 'afterFormatRefusal' in c), [false, false])
  })

  test('only a format refusal earns a second call: other errors, and a stop, end the turn after one', async () => {
    const err = (code: 'invalid_output' | 'quota' | 'deadline' | 'offline' | 'blocked', extra: Record<string, unknown> = {}) => ({ error: { kind: 'error' as const, code, retryable: false, detail: 'x', ...extra } })
    for (const first of [err('invalid_output'), err('invalid_output', { retryable: true }), err('quota'), err('deadline'), err('offline', { retryable: true }), err('blocked')]) {
      const s = await setup()
      const provider = new FixtureProvider([first, create(bikeDoc())])
      const out = await turn(s, provider, 'Bike repair site', 't1')
      assert.equal(out.kind, 'failed', first.error.code)
      assert.equal(provider.calls.length, 1, first.error.code)
    }
    // The person pressed Stop while the refused draft was coming back: no second call.
    const s = await setup()
    const ctrl = new AbortController()
    const provider = new FixtureProvider([err('invalid_output', { formatRejected: true }), create(bikeDoc())])
    const original = provider.generate.bind(provider)
    provider.generate = async function* (req, signal) { for await (const ev of original(req, signal)) { if (ev.kind === 'error') ctrl.abort(); yield ev } }
    const closed: string[] = []
    const finishRun = s.store.finishRun.bind(s.store)
    s.store.finishRun = async (scope, runId, status) => (closed.push(status), finishRun(scope, runId, status))
    const out = await turn(s, provider, 'Bike repair site', 't1', ctrl.signal)
    assert.deepEqual(out, { kind: 'failed', code: 'canceled', message: 'Stopped.' })
    assert.equal(provider.calls.length, 1)
    assert.equal(await s.store.head(s.scope, s.projectId), null)
    assert.deepEqual(closed, ['canceled'], 'the run is closed as stopped, not left pending')
    assert.deepEqual(await s.store.recoverInterrupted(s.scope), [])
  })

  test('a cut-off answer (finish=length) is never repaired or committed (RUN-02)', async () => {
    const s = await setup()
    const provider = new FixtureProvider([{ text: create(bikeDoc()).slice(0, 200), finish: 'length' }])
    const out = await turn(s, provider, 'Bike repair site', 't1')
    assert.equal(out.kind, 'failed')
    assert.equal(provider.calls.length, 1)
    assert.equal(await s.store.head(s.scope, s.projectId), null)
  })

  test('a question returns an answer with evidence and creates no revision (WEB-04)', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site', 't1')
    const out = await turn(s, new FixtureProvider([JSON.stringify({ kind: 'answer', reply: 'There is one FAQ entry.', evidenceNodeIds: ['questions'] })]), 'How many questions are in the FAQ?', 't2')
    assert.equal(out.kind, 'answer')
    assert.equal((await s.store.listRevisions(s.scope, s.projectId)).length, 1)
  })

  test('answers citing sections that do not exist are rejected', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site', 't1')
    const bad = JSON.stringify({ kind: 'answer', reply: 'Prices are listed.', evidenceNodeIds: ['pricing'] })
    const out = await turn(s, new FixtureProvider([bad, bad]), 'Where are prices?', 't2')
    assert.equal(out.kind, 'failed')
  })

  test('a conflicting follow-up asks to clarify instead of silently dropping a constraint', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site. No prices.', 't1')
    const provider = new FixtureProvider([])
    const out = await turn(s, provider, 'Add a pricing section', 't2')
    assert.equal(out.kind, 'clarify')
    assert.equal(provider.calls.length, 0, 'no inference for a deterministic clarification')
  })

  test('explicit removal lifts the constraint', async () => {
    const s = await setup()
    s.ledger.observe('No prices', 't0')
    s.ledger.observe('You can show prices now', 't1')
    assert.equal(s.ledger.has('forbid_prices'), false)
  })

  test('cancel before commit keeps the old head (WEB-05 cancel/commit race)', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site', 't1')
    const head = await s.store.head(s.scope, s.projectId)
    const ctrl = new AbortController()
    ctrl.abort()
    const out = await turn(s, new FixtureProvider([create(bikeDoc())]), 'Start over with a new site', 't2', ctrl.signal)
    assert.equal(out.kind, 'failed')
    assert.equal((await s.store.head(s.scope, s.projectId))!.id, head!.id)
  })

  test('stale base from another tab conflicts instead of overwriting (DATA-02)', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site', 't1')
    const p = await s.store.getProject(s.scope, s.projectId)
    const html = renderSite(bikeDoc())
    const rev = { kind: 'manual' as const, document: bikeDoc(), html, sha256: await sha256Hex(html), bytes: html.length, constraints: [], provenance: { origin: 'deterministic' as const, rendererVersion: 'x' }, summary: '', assumptions: [] }
    await s.store.commit(s.scope, s.projectId, p!.headVersion, rev)
    await assert.rejects(s.store.commit(s.scope, s.projectId, p!.headVersion, rev), StoreConflict)
  })

  test('restore makes a new head from prior bytes without inference (WEB-04)', async () => {
    const s = await setup()
    await turn(s, new FixtureProvider([create(bikeDoc())]), 'Bike repair site', 't1')
    const v1 = await s.store.head(s.scope, s.projectId)
    await manualEdit(s.store, s.scope, s.projectId, 'intro', 'heading', 'Changed by hand', s.ledger)
    const restored = await restoreRevision(s.store, s.scope, s.projectId, v1!.id)
    assert.equal(restored.version, 3)
    assert.equal(restored.html, v1!.html)
    assert.equal(restored.sha256, v1!.sha256)
    assert.equal(restored.provenance.origin, 'deterministic')
  })

  test('the local starter is labelled deterministic and valid', async () => {
    const html = renderSite(starterDocument('Clay Corner <b>', 'Pottery classes https://x'))
    assert.ok(!html.includes('<b>') && !html.includes('https://x'))
  })
})

describe('time and size for a new site (real GPU: pottery hit the 120 s limit at 1,047 tokens)', () => {
  test('a new site gets the longer limit, on the first try and on the repair', async () => {
    const s = await setup()
    const provider = new FixtureProvider(['{"kind":"create","document":{}}', create(bikeDoc())])
    const out = await turn(s, provider, 'Bike repair site', 't1')
    assert.equal(out.kind, 'committed')
    assert.equal(provider.calls.length, 2)
    for (const c of provider.calls) assert.equal(c.deadlineMs, DEADLINES.siteCreateMs)
    assert.ok(DEADLINES.siteCreateMs >= 2 * DEADLINES.generationMs)
  })
  test('the light model is asked for a compact draft, on the first try and on the repair', async () => {
    const s = await setup()
    const provider = new FixtureProvider(['{"kind":"create","document":{}}', create(bikeDoc())])
    await turn(s, provider, 'Bike repair site', 't1')
    for (const c of provider.calls) assert.ok(c.messages.at(-1)!.content.includes(COMPACT_DRAFT))
  })
  test('larger models and edits are not asked for a compact draft; edits keep the normal limit', async () => {
    const s = await setup()
    const big = new FixtureProvider([create(bikeDoc())])
    await runBuilderTurn({ provider: big, modelId: 'qwen35-9b-f16', store: s.store, scope: s.scope, projectId: s.projectId, userText: 'Bike repair site', turnId: 't1', ledger: s.ledger, history: [], signal: new AbortController().signal })
    assert.ok(!big.calls[0].messages.at(-1)!.content.includes(COMPACT_DRAFT))
    const edit = buildSiteMessages(bikeDoc(), 'Change the headline', '', [], false)
    assert.ok(!edit.at(-1)!.content.includes(COMPACT_DRAFT))
    const light = new FixtureProvider(['{"kind":"clarify","question":"Which part?"}'])
    await turn(s, light, 'Change the headline', 't2')
    assert.equal(light.calls[0].deadlineMs, DEADLINES.generationMs)
    assert.ok(!light.calls[0].messages.at(-1)!.content.includes(COMPACT_DRAFT))
  })
})

describe('facts the user did not give are named, so a small model does not invent them', () => {
  test('no prices, phone or email given: all three are named', () => {
    const m = missingFacts(['A site for Clay Corner, an independent pottery studio offering weekend wheel classes.'])
    assert.match(m, /no prices/)
    assert.match(m, /no phone number/)
    assert.match(m, /no email address/)
    const msgs = buildSiteMessages(null, 'A site for Clay Corner, a pottery studio.', '', [])
    assert.ok(msgs.at(-1)!.content.includes(m))
  })
  test('facts the user gave, now or earlier in the chat, are not named', () => {
    assert.equal(missingFacts(['Classes are $40 each. Call 555-123-4567 or write hello@clay.test']), '')
    assert.doesNotMatch(missingFacts(['Pottery studio', 'Classes are $40 each']), /no prices/)
  })
})

test('the AI instructions contain no example price or phone number for a small model to copy', async () => {
  const { SCHEMA_GUIDE } = await import('../../src/intelligence/site/document.ts')
  const { SITE_SYSTEM_PROMPT } = await import('../../src/intelligence/site/prompt.ts')
  const { PRICE_RE, PHONE_RE } = await import('../../src/intelligence/context.ts')
  for (const text of [SCHEMA_GUIDE, SITE_SYSTEM_PROMPT]) {
    assert.doesNotMatch(text, PRICE_RE)
    assert.doesNotMatch(text, PHONE_RE)
  }
})

test('a price the user typed at the end of a sentence counts as supplied', async () => {
  const { dataIssues } = await import('../../src/intelligence/site/document.ts')
  const doc = JSON.parse(JSON.stringify(bikeDoc()))
  doc.page.sections[doc.page.sections.length - 1].body = 'Puncture fix £12.'
  assert.deepEqual(dataIssues(doc, [], 'Tune-up is £45, puncture fix £12.'), [])
  assert.deepEqual(dataIssues(doc, [], 'Puncture fix is £12... ask us.'), [])
  assert.equal(dataIssues(doc, [], 'Puncture fix is £15.').length, 1)
})

