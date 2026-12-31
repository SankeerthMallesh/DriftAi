import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ConstraintLedger } from '../../src/intelligence/context.ts'
import { safeParseJson } from '../../src/intelligence/json.ts'
import { dataIssues, parseBuilderTurn, semanticIssues } from '../../src/intelligence/site/document.ts'
import { applyEdits, scopeIssues } from '../../src/intelligence/site/editor.ts'
import { ARTIFACT_CSP, escapeHtml, renderSite, safeFileName, sha256Hex, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { SOLID_SCRIPT } from '../../src/intelligence/site/solidScript.ts'
import { bikeDoc } from './helpers.ts'

describe('strict JSON intake (RUN-02, SEC-01)', () => {
  test('accepts the handoff example planner output (plus a third section: pages now need 3)', () => {
    const raw = `{"kind":"create","document":{"schemaVersion":1,"name":"Spoke & Spanner","purpose":"Mobile bicycle repair","theme":{"palette":"paper","display":"sans","density":"airy","corners":"soft"},"page":{"id":"home","title":"Spoke & Spanner","description":"Mobile bicycle repair","sections":[{"id":"intro","kind":"hero","heading":"A better ride starts here","body":"Tell us what feels different on your ride.","layout":"split","link":{"label":"Explore repairs","targetId":"repairs"}},{"id":"repairs","kind":"services","heading":"Make every ride smoother","layout":"rows","items":[{"title":"Repair planning","body":"Describe the issue so the right repair can be discussed."}]},{"id":"questions","kind":"faq","heading":"Questions","layout":"rows","items":[{"title":"Do you come to me?","body":"Yes, repairs happen where your bike is."}]}]}},"assumptions":["Service wording is proposed copy; confirm before use."]}`
    const p = safeParseJson(raw)
    assert.ok(p.ok)
    const t = parseBuilderTurn(p.ok ? p.value : null)
    assert.ok(t.ok, JSON.stringify(t))
  })
  test('rejects a page thinner than three sections', () => {
    const d = bikeDoc()
    d.page.sections = d.page.sections.slice(0, 2)
    assert.ok(semanticIssues(d).some(i => i.includes('3–10 sections')))
  })
  test('rejects prototype keys, deep nesting, oversize, control and bidi characters', () => {
    assert.equal(safeParseJson('{"__proto__":{"x":1}}').ok, false)
    assert.equal(safeParseJson('{"a":{"constructor":1}}').ok, false)
    assert.equal(safeParseJson('{"a":' + '['.repeat(20) + ']'.repeat(20) + '}').ok, false)
    assert.equal(safeParseJson('{"a":"' + 'x'.repeat(70_000) + '"}').ok, false)
    assert.equal(safeParseJson('{"a":"bad\\u0007"}').ok, false)
    assert.equal(safeParseJson('{"a":"evil\\u202Etxt"}').ok, false)
    assert.equal(safeParseJson('not json').ok, false)
    assert.equal(safeParseJson('```json\n{"a":1}\n```').ok, true)
  })
  test('rejects unknown fields, unknown ops, wrong layouts per kind and missing items', () => {
    const doc = bikeDoc() as unknown as Record<string, unknown>
    assert.equal(parseBuilderTurn({ kind: 'create', document: { ...doc, extra: 1 }, assumptions: [] }).ok, false)
    assert.equal(parseBuilderTurn({ kind: 'edit', operations: [{ op: 'runShell', cmd: 'rm -rf /' }] }).ok, false)
    const bad = bikeDoc()
    bad.page.sections[1].layout = 'split'
    assert.equal(parseBuilderTurn({ kind: 'create', document: bad, assumptions: [] }).ok, false)
    const noItems = bikeDoc()
    delete noItems.page.sections[2].items
    assert.equal(parseBuilderTurn({ kind: 'create', document: noItems, assumptions: [] }).ok, false)
    assert.equal(parseBuilderTurn({ kind: 'publish' }).ok, false)
  })
  test('rejects HTML, scripts, event handlers, CSS urls, links and meta refresh inside text', () => {
    const payloads = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      'background:url(https://evil.example/x)',
      'Visit https://evil.example',
      'javascript:alert(1)',
      '<meta http-equiv="refresh" content="0;url=//evil">',
      '<iframe srcdoc="x">',
      'www.evil.example',
      '@import "x.css"',
      '&#60;script&#62;',
    ]
    for (const p of payloads) {
      const d = bikeDoc()
      d.page.sections[0].heading = p.slice(0, 120)
      const t = parseBuilderTurn({ kind: 'create', document: d, assumptions: [] })
      assert.equal(t.ok, false, `should reject ${p}`)
    }
  })
  test('semantic rules: hero first, one hero, unique ids, live anchors (WEB-05)', () => {
    const d = bikeDoc()
    d.page.sections[1].id = 'intro'
    assert.ok(semanticIssues(d).some(i => i.includes('duplicate')))
    const e = bikeDoc()
    e.page.sections[0].link = { label: 'Go', targetId: 'nowhere' }
    assert.ok(semanticIssues(e).some(i => i.includes('missing section')))
    const f = bikeDoc()
    f.page.sections.reverse()
    assert.ok(semanticIssues(f).some(i => i.includes('first section')))
  })
  test('invented contact data and forbidden prices are caught deterministically', () => {
    const ledger = new ConstraintLedger()
    ledger.observe('Make a site for my bakery. No prices and no phone numbers please.', 't1')
    const d = bikeDoc()
    d.page.sections[1].items![0].body = 'Tune-up from $49.'
    assert.ok(dataIssues(d, ledger.active('site'), 'bakery').some(i => i.includes('no prices')))
    const p = bikeDoc()
    p.page.sections[0].body = 'Call 555-201-3344 today.'
    assert.ok(dataIssues(p, [], 'bakery').some(i => i.includes('invented phone')))
    assert.deepEqual(dataIssues(p, [], 'my number is 555-201-3344'), [])
    const m = bikeDoc()
    m.page.sections[0].body = 'Email hello@spoke.example for help.'
    assert.ok(dataIssues(m, [], 'bikes').some(i => i.includes('invented email')))
    const priced = bikeDoc()
    priced.page.sections[1].items![0].body = 'Tune-up from $49.'
    assert.ok(dataIssues(priced, [], 'bike repair').some(i => i.includes('never supplied')))
    assert.deepEqual(dataIssues(priced, [], 'Tune-ups are $49'), [])
  })
})

