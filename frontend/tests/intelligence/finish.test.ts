/** The 3D finish shared by customer sites and the example sites. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameWidth } from '../../src/intelligence/site/finish.ts'
import { HEADING_FONT_CSS, SERIF_FONT_CSS } from '../../src/intelligence/site/headingFont.ts'
import { guessArt } from '../../src/intelligence/site/illustrations.ts'
import { renderSite, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { bikeDoc } from './helpers.ts'

const named = (name: string, display: 'sans' | 'serif' = 'sans') => {
  const d = bikeDoc()
  d.name = name
  d.theme = { palette: 'ink', display, density: 'airy', corners: 'soft' }
  return renderSite(d)
}

test('the business name closes the page once, hidden from screen readers, and is left out when it cannot fit', () => {
  const html = named('Spoke & Chain')
  assert.equal((html.match(/class="foot-word"/g) ?? []).length, 1)
  assert.match(html, /<p class="foot-word"[^>]*aria-hidden="true"/)
  for (const name of ['Wiśniewska-Kowalczyk Montgomery Bookkeeping', '山田ベーカリー']) assert.ok(!named(name).includes('class="foot-word"'), name)
  assert.equal(nameWidth('x'.repeat(80), 'sans'), 0)
  assert.ok(nameWidth('Mmmm', 'sans') > nameWidth('illi', 'sans'))
})

test('a serif site carries its own serif, and only our two fonts pass the safety check', () => {
  const html = named('Juniper Loaf', 'serif')
  assert.ok(html.includes(SERIF_FONT_CSS) && !html.includes(HEADING_FONT_CSS))
  assert.deepEqual(staticArtifactIssues(html), [])
  assert.notDeepEqual(staticArtifactIssues(html.replace('base64,', 'base64,AAAA')), [])
})

test('a drawing is picked from whole words, never from a piece of another word', () => {
  for (const text of ['Current offers', 'Market stall', 'Careful packing', 'Starting out', 'Sunday opening', 'Education']) assert.equal(guessArt(text), null, text)
  assert.deepEqual(['Cats and dogs', 'Holiday rental', 'Home care', 'Piano lessons', 'Hair cuts'].map(guessArt), ['dog', 'house', 'house', 'piano', 'scissors'])
})
