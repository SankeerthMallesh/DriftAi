/** The look every Drift site gets, whichever AI wrote it. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSite, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { contrast, resolvePalette, STYLES } from '../../src/intelligence/site/theme.ts'
import { DENSITIES, CORNERS, PALETTES } from '../../src/intelligence/site/document.ts'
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