describe('atomic edits and scope (WEB-03, WEB-05)', () => {
  test('headline-only edit changes exactly one field and keeps everything else byte-identical', () => {
    const base = bikeDoc()
    const r = applyEdits(base, [{ op: 'replaceText', targetId: 'intro', field: 'heading', value: 'Bikes fixed where you are' }])
    assert.ok(r.ok)
    if (!r.ok) return
    assert.deepEqual(r.changes, [{ type: 'text', sectionId: 'intro', field: 'heading', before: 'A better ride starts here', after: 'Bikes fixed where you are' }])
    assert.deepEqual(scopeIssues(r.changes, { kind: 'headline', sectionId: 'intro' }), [])
    const rest = structuredClone(r.document)
    rest.page.sections[0].heading = base.page.sections[0].heading
    assert.deepEqual(rest, base)
  })
  test('an extra change outside the requested headline is rejected', () => {
    const r = applyEdits(bikeDoc(), [
      { op: 'replaceText', targetId: 'intro', field: 'heading', value: 'New' },
      { op: 'replaceText', targetId: 'repairs', field: 'heading', value: 'Sneaky' },
    ])
    assert.ok(r.ok)
    if (r.ok) assert.ok(scopeIssues(r.changes, { kind: 'headline', sectionId: 'intro' }).length > 0)
  })
  test('one bad op makes the whole batch fail and leaves the base untouched', () => {
    const base = bikeDoc()
    const before = JSON.stringify(base)
    const r = applyEdits(base, [
      { op: 'replaceText', targetId: 'intro', field: 'heading', value: 'Fine' },
      { op: 'removeSection', targetId: 'ghost' },
    ])
    assert.equal(r.ok, false)
    assert.equal(JSON.stringify(base), before)
  })
  test('removing a section that is the target of a link is rejected (dangling anchor)', () => {
    const r = applyEdits(bikeDoc(), [{ op: 'removeSection', targetId: 'repairs' }])
    assert.equal(r.ok, false)
  })
  test('inserting a duplicate id or moving the hero down is rejected', () => {
    const dup = applyEdits(bikeDoc(), [{ op: 'insertSection', afterId: 'intro', section: { id: 'repairs', kind: 'text', heading: 'x', body: 'y', layout: 'editorial' } }])
    assert.equal(dup.ok, false)
    const moved = applyEdits(bikeDoc(), [{ op: 'moveSection', targetId: 'intro', afterId: 'questions' }])
    assert.equal(moved.ok, false)
  })
})

