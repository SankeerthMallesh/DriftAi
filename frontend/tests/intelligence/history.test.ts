/** Saved chats: the rules. The database itself is checked in a real browser. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFile, withProject } from '../../src/chat/attach.ts'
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
  assert.equal(withProject('Hi', false, null), 'Hi')
  assert.equal(withProject('Hi', false, { name: 'Shop', about: ' ' }), 'Hi')
  assert.equal(withProject('What first?', false, p).split('\nQuestion:\n').pop(), 'What first?')
  const both = withProject(withFile('How much?', { name: 'a.txt', text: 'x', cut: false }), true, p)
  assert.match(both, /Budget is \$20,000[^]*Attached file “a\.txt”/)
  assert.equal(both.split('\nQuestion:\n').length, 2)
})
test('the advisor can change, and a chat stays in its project', () => {
  const old = { ...merge(undefined, next([you('1', 'one')])), project: 'p' }
  const now = merge(old, { ...next([you('2', 'two')]), target: 'cfo_bot' })
  assert.deepEqual([now.target, now.project], ['cfo_bot', 'p'])
})
