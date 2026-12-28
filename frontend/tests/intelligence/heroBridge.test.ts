/** The real hero bridge, builder, document checks, renderer and in-memory revision store.
 * Only the browser's provider registry is replaced. No model, download or server is used. */
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { bikeDoc, create, FixtureProvider } from './helpers.ts'
import { composePage } from '../../src/intelligence/site/blankPage.ts'
import { renderSite } from '../../src/intelligence/site/renderer.ts'
import type { SiteDocument } from '../../src/intelligence/site/document.ts'
import type { AiTurn, HeroPalette } from '../../src/intelligence/localSiteBridge.ts'

const registry = 'data:text/javascript,' + encodeURIComponent(`
  export const state = { local: null, alias: null, pictures: false, cloudCalls: 0, listeners: new Set() }
  export const localProvider = () => state.local
  export const cloudAliasOn = () => state.alias
  export const picturesOn = () => state.pictures
  export const cloudTurnProvider = () => { state.cloudCalls++; throw Error('Unexpected cloud request') }
  export function onCloudChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn) }
  export const setPicturesOn = on => { state.pictures = on; for (const fn of state.listeners) fn() }
  export const cloudsOff = () => { state.alias = null; for (const fn of state.listeners) fn() }
`)
const { state } = await import(registry)
const bridgeURL = new URL('../../src/intelligence/localSiteBridge.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === bridgeURL && specifier === './shared.ts') return { url: registry, shortCircuit: true }
    return next(specifier, context)
  },
})
const { aiEngine, aiTurn, aiDesign, aiPictures, turnOffPickedModel } = await import('../../src/intelligence/localSiteBridge.ts').finally(() => hooks.deregister())

function fixture(...outputs: ConstructorParameters<typeof FixtureProvider>[0]) {
  const provider = Object.assign(new FixtureProvider(outputs), { readyModelId: 'qwen25-1_5b-f16' as string | null })
  state.local = provider
  return provider
}
const signal = () => new AbortController().signal
const start = (text: string, palette: HeroPalette = '') => aiTurn(text, signal(), true, null, palette)
const edit = (heading: string, targetId = 'intro') => JSON.stringify({
  kind: 'edit', operations: [{ op: 'replaceText', field: 'heading', targetId, value: heading }], assumptions: [],
})
const clarify = JSON.stringify({ kind: 'clarify', question: 'Tell me more.', questions: [
  { ask: 'Which services?', options: ['Repairs', 'Sales'] }, { ask: 'Which area?', options: [] },
] })
function site(turn: AiTurn): SiteDocument {
  assert.equal(turn.kind, 'site', turn.reply)
  assert.equal(turn.engine, 'Test fixture')
  assert.equal(turn.html, renderSite(turn.doc))
  return turn.doc
}

test('hero colors override only the initial palette, default keeps the model theme', async () => {
  const original = bikeDoc()
  original.theme = { palette: 'rose', accent: '#91368b', corners: 'square', density: 'compact', display: 'serif', style: 'bold' }
  const choices = [['violet', 'midnight', '#bd9aff'], ['blue', 'ocean', '#3368bd'], ['light', 'ink', undefined], ['', 'rose', '#91368b']] as const
  const provider = fixture(...choices.map(() => create(original)))
  for (const [choice, palette, accent] of choices) {
    const doc = site(await start('A website for a mobile bike shop', choice))
    assert.deepEqual(doc.theme, { palette, ...(accent ? { accent } : {}), corners: 'square', density: 'compact', display: 'serif', style: 'bold' })
  }
  assert.equal(provider.calls.length, choices.length)
  assert.equal(state.cloudCalls, 0)
})

test('fresh always resets questions, constraints and visible draft, while answers retain the new palette', async () => {
  const provider = fixture(clarify, clarify, create(bikeDoc()), edit('Bikes at your door'))
  assert.equal((await start('An orchard called Old Pear, no prices', 'violet')).kind, 'questions')
  const old = bikeDoc()
  old.name = 'Prior draft'
  assert.equal((await aiTurn('Build a site for Hilly Bikes', signal(), true, old, 'blue')).kind, 'questions')
  const prompt = provider.calls[1].messages[1].content
  assert.doesNotMatch(prompt, /Old Pear|No prices on the site|Prior draft/)
  assert.match(prompt, /Current site JSON \(data\):\nnone yet/)
  const draft = site(await aiTurn('Repairs downtown', signal(), false, null, 'light'))
  assert.match(provider.calls[2].messages[1].content, /Hilly Bikes/)
  assert.equal(draft.theme.palette, 'ocean')
  const next = site(await aiTurn('Change the heading', signal(), false, draft, 'violet'))
  assert.equal(next.theme.palette, 'ocean')
  assert.equal(next.page.sections[0].heading, 'Bikes at your door')
  assert.notEqual(draft.page.sections[0].heading, next.page.sections[0].heading)
})

test('a failed fresh request leaves no preceding draft or clarification to edit unseen', async () => {
  const provider = fixture(clarify, create(bikeDoc()))
  await start('Orchard called Old Pear, no prices', 'violet')
  provider.readyModelId = null
  assert.equal((await start('Different site', 'light')).kind, 'failed')
  provider.readyModelId = 'qwen25-1_5b-f16'
  const draft = site(await aiTurn('Build a bicycle repair page', signal(), false, null))
  assert.equal(draft.theme.palette, 'ink')
  assert.doesNotMatch(provider.calls[1].messages[1].content, /Old Pear|No prices on the site/)
  const bad = fixture('invalid', 'invalid', create(bikeDoc()))
  assert.equal((await start('Failed project, no phone numbers')).kind, 'failed')
  site(await start('Another bike shop'))
  assert.doesNotMatch(bad.calls[2].messages[1].content, /Failed project|No phone numbers/)
})

