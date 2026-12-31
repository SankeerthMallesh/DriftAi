/** The look every Drift site gets, whichever AI wrote it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSite, SPIN_SCRIPT, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { contrast, flavors, resolvePalette, STYLES } from '../../src/intelligence/site/theme.ts'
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
  for (const old of ['class="kicker"', 'border-top:5px', '.card:hover', 'text-transform:uppercase']) assert.ok(!html.includes(old), old)
  // Scrolling may move or grow something that is already there. It never decides whether it can be seen.
  const tied = html.match(/@supports\(animation-timeline:view\(\)\)\{@media\(prefers-reduced-motion:no-preference\)\{.*?\}\}\}\}/)?.[0] ?? assert.fail('scroll styles')
  assert.doesNotMatch(tied, /opacity|visibility|clip-path|display/)
  assert.ok(!html.replace(tied, '').includes('animation-timeline'))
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
  // The headline leads, its sentence comes next and the button last; pictures only fade.
  assert.match(html, /\.hero h1\{animation:title 1s[^}]*\}/)
  assert.match(html, /\.hero-copy>\.lead\{[^}]*animation:rise [^}]* \.2s both\}\.hero-copy>\.actions\{[^}]* \.3s both\}/)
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
  assert.ok(new TextEncoder().encode(renderSite(d)).length < 96_000, 'page stays light')
  d.name = 'Wiśniewska'
  assert.ok(!renderSite(d).includes('"Drift Heading"'), 'no headings that mix two fonts')
  d.name = 'Spoke'
  d.theme.display = 'serif'
  assert.ok(!renderSite(d).includes('"Drift Heading"'))
})

/** A cafe with three things for sale. */
const cafe = () => {
  const d = bikeDoc()
  d.purpose = d.name = d.page.description = TRADE.shelf
  d.theme = { palette: 'paper', display: 'sans', density: 'airy', corners: 'soft' }
  const items = ['Rye loaf', 'Flat white', 'Lemon cake'].map((title, n) => ({ title, body: 'Made here.', price: `$${n + 4}` }))
  d.page.sections = [d.page.sections[0], { id: 'sold', kind: 'services', layout: 'cards', heading: 'What we make', items }, ...d.page.sections.slice(1).filter(s => s.kind !== 'services' && s.kind !== 'pricing')]
  return d
}

test('the opening picture turns into each thing for sale, and says everything without the script', () => {
  const html = renderSite(cafe())
  assert.deepEqual(staticArtifactIssues(html), [])
  assert.equal(html.split(SPIN_SCRIPT).length, 2)
  assert.equal((html.match(/class="pick"/g) ?? []).length, 3)
  assert.equal((html.match(/class="pick" aria-pressed="true"/g) ?? []).length, 1)
  assert.equal((html.match(/class="illo f\d on"/g) ?? []).length, 1)
  for (const said of ['Rye loaf', 'Flat white', 'Lemon cake', '$4', '$5', '$6']) assert.ok(html.includes(said), said)
  assert.ok(!/setInterval|autoplay/.test(html), 'it only moves when asked')
  assert.ok(staticArtifactIssues(html.replace(SPIN_SCRIPT, () => SPIN_SCRIPT + ' ')).includes('script tag'), 'a changed script is refused')
  assert.ok(staticArtifactIssues(html.replace('</body>', () => `<script>${SPIN_SCRIPT}</script></body>`)).includes('script tag'), 'and so is a second copy')
})

test('every colour the panel turns to is different, and readable', () => {
  for (const palette of PALETTES) for (const accent of ACCENTS) {
    const t = { palette, display: 'sans', density: 'airy', corners: 'soft', ...(accent ? { accent } : {}) } as const
    const p = resolvePalette(t), all = [p.field, ...flavors(t)]
    assert.equal(all.length, 4)
    assert.equal(new Set(all).size, 4, `${palette} ${accent ?? ''} ${all}`)
    for (const f of all) assert.ok(contrast(p.ink, f) >= 4.5, `${palette} ${accent ?? ''} ${f}`)
  }
})

test('the page has a title and preview, buttons on one line, and hanging quotes', () => {
  const d = cafe()
  const hero = d.page.sections[0]
  hero.heading = '“Best bread I ever had”'
  hero.link = { targetId: 'sold', label: 'See the bread' }
  const html = renderSite(d)
  assert.match(html, /<meta property="og:title" content="[^"]+">/)
  assert.match(html, /<meta property="og:description" content="[^"]+">/)
  assert.match(html, /<meta name="theme-color" content="#[0-9a-f]{6}">/)
  assert.match(html, /<h1 [^>]*class="hang"/)
  assert.ok(html.includes('.btn:not(.long),.textlink{white-space:nowrap}'))
})
