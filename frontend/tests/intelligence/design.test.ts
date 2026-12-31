/**
 * Designed sites (renderer v2): illustrations, highlights band, steps, pricing cards, calculator.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dataIssues, normalizeTurnShape, parseBuilderTurn, type SiteDocument } from '../../src/intelligence/site/document.ts'
import { CALC_SCRIPT, CALC_SCRIPT_SHA256, SPIN_SCRIPT, SPIN_SCRIPT_SHA256, guessArt, renderSite, shortLabel, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { SOLID_SCRIPT, SOLID_SCRIPT_SHA256 } from '../../src/intelligence/site/solidScript.ts'
import { builderTurnSchema } from '../../src/intelligence/site/schema.ts'
import { ILLUSTRATIONS, illustrationSvg } from '../../src/intelligence/site/illustrations.ts'

const doc = (): any => ({ schemaVersion: 1, name: 'Biscuit House', purpose: 'Dog and cat sitting', theme: { palette: 'warm', display: 'serif', density: 'airy', corners: 'soft' },
  highlights: ['Sofa sleepovers', 'A photo every day'],
  page: { id: 'home', title: 'Biscuit House', description: 'Pet sitting by the same two people.', sections: [
    { id: 'top', kind: 'hero', layout: 'split', eyebrow: 'Same two people', heading: 'Pet sitting with familiar faces.', art: 'dog', link: { label: 'Plan a stay', targetId: 'book' } },
    { id: 'steps', kind: 'steps', layout: 'numbered', heading: 'Before you leave', items: [{ title: 'Come for tea', body: 'Half an hour.' }, { title: 'Tell us the rules', body: 'We write it down.' }] },
    { id: 'book', kind: 'pricing', layout: 'calculator', heading: 'When are you away?', link: { label: 'Ask about dates', targetId: 'hello' }, items: [{ title: 'Sleepovers', body: 'At ours', price: '$65', unit: 'a night' }, { title: 'House visits', body: 'At yours', price: '$28', unit: 'a visit' }] },
    { id: 'hello', kind: 'contact', layout: 'centered', heading: 'Say hello', body: 'Tell us your dates.' } ] } })
const parse = (d: unknown) => { const t = { kind: 'create', document: d, assumptions: [] }; normalizeTurnShape(t); return parseBuilderTurn(t) }

test('calculator script hash in the CSP matches the script', () => {
  assert.equal(createHash('sha256').update(CALC_SCRIPT).digest('base64'), CALC_SCRIPT_SHA256)
  assert.equal(createHash('sha256').update(SPIN_SCRIPT).digest('base64'), SPIN_SCRIPT_SHA256)
  assert.equal(createHash('sha256').update(SOLID_SCRIPT).digest('base64'), SOLID_SCRIPT_SHA256)
})

test('a designed site validates, renders safely, and only includes the script with a calculator', () => {
  const r = parse(doc())
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  const d = (r as any).turn.document as SiteDocument
  const html = renderSite(d)
  assert.deepEqual(staticArtifactIssues(html), [])
  assert.ok(html.includes('class="ticker"') && html.includes('class="illo"') && html.includes('class="step-list"') && html.includes('data-calc'))
  // One for the calculator and one for the 3D objects, each exactly ours and there once.
  assert.equal(html.split(`<script>${CALC_SCRIPT}</script>`).length, 2)
  assert.equal(html.split(`<script>${SOLID_SCRIPT}</script>`).length, 2)
  assert.equal((html.match(/<script/g) ?? []).length, 2)
  d.page.sections = d.page.sections.filter(s => s.kind !== 'pricing')
  d.page.sections[0].link = { label: 'Say hello', targetId: 'hello' }
  assert.equal(renderSite(d).replace(`<script>${SOLID_SCRIPT}</script>`, '').includes('<script'), false)
})

test('prices must be ones the person gave; prices must look like prices', () => {
  const d = (parse(doc()) as any).turn.document
  assert.deepEqual(dataIssues(d, [], 'Sleepovers $65 a night, visits $28'), [])
  assert.ok(dataIssues(d, [], 'Sleepovers 65 dollars').some((x: string) => x.includes('$28')))
  const bad = doc(); bad.page.sections[2].items[0].price = 'cheap!'
  const t = { kind: 'create', document: bad, assumptions: [] }
  assert.equal(parseBuilderTurn(t).ok, false)
})

test('model text is escaped everywhere, including the calculator data attributes', () => {
  const d = doc()
  d.page.sections[2].items[0].title = 'Sleep "overs" & naps'
  d.highlights = ["A & B's"]
  const r = parse(d)
  const html = renderSite((r as any).turn.document)
  assert.ok(html.includes('data-name="Sleep &quot;overs&quot; &amp; naps"'))
  assert.ok(html.includes('A &amp; B&#39;s'))
  const markup = doc(); markup.highlights = ['<i>hi</i>']
  assert.equal(parse(markup).ok, false, 'markup in text is rejected before rendering')
  assert.deepEqual(staticArtifactIssues(html), [])
})

test('the static scan still catches anything outside the trusted script', () => {
  const html = renderSite((parse(doc()) as any).turn.document)
  for (const evil of ['<script>alert(1)</script>', '<img src=x>', '<a href="https://x.example">', '<div onclick="x()">', '<svg><use href="#x"/></svg>', '<style>body{background:url(x)}</style>']) {
    assert.ok(staticArtifactIssues(html.replace('</main>', `${evil}</main>`)).length > 0, evil)
  }
})

test('tidy-up: unknown art and fields are removed, pricing items without a price are left out', () => {
  const d = doc()
  d.page.sections[0].art = 'dragon'
  d.page.sections[2].items.push({ title: 'Mystery', body: 'No price here' })
  d.page.sections[1].items[0].price = '$5'
  const r = parse(d)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  const out = (r as any).turn.document
  assert.equal(out.page.sections[0].art, undefined)
  assert.equal(out.page.sections[2].items.length, 2)
  assert.equal(out.page.sections[1].items[0].price, undefined)
})

test('grammar includes the new fields; illustrations are all drawable', () => {
  const s = builderTurnSchema(false)
  assert.ok(s.includes('"highlights"') && s.includes('"eyebrow"') && s.includes('"calculator"') && s.includes('"numbered"'))
  for (const id of ILLUSTRATIONS) {
    const svg = illustrationSvg(id, 1)
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), id)
    assert.ok(!/url\(|href|<script|on[a-z]+=/i.test(svg), id)
  }
  assert.equal(guessArt('Clay Corner pottery studio'), 'vase')
  assert.equal(shortLabel('Two people, one house, and a very good sofa'), 'Two people')
})

test('every text colour pairing the CSS uses is readable (WCAG AA) in every palette', async () => {
  const { PALETTE } = await import('../../src/intelligence/site/renderer.ts')
  const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const lum = (c: number[]) => {
    const [r, g, b] = c.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
  // color-mix(in srgb, a pct%, b), as the CSS uses for softened text on the dark band (footer, closing section).
  const mix = (a: string, pct: number, b: string) => hex(a).map((v, i) => Math.round(v * pct + hex(b)[i] * (1 - pct)))
  for (const [name, p] of Object.entries(PALETTE)) {
    const pairs: Array<[string, number[], number[]]> = []
    for (const back of ['bg', 'surface', 'alt']) for (const fore of ['ink', 'muted', 'accent']) pairs.push([`${fore}/${back}`, hex(p[fore]), hex(p[back])])
    pairs.push(['accentInk/accent', hex(p.accentInk), hex(p.accent)], ['bandInk/band', hex(p.bandInk), hex(p.band)])
    pairs.push(['softened band text', mix(p.bandInk, 0.88, p.band), hex(p.band)])
    for (const [pair, a, b] of pairs) assert.ok(ratio(a, b) >= 4.5, `${name} ${pair} ${ratio(a, b).toFixed(2)}`)
  }
})
