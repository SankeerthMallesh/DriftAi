/** Saved chats: the rules. The database itself is checked in a real browser. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pick, withFile, withProject } from '../../src/chat/attach.ts'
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
