/** Saved chats: the rules. The database itself is checked in a real browser. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { earlier, MAX_DEEP_MESSAGE, pick, recentLines, withFile, withProject } from '../../src/chat/attach.ts'
import { changesIn, numbersText, smallTalk } from '../../src/chat/numbers.ts'
import { blocks, MARK } from '../../src/chat/markdown.ts'
import { forVoice } from '../../src/chat/speaker.ts'
import { simulate, TEMPLATES } from '../../src/fallbackEngine.ts'
import { matches, merge, titleOf, when, type Item } from '../../src/chat/history.ts'

const you = (id: string, text: string, more = {}): Item => ({ id, from: 'you', text, ...more })
const next = (items: Item[], scope = 'a') => ({ id: 'c', scope, target: 'auto' as const, items, at: 5 })

test('a chat is named after the first thing the person said', () => {
  assert.equal(titleOf([{ id: '0', from: 'drift', text: 'Hi' }, you('1', ' How do\n I  grow? ')]), 'How do I grow?')
  assert.equal(titleOf([you('1', 'x'.repeat(200))]).length, 60)
  assert.equal(titleOf([you('1', '', { file: 'plan.docx' })]), 'plan.docx')
})
test('saving again adds only what is new, and keeps a chosen name and another tab’s messages', () => {
  const first = { ...merge(undefined, next([you('1', 'one')])), title: 'My name' }
  const other = merge(first, next([you('1', 'one'), you('2', 'two')]))
  const both = merge(other, next([you('1', 'one'), you('3', 'three')]))
  assert.deepEqual(both.items.map(i => i.id), ['1', '2', '3'])
  assert.equal(both.title, 'My name')
})
test('one account can’t add to another’s chat', () => {
  assert.deepEqual(merge(merge(undefined, next([you('1', 'secret')], 'b')), next([you('2', 'mine')])).items.map(i => i.id), ['2'])
})
test('search looks for every word, in any order, in names and messages', () => {
  const c = { id: 'c', target: 'auto' as const, title: 'Cake prices', at: 0, words: 'What should a wedding cake cost?' }
  assert.ok(matches(c, 'WEDDING prices'))
  assert.ok(!matches(c, 'wedding bread'))
})
test('dates read the way people say them', () => {
  const now = new Date(2026, 2, 10, 0, 30).getTime(), at = (d: number, m = 2, y = 2026) => new Date(y, m, d, 23, 50).getTime()
  assert.deepEqual([now, at(9), at(4), at(1), at(1, 0), at(5, 10, 2025)].map(x => when(x, now)), ['Today', 'Yesterday', 'Last 7 days', 'March', 'January', 'November 2025'])
})
test('a project adds its background once, and the question stays last', () => {
  const p = { name: 'Shop', about: 'Budget is $20,000.' }
  assert.equal(withProject('Hi', false, null).content, 'Hi')
  assert.equal(withProject('Hi', false, { name: 'Shop', about: ' ' }).content, 'Hi')
  assert.equal(withProject('What first?', false, p).content.split('\nQuestion:\n').pop(), 'What first?')
  const both = withProject(withFile('How much?', { name: 'a.txt', text: 'x', cut: false }), true, p).content
  assert.match(both, /Budget is \$20,000[^]*Attached file “a\.txt”/)
  assert.equal(both.split('\nQuestion:\n').length, 2)
})
test('the advisor can change, and a chat stays in its project', () => {
  const old = { ...merge(undefined, next([you('1', 'one')])), project: 'p' }
  const now = merge(old, { ...next([you('2', 'two')]), target: 'cfo_bot' })
  assert.deepEqual([now.target, now.project], ['cfo_bot', 'p'])
})
const long = (w: string, n = 400) => Array.from({ length: n }, (_, i) => `${w} line ${i} with some ordinary words in it`).join('\n')
const bytes = (s: string) => new TextEncoder().encode(s).length
test('a project sends the matching part of its files, and says which files', () => {
  const p = { name: 'Shop', about: '' }
  const files = [
    { name: 'prices.csv', text: `${long('bread')}\nRainbow gateau,$84\n${long('tart')}`, cut: false },
    { name: 'lease.pdf', text: long('landlord'), cut: false },
  ]
  const got = withProject('How much is the rainbow gateau?', false, p, files)
  assert.match(got.content, /Rainbow gateau,\$84/)
  assert.match(got.content, /“prices\.csv”, “lease\.pdf”[^]*Only the parts that fit/)
  assert.ok(got.used.includes('prices.csv'))
  assert.ok(got.content.endsWith('\nQuestion:\nHow much is the rainbow gateau?'))
  assert.ok(bytes(got.content) < 7500)
  assert.match(withProject('And for two?', false, p, files, 'And for two?\nHow much is the rainbow gateau?').content, /Rainbow gateau,\$84/)
})
test('short project files go whole, and a full message leaves them out but still names them', () => {
  const p = { name: 'Shop', about: 'x'.repeat(1500) }, files = [{ name: 'a.txt', text: 'Open 9 to 5', cut: false }]
  assert.match(withProject('Hours?', false, p, files).content, /Here they are[^]*Open 9 to 5/)
  const full = withProject(withFile('Compare', { name: 'big.txt', text: long('big', 2000), cut: false }) + 'é'.repeat(2500), true, p, files)
  assert.deepEqual(full.used, [])
  assert.match(full.content, /“a\.txt”/)
})
test('twenty large files with accents stay inside the server’s limit', () => {
  const files = Array.from({ length: 20 }, (_, i) => ({ name: `${'é'.repeat(76)}${i}.md`, text: long('café crème', 900), cut: true }))
  const got = withProject(withFile('Quel café ?', { name: 'big.txt', text: long('café', 2000), cut: false }), true, { name: 'é'.repeat(60), about: 'é'.repeat(1500) }, files)
  assert.ok(bytes(got.content) <= 15_500, String(bytes(got.content)))
  assert.ok(pick(files.map(f => f.text), 'crème', 6000).reduce((n, x) => n + bytes(x?.text ?? ''), 0) <= 6000)
})
test('trying again or editing takes the old pair out of the saved chat, in every tab', () => {
  const old = merge(undefined, next([you('1', 'one'), you('2', 'two'), { id: '3', from: 'drift', text: 'old' }]))
  const now = merge(old, next([you('1', 'one'), you('4', 'two!', { replaces: ['2', '3'] }), { id: '5', from: 'drift', text: 'new' }]))
  assert.deepEqual(now.items.map(i => i.id), ['1', '4', '5'])
  assert.deepEqual(merge(now, next([you('2', 'two'), { id: '3', from: 'drift', text: 'old' }, you('6', 'x')])).items.map(i => i.id), ['1', '4', '5', '6'])
})
const shop = { ...TEMPLATES[0].inputs, avg_price: 10, baseline_price: 10, unit_cost: 4, baseline_daily_demand: 100 }
test('changes in a question are worked out by the calculator, for the right number', () => {
  const c = (q: string) => changesIn(q, shop).map(x => [x.key, x.to])
  assert.deepEqual(c('What if I raise prices 10%?'), [['avg_price', 11]])
  assert.deepEqual(c('should we do 20% off?'), [['avg_price', 8]])
  assert.deepEqual(c('What happens if sales drop 20%?'), [['baseline_daily_demand', 80]])
  assert.deepEqual(c('my rent goes up 5% and I cut prices by 5%'), [['monthly_rent', 3780], ['avg_price', 9.5]])
  assert.deepEqual(c('What happens if my costs go up 10%?'), [['unit_cost', 4.4]])
  assert.deepEqual(c('Could I charge $12?'), [['avg_price', 12]])
  assert.deepEqual(c('rent is going to $4,000'), [['monthly_rent', 4000]])
  assert.deepEqual(c('I have 10% battery'), [])
  assert.deepEqual(c('How do I get more customers?'), [])
  assert.deepEqual(c('cut prices 100%'), [])
})
test('the AI gets the same figures the Workspace shows, and nothing for small talk', () => {
  const plans = [{ label: 'Current plan', inputs: shop, sim: simulate(shop) }]
  const s = numbersText({ business: 'Crumb', type: 'cafe', plans }, 'What if I raise prices 10%?')
  const after = simulate({ ...shop, avg_price: 11 })
  assert.match(s, /price \$10\.00; cost per sale \$4\.00/)
  assert.ok(s.includes(`price were $11.00 (10% higher): about ${after.demand} sales`), s)
  assert.match(s, /estimates, not records/)
  assert.doesNotMatch(s, /example numbers/)
  assert.match(numbersText({ business: 'x', type: 'cafe', plans: [{ label: 'Current plan', inputs: TEMPLATES[0].inputs, sim: simulate(TEMPLATES[0].inputs) }] }, 'hey'), /example numbers/)
  assert.ok(bytes(s) < 1800, String(bytes(s)))
  for (const x of ['Hi', 'hey there!', 'Thank you so much 😊', 'good morning']) assert.ok(smallTalk(x), x)
  for (const x of ['Hi, how do I grow?', 'why?', 'ok do it for rent']) assert.ok(!smallTalk(x), x)
})
test('a long chat still brings back what was said at the start', () => {
  const lines = [{ role: 'user', content: 'My oven supplier is called Brenner' }, ...Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: `chat about topic ${i} `.repeat(10) }))]
  const got = earlier(lines, 'who is my oven supplier?')
  assert.match(got, /Owner: My oven supplier is called Brenner/)
  assert.ok(bytes(got) < 1500)
  assert.equal(earlier([], 'x'), '')
  assert.equal(recentLines(lines.slice(0, 30).concat({ role: 'user', content: 'x' }))[0].role, 'user')
})
test('notes go in front only while they fit', () => {
  const got = withProject('Q?', false, null, [], 'Q?', ['me', '', 'x'.repeat(20_000)])
  assert.deepEqual(got.sent, [true, false, false])
  assert.equal(got.content, 'me\n\nQuestion:\nQ?')
  const deep = withProject(withFile('Compare', { name: 'big.txt', text: long('big', 2000), cut: false }, MAX_DEEP_MESSAGE), true, { name: 'S', about: 'y'.repeat(1500) }, [{ name: 'a.txt', text: long('a', 500), cut: false }], 'Compare', ['z'.repeat(800), 'n'.repeat(1500)], MAX_DEEP_MESSAGE)
  assert.ok(bytes(deep.content) <= MAX_DEEP_MESSAGE, String(bytes(deep.content)))
})
test('formatting is read as lists, tables and bold, and a sum stays a sum', () => {
  const b = blocks('Hi **there**\n\n1. One\n2. Two\n   - Deep\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n## Next\n```\n<b>x</b>\n```\nBye')
  assert.deepEqual(b.map(x => x.kind), ['p', 'list', 'table', 'h', 'code', 'p'])
  assert.deepEqual(b[1], { kind: 'list', ordered: true, start: 1, items: [{ text: 'One', deep: false }, { text: 'Two', deep: false }, { text: 'Deep', deep: true }] })
  assert.deepEqual(b[2], { kind: 'table', head: ['A', 'B'], rows: [['1', '2']] })
  assert.equal([...'5 * 3 * 2 = 30, or 5*3*2'.matchAll(MARK)].length, 0)
  assert.equal([...'keep **$6.00** and *maybe* more'.matchAll(MARK)].length, 2)
  assert.deepEqual(blocks('-5 is cold'), [{ kind: 'p', text: '-5 is cold' }])
  assert.equal(forVoice('| A | B |\n|---|---|\n| 1 | 2 |\n- **Go**'), 'A, B\n\n1, 2\nGo')
})
