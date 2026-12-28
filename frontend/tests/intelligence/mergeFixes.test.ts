import { runPlugin } from '../../src/intelligence/chat/plugins.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { keeping, setKeeping } from '../../src/chat/history.ts'
import { setSharing, sharing } from '../../src/chat/numbers.ts'
import { setStray, takeStray } from '../../src/chat/open.ts'
import { composePage } from '../../src/intelligence/site/blankPage.ts'
import { siteCommand } from '../../src/siteCommands.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } })

test('one account’s chat settings never change another’s', () => {
  setSharing('a', false); setKeeping('a', false)
  assert.equal(sharing('a'), false); assert.equal(keeping('a'), false)
  assert.equal(sharing('b'), true); assert.equal(keeping('b'), true)
  setSharing('b', false); setSharing('a', true)
  assert.equal(sharing('b'), false)
})

test('a failed first message waits for the same account, once', () => {
  setStray('a', 'My long question', 'Too busy')
  assert.equal(takeStray('b'), undefined)
  assert.deepEqual(takeStray('a'), { text: 'My long question', notice: 'Too busy' })
  assert.equal(takeStray('a'), undefined)
})

test('the color changes shown on the homepage work in the builder', () => {
  const { doc } = composePage({ name: 'Pear', headline: 'Fresh pears', intro: 'Picked today.', layout: 'centered', color: '', sections: Array.from({ length: 3 }, (_, i) => ({ heading: `Part ${i}`, body: 'Words.', layout: 'editorial' as const })) })
  for (const [, label] of read('src/landing/Showcase.tsx').matchAll(/\['(Make it \w+)'/g)) assert.equal(siteCommand(doc, label)?.op, 'setTheme', label)
  const pink = siteCommand(doc, 'Make it pink')
  assert.ok(pink?.op === 'setTheme' && pink.theme.palette === 'rose')
})

test('the privacy page says what the server saves', () => {
  const page = read('public/privacy.html')
  assert.match(page, /latest plan is saved in DriftAI’s database/)
  assert.match(page, /Google Calendar:<\/strong>/)
  assert.match(page, /Notion:<\/strong>/)
  assert.doesNotMatch(page, /<p>Your plans, notes/)
})

test('the homepage only glides for people who allow motion', () => {
  assert.doesNotMatch(read('src/landing/landing.css').replace(/@media\(prefers-reduced-motion:no-preference\)\{[^}]*\}\}/g, ''), /scroll-behavior:smooth/)
})

test('the deploy check looks for text the build really has', () => {
  const text = /grep -rqF '([^']+)' dist\/assets/.exec(read('../.github/workflows/deploy-drift.yml'))?.[1]
  // Checked with real builds: with Drift Intelligence off this text is gone, while /api/intelligence/ai stays.
  assert.equal(text, '/api/intelligence/capabilities')
  assert.match(read('src/intelligence/cloudProvider.ts'), new RegExp(text))
})

test('there is one branch background, and both pages use it', () => {
  for (const page of ['src/LandingPage.tsx', 'src/SignIn.tsx']) assert.match(read(page), /from '\.\/landing\/Branches'/)
  assert.doesNotMatch(read('src/Sky.tsx'), /<canvas/)
})

test('the two voice routes stay apart, and the browser and server agree on the new one', () => {
  assert.match(read('functions/api/intelligence/dictate.js'), /workersAi\/speech\.js/)
  assert.match(read('src/intelligence/workersAi.ts'), /'\/api\/intelligence\/dictate'/)
  assert.doesNotMatch(read('functions/api/intelligence/transcribe.js'), /workersAi\/speech\.js/)
})

test('switching My numbers off covers the homepage chat too', () => {
  const chat = read('src/AdvisorChat.tsx')
  assert.match(chat, /const myPlan = \(\) => sharing\(scope\) \? readPlan\(scope\) : null/)
  assert.equal(chat.match(/readPlan\(scope\)/g)?.length, 1, 'the plan is only read through the switch')
  assert.throws(() => runPlugin('my_numbers', {}, null, 'auto', 'x'))
  assert.throws(() => runPlugin('what_if', { avg_price: 5 }, null, 'asked', 'x'))
})

test('the homepage rests while a visitor reads another page', () => {
  assert.match(read('src/PublicTour.tsx'), /<LandingPage [^\n]*active=\{!reading&&!desk\}/)
})
