/** The look every Drift site gets, whichever AI wrote it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSite, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { contrast, resolvePalette, STYLES } from '../../src/intelligence/site/theme.ts'
import { DENSITIES, CORNERS, PALETTES } from '../../src/intelligence/site/document.ts'
import { COMPOSITIONS, compositionFor } from '../../src/intelligence/site/composition.ts'
import { bikeDoc } from './helpers.ts'

const ACCENTS = [undefined, '#ffcc00', '#00e5ff', '#101010', '#ffffff', '#ff0055', '#3a7d2c']

test('text stays readable on the big colour areas, in every palette and with any colour picked', () => {
  for (const palette of PALETTES) for (const accent of ACCENTS) {
    const p = resolvePalette({ palette, display: 'sans', density: 'airy', corners: 'soft', ...(accent ? { accent } : {}) })
    const at = `${palette} ${accent ?? ''}`
    assert.ok(contrast(p.ink, p.field) >= 4.5, `ink on field: ${at}`)
    assert.ok(contrast(p.bandInk, p.band) >= 4.5, `footer: ${at}`)
    assert.ok(contrast(p.fillInk, p.fill) >= 4.5, `button: ${at}`)
  }
})

test('no filler decoration: numbered sections, accent bars, lifted cards or content that waits for a scroll', () => {
  const html = renderSite(bikeDoc())
  for (const old of ['class="kicker"', 'border-top:5px', '.card:hover', 'animation-timeline', 'text-transform:uppercase']) assert.ok(!html.includes(old), old)
})

test('buttons answer a press, and movement is off for people who ask for less', () => {
  const html = renderSite(bikeDoc())
  assert.match(html, /\.btn:active\{transform:scale\(\.97\)\}/)
  assert.match(html, /prefers-reduced-motion:reduce\)\{[^@]*\.btn:active\{transform:none\}/)
  assert.match(html, /\(hover:hover\) and \(pointer:fine\)\{\.btn:hover/)
})

test('every style draws a safe page', () => {
  for (const style of STYLES) for (const palette of PALETTES) for (const density of DENSITIES) for (const corners of CORNERS) {
    const d = bikeDoc()
    d.theme = { palette, display: 'sans', density, corners, style }
    assert.deepEqual(staticArtifactIssues(renderSite(d)), [])
  }
})

// Figma's website kit (github.com/figma/sds) keeps every size on one short ladder. Ours does too.
const TYPE = new Set([0.875, 1, 1.25, 1.5, 2, 2.5, 3, 4, 4.5, 6])
const SPACE = new Set([0, 1, 2, 2.5, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 160])
test('type and spacing stay on the ladder in every style', () => {
  for (const style of [undefined, ...STYLES]) for (const density of DENSITIES) {
    const d = bikeDoc()
    d.theme = { palette: 'ink', display: 'sans', density, corners: 'soft', ...(style ? { style } : {}) }
    const css = renderSite(d).match(/<style>([\s\S]*?)<\/style>/)![1]
    for (const [, size] of css.matchAll(/(?:font-size:|font:\d+ )(clamp\([^)]*\)|[\d.]+(?:rem|px))/g)) {
      assert.ok(!size.includes('px'), `${size} would ignore the reader's text size`)
      for (const [, n] of size.matchAll(/([\d.]+)rem/g)) assert.ok(TYPE.has(Number(n)), `${style}: type ${size}`)
    }
    for (const [, value] of css.matchAll(/[;{\s](?:padding|margin|gap)(?:-(?:top|right|bottom|left))?:([^;}]*)/g))
      for (const [, n] of value.matchAll(/(?<![\w.])-?([\d.]+)px/g)) assert.ok(SPACE.has(Number(n)), `${style}: space ${value}`)
  }
})

test('one price option stands out only when the owner labelled exactly one of three or more', () => {
  const plans = (tags: Array<string | undefined>) => {
    const d = bikeDoc()
    const at = d.page.sections.findIndex(s => s.kind === 'services' || s.kind === 'pricing')
    d.page.sections[at] = { id: d.page.sections[at].id, kind: 'pricing', layout: 'cards', heading: 'Plans', items: tags.map((tag, n) => ({ title: `Plan ${n + 1}`, body: 'What you get.', price: `$${n + 1}0`, ...(tag ? { tag } : {}) })) }
    return (renderSite(d).match(/<li class="card[^"]* is-pick"/g) ?? []).length
  }
  assert.deepEqual([plans([undefined, 'Our pick', undefined]), plans([undefined, undefined, undefined]), plans(['A', 'B', undefined]), plans(['Our pick', undefined]), plans(['$5 off', undefined, undefined])], [1, 0, 0, 0, 0])
  for (const palette of PALETTES) { const p = resolvePalette({ palette, display: 'sans', density: 'airy', corners: 'soft' }); assert.ok(contrast(p.bandInk, p.band) >= 4.5, palette) }
})

test('long names wrap, and motion follows the order that matters', () => {
  const d = bikeDoc()
  d.page.sections[0].heading = 'Bookkeeping for restaurants, food trucks and catering businesses'
  const html = renderSite(d)
  assert.match(html, /overflow-wrap:anywhere/)
  assert.match(html, /<h1 [^>]*class="long"/)
  // The headline and its sentence arrive together; the button follows; pictures only fade.
  assert.match(html, /\.hero-copy>:is\(h1,\.lead\)\{animation:rise/)
  assert.match(html, /prefers-reduced-transparency:reduce/)
  for (const pressed of ['.calc-opt:active', '.stepper button:active']) assert.ok(html.includes(pressed), pressed)
})

const HEROES = ['split', 'centered', 'editorial', 'image-led'] as const
const TRADE = { shelf: 'Neighbourhood cafe', board: 'Bicycle repair', window: 'Yoga studio', ledger: 'Bookkeeping for restaurants', wall: 'Portrait photographer', poster: 'Dog walking' } as const

test('each kind of business gets its own first screen, and a style the person names wins over it', () => {
  for (const kind of COMPOSITIONS) for (const layout of HEROES) for (const palette of PALETTES) {
    const d = bikeDoc()
    d.purpose = d.name = d.page.description = TRADE[kind]
    d.theme = { palette, display: 'sans', density: 'airy', corners: 'soft' }
    d.page.sections[0].layout = layout
    assert.equal(compositionFor(d), kind)
    const html = renderSite(d)
    assert.deepEqual(staticArtifactIssues(html), [])
    assert.ok(html.includes(`look-${kind}`))
  }
  const named = bikeDoc()
  named.theme = { ...named.theme, style: 'bold' }
  assert.equal(compositionFor(named), null)
  assert.ok(!renderSite(named).includes('class="look'))
})

test('the page is nearly white or nearly black, and grey text reads on its quiet tiles', () => {
  const mix = (a: string, part: number, b: string) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * part + parseInt(b.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('')
  for (const palette of PALETTES) {
    const p = resolvePalette({ palette, display: 'sans', density: 'airy', corners: 'soft' })
    assert.ok(Math.max(contrast(p.bg, '#000000'), contrast(p.bg, '#ffffff')) > 18.5, `${palette} page ${p.bg}`)
    const quiet = mix(p.ink, 0.04, p.bg)
    for (const [name, c] of [['muted', p.muted], ['accent', p.accent], ['ink', p.ink]]) assert.ok(contrast(c, quiet) >= 4.5, `${palette} ${name}`)
  }
})

test('the heading font travels inside the page, only where it has every letter', () => {
  const d = bikeDoc()
  d.theme = { palette: 'ink', display: 'sans', density: 'airy', corners: 'soft' }
  assert.ok(renderSite(d).includes('"Drift Heading"'))
  assert.ok(new TextEncoder().encode(renderSite(d)).length < 80_000, 'page stays light')
  d.name = 'Wiśniewska'
  assert.ok(!renderSite(d).includes('"Drift Heading"'), 'no headings that mix two fonts')
  d.name = 'Spoke'
  d.theme.display = 'serif'
  assert.ok(!renderSite(d).includes('"Drift Heading"'))
})
