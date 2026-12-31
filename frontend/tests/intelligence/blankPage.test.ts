import assert from 'node:assert/strict'
import { test } from 'node:test'
import { composePage, renderChecked, type SectionInput } from '../../src/intelligence/site/blankPage.ts'
import { dataIssues, parseBuilderTurn } from '../../src/intelligence/site/document.ts'
import { ARTIFACT_CSP, renderSite, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { SOLID_SCRIPT } from '../../src/intelligence/site/solidScript.ts'
import { bikeDoc } from './helpers.ts'

function page(): Parameters<typeof composePage>[0] {
  return {
    name: 'Oak & Clay', headline: 'Bowls from the riverbank', intro: 'Thrown in small batches.',
    layout: 'centered', color: '',
    sections: [
      { heading: 'The collection', body: 'Small bowls are $25.\nLarge bowls are $40.', layout: 'editorial' },
      { heading: 'Visit us', body: 'Ask for “Oak” at the market.', layout: 'centered' },
    ],
  }
}

test('keeps the author’s words, order, layout and prices without adding sections or actions', () => {
  const input = page()
  const original = structuredClone(input)
  const { doc, html } = composePage(input)
  assert.deepEqual(input, original)
  assert.equal(doc.name, input.name)
  assert.deepEqual(doc.page.sections, [
    { id: 'hero', kind: 'hero', heading: input.headline, body: input.intro, layout: input.layout },
    ...input.sections.map((s, i) => ({ ...s, id: 'section-' + (i + 1), kind: 'text' })),
  ])
  assert.equal(parseBuilderTurn({ kind: 'create', document: doc, assumptions: [] }).ok, true)
  assert.deepEqual(dataIssues(doc, [], JSON.stringify(input)), [])
  assert.equal(html, renderSite(doc))
  assert.equal(html, composePage(input).html)
  assert.ok(html.includes(ARTIFACT_CSP))
  assert.ok(html.includes('<title>Oak &amp; Clay</title>'))
  assert.ok(html.includes('<p>Small bowls are $25.</p><p>Large bowls are $40.</p>'))
  assert.doesNotMatch(html.replace(`<script>${SOLID_SCRIPT}</script>`, ''), /<script\b|<form\b|href="(?!#)|<iframe\b/i)
  assert.deepEqual(staticArtifactIssues(html), [])
})

test('preserves all layout choices, renders split columns for unrecognized subjects and respects colors', () => {
  const input = page()
  input.name = 'Sol'
  input.headline = 'One two three'
  input.layout = 'split'
  input.sections.unshift({ heading: 'Four', body: 'Five six seven', layout: 'split' })
  const palettes = new Set<string>()
  for (const color of ['', 'violet', 'blue', 'light'] as const) {
    const { doc, html } = composePage({ ...input, color })
    palettes.add(JSON.stringify(doc.theme))
    assert.deepEqual(doc.page.sections.map(s => s.layout), ['split', 'split', 'editorial', 'centered'])
    assert.ok(html.includes('hero l-split has-art'))
    assert.ok(html.includes('class="showcase"'))
    assert.deepEqual(staticArtifactIssues(html), [])
  }
  assert.equal(palettes.size, 4)
})

test('accepts upper bounds without clipping the introduction or sections', () => {
  const section: SectionInput = { heading: 's'.repeat(120), body: 'b'.repeat(800), layout: 'editorial' }
  const { doc } = composePage({
    ...page(), name: 'a'.repeat(80), headline: 'h'.repeat(120), intro: 'i'.repeat(800),
    sections: Array(9).fill(section),
  })
  assert.equal(doc.page.sections[0].body?.length, 800)
  assert.equal(doc.page.description, 'h'.repeat(120))
  assert.equal(doc.page.sections[9].body, section.body)
})

test('rejects missing or oversized copy, wrong counts and invalid layout or color choices', () => {
  const input = page()
  for (const change of [
    { name: '  ' }, { name: 'n'.repeat(81) }, { headline: '' }, { headline: 'h'.repeat(121) },
    { intro: '\n' }, { intro: 'i'.repeat(801) }, { sections: input.sections.slice(0, 1) },
    { sections: Array(10).fill(input.sections[0]) },
  ]) assert.throws(() => composePage({ ...input, ...change }), /name|headline|introduction|sections/i)
  for (const change of [{ heading: '' }, { body: '' }, { heading: 'h'.repeat(121) }, { body: 'b'.repeat(801) }]) {
    assert.throws(() => composePage({ ...input, sections: [input.sections[0], { ...input.sections[1], ...change }] }), /section 2/)
  }
  assert.throws(() => composePage({ ...input, color: '__proto__' as never }), /palette/)
  assert.throws(() => composePage({ ...input, layout: 'rows' as never }), /layout/)
})

test('rejects unsafe text before preview, including text caught only by the final static check', () => {
  for (const body of ['<script>x</script>', 'https://example.org', 'www.example.org', 'a\u202Eb', 'one\u0000two', 'x onclick=bad']) {
    const input = page()
    input.sections[0].body = body
    assert.throws(() => composePage(input), /plain text|hidden|safely/)
  }
})

test('direct edits to other validated document types are checked before rendering too', () => {
  const doc = bikeDoc()
  doc.page.sections[0].heading = 'Choose a wheel size'
  assert.equal(renderChecked(doc), renderSite(doc))
  for (const mutate of [
    () => { doc.page.sections[0].heading = 'javascript:bad' },
    () => { doc.page.sections[0].heading = 'x\u202Ey' },
    () => { doc.page.sections[0].link = { label: 'Go', targetId: 'missing' } },
    () => { doc.page.sections[0].id = doc.page.sections[1].id },
    () => { doc.theme.accent = 'red;display:none' },
    () => { Object.assign(doc, { scripts: [] }) },
  ]) {
    const before = structuredClone(doc)
    mutate()
    assert.throws(() => renderChecked(doc))
    Object.assign(doc, before)
  }
})
