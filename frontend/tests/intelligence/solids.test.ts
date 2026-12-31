/** The real objects on sites: every drawing has one, each is well formed, and the script is what the source builds. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { ILLUSTRATIONS } from '../../src/intelligence/site/illustrations.ts'
import { SCENES, sceneModel, solidModel } from '../../src/intelligence/site/solids.ts'
import { SOLID_SCRIPT, SOLID_SOURCE_SHA256 } from '../../src/intelligence/site/solidScript.ts'
import { SPIN_SCRIPT, renderSite, staticArtifactIssues } from '../../src/intelligence/site/renderer.ts'
import { bikeDoc } from './helpers.ts'

const models = [...ILLUSTRATIONS.map(id => [id, solidModel(id)]), ...(Object.keys(SCENES) as (keyof typeof SCENES)[]).map(id => [id, sceneModel(id)])]

test('every drawing has an object, written only in the engine’s own four shapes', () => {
  for (const [id, text] of models) {
    const parts = text.split('|')
    assert.ok(parts.length > 1, `${id} has parts to come apart`)
    assert.doesNotMatch(text, /["<>&]|NaN|undefined/, id)
    for (const part of parts) {
      const [, kind, head, , tail = ''] = part.match(/^([bltp])[1-5] ([-\d. e]+)(:(.*))?$/) ?? assert.fail(`${id}: ${part}`)
      const n = head.trim().split(/ +/).map(Number)
      assert.ok(n.every(Number.isFinite), `${id}: ${part}`)
      const sizes = { b: [7, 10], l: [3, 6], t: [2, 5], p: [3, 6] }[kind as 'b']
      assert.ok(sizes.includes(n.length), `${id}: ${part}`)
      if (kind === 'b') assert.ok(n.slice(3, 7).every(x => x > 0), `${id}: ${part}`)
      if (kind === 'l') { const p = tail.split(' ').map(Number); assert.ok(p.length >= 4 && p.length % 2 === 0 && p.every((x, i) => Number.isFinite(x) && (i % 2 || x >= 0)), `${id}: ${part}`) }
      if (kind === 't' || kind === 'p') assert.match(tail, /^M[-\d.a-zA-Z ,]+$/, id)
      if (kind === 'p') assert.match(tail, /[zZ]$/, id)
    }
  }
})

test('the script is built from the source beside it, and only draws', () => {
  assert.equal(createHash('sha256').update(['core', 'film', 'engine'].map(x => readFileSync(new URL(`../../solids/${x}.js`, import.meta.url), 'utf8')).join('')).digest('base64'), SOLID_SOURCE_SHA256, 'run: npm run build:solids')
  assert.doesNotMatch(SOLID_SCRIPT, /<\/script|fetch\(|XMLHttp|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|cookie|eval\(|new Function|innerHTML|import\(|https?:(?!\/\/www\.w3\.org\/2000\/svg)|postMessage|location/)
  assert.ok(SOLID_SCRIPT.length < 24_000)
})

test('a page takes the 3D script exactly once, before the one that swaps products, and nothing altered', () => {
  const html = renderSite(bikeDoc()), own = `<script>${SOLID_SCRIPT}</script>`
  assert.equal(html.split(own).length, 2)
  assert.deepEqual(staticArtifactIssues(html), [])
  if (html.includes(SPIN_SCRIPT)) assert.ok(html.indexOf(own) < html.indexOf(SPIN_SCRIPT))
  assert.ok(staticArtifactIssues(html.replace(SOLID_SCRIPT, () => SOLID_SCRIPT + ' ')).includes('script tag'))
  assert.ok(staticArtifactIssues(html.replace('</body>', () => own + '</body>')).includes('script tag'))
  // The flat drawing stays in the page for browsers that can't show the object.
  assert.match(html, /<svg data-m="[^"]+" class="illo[^>]*>.*?<path/s)
})

test('the film shows only what the page sells, says nothing new, and stays hidden unless it plays', () => {
  const d = bikeDoc()
  d.page.sections[1].items = [{ title: 'Tune-up', body: 'Full check.', price: '$65' }, { title: 'Puncture fix', body: 'Patch or tube.', price: '$12' }, { title: 'Wheel truing', body: 'Straight wheels.' }]
  const html = renderSite(d)
  const film = html.match(/<section class="film" aria-hidden="true">.*?<\/section>/)?.[0] ?? assert.fail('no film')
  const rest = html.replace(film, '')
  const said = [...film.matchAll(/<p class="film-cap"[^>]*>(.*?)<\/p>/g)].flatMap(m => m[1].replace('</small>', '').split('<small>'))
  assert.ok(said.length >= 3)
  for (const line of said) assert.ok(rest.includes(line), line)
  assert.doesNotMatch(film, /<(?:a|button)\b|href|tabindex/)
  assert.match(html, /\.film\{display:none\}/)
  assert.ok(html.indexOf(film) > html.indexOf('class="sec hero'))
  assert.deepEqual(staticArtifactIssues(html), [])
  // One thing for sale is not a tour, and the owner's own photos come first: no film.
  assert.ok(!renderSite(bikeDoc()).includes('class="film"'))
  assert.ok(!renderSite(d, new Map([['hero', 'data:image/webp;base64,AAAA']])).includes('class="film"'))
})
