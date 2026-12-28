/** What the advisor chat keeps in the browser: sound data only, clear about failure, never across accounts. */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { TEMPLATES } from '../../src/fallbackEngine.ts'
import { MAX_INPUT_BYTES, MAX_MESSAGES } from '../../src/intelligence/chat/contract.ts'
import { byDay, peek, loadAgreed, loadConversations, loadPrefs, MAX_CONVERSATIONS, messagesFor, readPlan, saveAgreed, saveConversations, titleFrom, type Conversation, type Item } from '../../src/intelligence/chat/store.ts'

function memory(limit = Infinity) {
  const kept = new Map<string, string>()
  return { kept, getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => void kept.delete(k), setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('full'); kept.set(k, v) } }
}
const you = (text: string, id = 'y'): Item => ({ kind: 'you', id, text, question: text, photos: 0, spoken: false, plugins: [] })
const meta = { advisor: 'cfo_bot', advisorRole: 'Virtual CFO', modelLabel: 'M', company: 'C', preview: false, intensity: 'quick', intensityChosenBy: 'auto', switchedFromLabel: null, price: 1, removed: 0, cutShort: false } as const
const answer = (text: string): Item => ({ kind: 'answer', id: 'a', text, meta: { ...meta } })
const chat = (id: string, updated: number, items: Item[] = [you('hi')]): Conversation => ({ id, title: id, updated, items })

describe('chat storage', () => {
  test('conversations come back newest first, and one account never sees another', () => {
    const box = memory()
    assert.equal(saveConversations('google:1', [chat('old', 1), chat('new', 2)], box), true)
    assert.deepEqual(loadConversations('google:1', box).map(c => c.id), ['new', 'old'])
    assert.deepEqual(loadConversations('google:2', box), [])
  })
  test('a full browser lets go of the oldest, and says when nothing could be saved', () => {
    const many = Array.from({ length: 30 }, (_, i) => chat('c' + i, i))
    const box = memory(JSON.stringify(many.slice(0, 10)).length)
    assert.equal(saveConversations('g', many, box), true)
    const back = loadConversations('g', box)
    assert.ok(back.length > 0 && back.length < 30)
    assert.equal(back[0].id, 'c29')
    assert.equal(saveConversations('g', many, memory(5)), false)
    assert.equal(saveConversations('g', many, null), false)
    const lots = memory()
    saveConversations('g', Array.from({ length: 60 }, (_, i) => chat('c' + i, i)), lots)
    assert.equal(loadConversations('g', lots).length, MAX_CONVERSATIONS)
  })
  test('damaged storage is dropped instead of breaking the screen', () => {
    const box = memory()
    for (const bad of ['{', '5', 'null', '{"a":1}']) { box.kept.set('drift-advisor-chats:g', bad); assert.deepEqual(loadConversations('g', box), []) }
    box.kept.set('drift-advisor-chats:g', JSON.stringify([{ id: 1 }, { ...chat('ok', 1), items: [you('hi'), { kind: 'answer', id: 'x' }, { kind: 'card', id: 'z', card: { plugin: 'nope' } }, null] }]))
    assert.deepEqual(loadConversations('g', box).map(c => c.items.length), [1])
    box.kept.set('drift-advisor-chat-prefs:g', JSON.stringify({ intensity: 'max', online: 'x' }))
    assert.deepEqual(loadPrefs('g', box), { intensity: 'balanced', online: true })
    box.kept.set('drift-advisor-chat-prefs:g', JSON.stringify({ intensity: 'deep', online: false }))
    assert.deepEqual(loadPrefs('g', box), { intensity: 'deep', online: false })
  })
  test('what was agreed is kept per account', () => {
    const box = memory()
    saveAgreed('g', { chat: 'v1', companies: ['workers_ai'] }, box)
    assert.equal(loadAgreed('g', box).chat, 'v1')
    assert.deepEqual(loadAgreed('h', box).companies, [])
  })
  test('the saved plan is read only when every number is sound', () => {
    const box = memory(), plan = TEMPLATES[0].inputs, doc = { active: 'A', plans: { A: plan, B: plan } }
    assert.equal(readPlan('g', box), null)
    box.kept.set('drift-plans:g', JSON.stringify(doc))
    assert.deepEqual(readPlan('g', box), plan)
    for (const A of [{ ...plan, avg_price: '5' }, { ...plan, avg_price: -1 }, { ...plan, capacity_per_worker: 2.5 }, {}]) { box.kept.set('drift-plans:g', JSON.stringify({ ...doc, plans: { A, B: plan } })); assert.equal(readPlan('g', box), null) }
  })
  test('titles come from the first message and stop at a word', () => {
    assert.equal(titleFrom('  Should I\nraise prices? '), 'Should I raise prices?')
    assert.equal(titleFrom('What happens to my profit if the supplier raises the price of beans again'), 'What happens to my profit if the supplier…')
    assert.equal(titleFrom(''), 'New conversation')
  })
  test('the newest turns that fit are sent, oldest dropped first, never starting with an answer', () => {
    const long = Array.from({ length: 20 }, (_, i) => i % 2 ? answer('answer ' + i) : you('question ' + i, 'y' + i)).concat(you('last'))
    const sent = messagesFor(long)
    assert.ok(sent.cut && sent.messages.length <= MAX_MESSAGES)
    assert.equal(sent.messages.at(-1)!.content, 'last')
    assert.equal(sent.messages[0].role, 'user')
    const heavy = messagesFor([you('é'.repeat(4000)), answer('é'.repeat(4000)), you('é'.repeat(4000)), you('now')])
    assert.ok(heavy.messages.reduce((n, m) => n + Buffer.byteLength(m.content), 0) <= MAX_INPUT_BYTES)
    assert.equal(messagesFor([you('hi')]).cut, false)
  })
  test('past chats are grouped by day, newest group first, with nothing lost', () => {
    const now = new Date(2026, 11, 27, 9), at = (days: number, hour = 12) => new Date(2026, 11, 27 - days, hour).getTime()
    const list = [chat('now', at(0, 8)), chat('midnight', at(0, 0)), chat('late', at(1, 23)), chat('week', at(6)), chat('old', at(40))]
    assert.deepEqual(byDay(list, now).map(g => [g.label, g.chats.map(c => c.id)]), [['Today', ['now', 'midnight']], ['Yesterday', ['late']], ['Last 7 days', ['week']], ['Older', ['old']]])
    assert.deepEqual(byDay([], now), [])
  })
  test('a standard reply is kept, sent on as context and shown in the preview', () => {
    const local: Item = { kind: 'local', id: 'l', automatic: true, onDevice: false, reply: { bot_id: 'cfo_bot', role: 'CFO', reply: 'Start with **rent**.', quick_actions: [], source: 'guidance' } }
    const box = memory()
    saveConversations('g', [chat('c', 1, [you('hi'), local])], box)
    assert.deepEqual(loadConversations('g', box)[0].items, [you('hi'), local])
    assert.deepEqual(messagesFor([you('hi'), local, you('and?')]).messages.map(m => m.role), ['user', 'assistant', 'user'])
    assert.equal(peek(chat('c', 1, [you('hi'), local])), 'Start with rent.')
  })
})