describe('trusted renderer and artifact (SEC-01, WEB-06)', () => {
  test('escapes model text once and produces a link-free artifact with no script but our own with CSP first', async () => {
    const d = bikeDoc()
    d.page.sections[2].items![0].title = 'Is "5 > 3" & fine?'
    const html = renderSite(d)
    assert.ok(html.includes('Is &quot;5 &gt; 3&quot; &amp; fine?'))
    assert.deepEqual(staticArtifactIssues(html), [])
    assert.ok(html.indexOf(ARTIFACT_CSP) < html.indexOf('<body'))
    assert.ok(!/<script/i.test(html.replace(`<script>${SOLID_SCRIPT}</script>`, '')))
    assert.equal((await sha256Hex(html)).length, 64)
  })
  test('static checks catch anything unsafe in bytes', () => {
    const base = renderSite(bikeDoc())
    for (const bad of ['<script>x</script>', '<a href="https://x.example">x</a>', '<div onclick="x">', '<style>a{background:url(x)}</style>', '<style>@font-face{font-family:x;src:url(data:font/woff2;base64,d09GMgAB)}</style>', '<meta http-equiv="refresh" content="0">', '<img src="x">']) {
      assert.ok(staticArtifactIssues(base.replace('</main>', bad + '</main>')).length > 0, bad)
    }
  })
  test('same document renders byte-identical output (stable hashes)', async () => {
    assert.equal(await sha256Hex(renderSite(bikeDoc())), await sha256Hex(renderSite(bikeDoc())))
  })
  test('escapeHtml and safe download names', () => {
    assert.equal(escapeHtml(`<'">&`), '&lt;&#39;&quot;&gt;&amp;')
    assert.equal(safeFileName('Spoke & Spanner: "Best" <bikes>', 3), 'spoke-spanner-best-bikes-v3.html')
    assert.equal(safeFileName('../../etc/passwd', 1), 'etcpasswd-v1.html')
  })
})

test('JSON intake accepts one object with a short line of text around it (no-grammar fallback)', async () => {
  const { safeParseJson } = await import('../../src/intelligence/json.ts')
  const r = safeParseJson('Here is the JSON:\n{"kind":"clarify","question":"Which city?"}\nDone.')
  assert.equal(r.ok, true)
  assert.equal(safeParseJson('x'.repeat(300) + '{"a":1}').ok, false)
})

describe('changing a picture from the chat', () => {
  test('setPhoto changes one card picture and says so', async () => {
    const { describeChanges } = await import('../../src/intelligence/site/editor.ts')
    const base = bikeDoc()
    const r = applyEdits(base, [{ op: 'setPhoto', targetId: 'repairs', item: 'repair planning', value: 'a bike on a stand with its rear wheel off, tools laid out' }])
    assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
    if (!r.ok) return
    const card = r.document.page.sections.find(s => s.id === 'repairs')!.items![0]
    assert.equal(card.photo, 'a bike on a stand with its rear wheel off, tools laid out')
    assert.deepEqual(r.changes, [{ type: 'photo', sectionId: 'repairs', item: 'Repair planning' }])
    assert.equal(describeChanges(r.changes, r.document), 'Changed the picture for “Repair planning”.')
    assert.equal(base.page.sections.find(s => s.id === 'repairs')!.items![0].photo, undefined, 'the base is untouched')
  })

  test('setPhoto on the hero itself, and refusals for a missing card, a card kind with no pictures, or text too long', () => {
    const hero = applyEdits(bikeDoc(), [{ op: 'setPhoto', targetId: 'intro', item: null, value: 'a mechanic truing a wheel in a van' }])
    assert.equal(hero.ok && hero.document.page.sections[0].photo, 'a mechanic truing a wheel in a van')
    assert.equal(applyEdits(bikeDoc(), [{ op: 'setPhoto', targetId: 'repairs', item: 'Nope', value: 'a wheel' }]).ok, false)
    assert.equal(applyEdits(bikeDoc(), [{ op: 'setPhoto', targetId: 'questions', item: 'Do you come to me?', value: 'a van' }]).ok, false)
    assert.equal(parseBuilderTurn({ kind: 'edit', operations: [{ op: 'setPhoto', targetId: 'repairs', item: null, value: 'x'.repeat(161) }], assumptions: [] }).ok, false)
  })

  test('the model may send setPhoto and is told to use it', async () => {
    const t = parseBuilderTurn({ kind: 'edit', operations: [{ op: 'setPhoto', targetId: 'repairs', item: 'Repair planning', value: 'a bike on a stand' }], assumptions: [] })
    assert.equal(t.ok, true, JSON.stringify(!t.ok && t.issues))
    const { SITE_SYSTEM_PROMPT } = await import('../../src/intelligence/site/prompt.ts')
    assert.match(SITE_SYSTEM_PROMPT, /use setPhoto/)
    const { SCHEMA_GUIDE } = await import('../../src/intelligence/site/document.ts')
    assert.match(SCHEMA_GUIDE, /"op":"setPhoto"/)
  })
})