test('manual pages support design changes without inference and are authoritative AI edit baselines', async () => {
  const manual = composePage({
    name: 'Tray Workshop', headline: 'Pottery classes', intro: 'A class costs $25.', layout: 'split', color: 'blue',
    sections: [{ heading: 'Materials', body: 'Clay and slip', layout: 'editorial' }, { heading: 'Studio', body: 'Bring a towel.', layout: 'centered' }],
  }).doc
  const provider = fixture(edit('Plates and cups', 'hero'))
  const designed = await aiDesign([{ op: 'setTheme', theme: { ...manual.theme, display: 'serif' } }], manual)
  assert.ok(designed)
  assert.equal(designed.doc.theme.display, 'serif')
  assert.equal(provider.calls.length, 0)
  const edited = site(await aiTurn('Only change the headline', signal(), false, designed.doc))
  assert.equal(edited.name, manual.name)
  assert.equal(edited.page.sections[0].heading, 'Plates and cups')
  assert.equal(edited.page.sections[0].body, manual.page.sections[0].body)
  assert.equal(edited.theme.display, 'serif')
  assert.deepEqual(edited.page.sections.slice(1), manual.page.sections.slice(1))
  const invalid = structuredClone(manual)
  invalid.page.sections[0].heading = '<script>bad()</script>'
  assert.equal((await aiTurn('Edit this page', signal(), false, invalid)).kind, 'failed')
  assert.equal(provider.calls.length, 1)
})

test('explicit undo restores the selected revision and its rules across fresh sites', async () => {
  const p = fixture(create(bikeDoc()), edit('Newer heading'), create(bikeDoc()), edit('A different title'))
  const first = site(await start('First bike shop, no prices', 'light'))
  site(await aiTurn('Change the headline', signal(), false, first))
  site(await start('Second shop, no phone numbers', 'blue'))
  const conflict = await aiTurn('Add prices to the page', signal(), false, first)
  assert.equal(conflict.kind, 'message')
  assert.match(conflict.reply, /No prices on the site/)
  const result = site(await aiTurn('Change the headline', signal(), false, first))
  const prompt = p.calls[3].messages[1].content
  assert.match(prompt, /First bike shop/)
  assert.doesNotMatch(prompt, /Second shop|Newer heading|No phone numbers/)
  assert.equal(result.theme.palette, 'ink')
})

test('later edits preserve owner-supplied prices and still reject invented amounts', async () => {
  const own = bikeDoc()
  own.page.sections[0].body = 'A home visit costs $25.'
  const invented = edit('New price $90')
  // Distinct headlines without a number: a figure the owner never gave is now cut from the page.
  const headlines = ['Repairs at your door', 'Bike repairs at home', 'Your bike, repaired at home', 'Bicycle repairs at your door', 'Home bike repairs']
  const edits = headlines.map(h => edit(h))
  const provider = fixture(...edits, invented, invented)
  let doc = own
  for (let i = 0; i < edits.length; i++) {
    doc = site(await aiTurn('Update the title', signal(), false, doc))
    assert.equal(doc.page.sections[0].heading, headlines[i])
    assert.equal(doc.page.sections[0].body, own.page.sections[0].body)
  }
  const rejected = await aiTurn('Include the price', signal(), false, doc)
  assert.equal(rejected.kind, 'failed')
  assert.match(rejected.reply, /only use details you have given me, so nothing was changed/)
  assert.equal(provider.calls.length, 7)
})

test('pre-aborted and superseded requests never replace the active site or its context', async () => {
  const p = fixture(create(bikeDoc()))
  assert.equal((await aiTurn('Canceled', AbortSignal.abort(), true, null)).kind, 'failed')
  assert.equal(p.calls.length, 0)
  const slow = start('Quiet orchard, no phone numbers', 'blue')
  const current = start('Another shop', 'light')
  const stopped = await slow
  assert.equal(stopped.kind, 'failed')
  assert.match(stopped.reply, /Stopped/)
  assert.equal(site(await current).theme.palette, 'ink')
  assert.equal(p.calls.length, 1)
  assert.doesNotMatch(p.calls[0].messages[1].content, /Quiet orchard/)
})

test('withdrawing consent before generation prevents cloud work, pictures off makes no request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request') })
  const doc = bikeDoc()
  doc.page.sections[0].photo = 'A bicycle'
  const p = fixture(create(doc))
  state.alias = 'test-only'
  const job = start('A website')
  state.alias = null
  for (const listener of state.listeners) listener()
  assert.equal((await job).kind, 'failed')
  assert.equal(state.cloudCalls, 0)
  assert.equal(state.listeners.size, 0)
  assert.equal(p.calls.length, 0)
  site(await start('A bicycle repair shop'))
  assert.equal(await aiPictures(signal()), null)
  assert.equal(fetch.mock.calls.length, 0)
})

test('turning cloud AI off also stops Drift Cloud AI and pictures, and keeps the on-device model', () => {
  const provider = fixture('')
  state.alias = 'fixture-cloud'
  state.pictures = true
  assert.equal(aiEngine(), 'cloud')
  turnOffPickedModel()
  assert.equal(state.alias, null)
  assert.equal(state.pictures, false)
  assert.equal(aiEngine(), 'local')
  assert.equal(provider.readyModelId, 'qwen25-1_5b-f16')
  assert.equal(state.cloudCalls, 0)
})
