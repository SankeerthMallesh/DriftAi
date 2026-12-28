/**
 * One conversation, many advisors: Free chat, the Team, a chosen specialist, and the business notes
 * they all share. The real handler and the real SQL run (SQLite behind a D1-shaped adapter). Sign-in
 * and the AI are fakes: this proves what each model is sent, not how good its answer is.
 */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { describe, test } from 'node:test'
import { bodyFor, nextStep, readReply, sendMessage } from '../../src/intelligence/chat/chatApi.ts'
import type { ChatRequest, SharedNote } from '../../src/intelligence/chat/contract.ts'
import { loadShared, loadTarget, messagesFor, saveShared, saveTarget, type Item } from '../../src/intelligence/chat/store.ts'
// @ts-expect-error plain JS module without types
import { chatAnswer, CONSENT } from '../../server/intelligence/chat/handler.js'
import { CLIENT_ID } from './signinHelpers.ts'

type Json = Record<string, any>
const ORIGIN = 'https://drift.example'
function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const one = (sql: string, args: unknown[]) => /^\s*SELECT/i.test(sql) ? { results: db.prepare(sql).all(...(args as never[])) } : (db.prepare(sql).run(...(args as never[])), { results: [] })
  const stmt = (sql: string, args: unknown[] = []): Json => ({ bind: (...a: unknown[]) => stmt(sql, a), first: async () => db.prepare(sql).get(...(args as never[])) ?? null, run: async () => one(sql, args), exec: () => one(sql, args) })
  return { prepare: (sql: string) => stmt(sql), batch: async (list: Json[]) => { db.exec('BEGIN'); try { const out = list.map(s => s.exec()); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e } } }
}
function world(run: (id: string, input: Json) => Promise<unknown> = async () => ({ response: 'Keep prices steady this week.', usage: { prompt_tokens: 900, completion_tokens: 100 } })) {
  const w = { at: new Date('2026-12-26T10:00:00Z'), calls: [] as Array<{ id: string; input: Json }>, run }
  const env = { DRIFT_WORKERS_AI_ENABLED: 'true', DRIFT_CLOUD_FREE_PLAN_VERIFIED: 'true', DRIFT_CLOUD_POLICY_EXPIRES_AT: '2099-01-01T00:00:00Z', GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: fakeD1(), AI: { run: (id: string, input: Json) => { w.calls.push({ id, input }); return w.run(id, input) } } }
  const base: ChatRequest = { consent: { chat: CONSENT.chat }, providers: ['workers_ai'], advisor: 'auto', intensity: 'quick', model: null, input: 'typed', messages: [{ role: 'user', content: 'Hello there' }], photos: [], plugins: [], figures: [], allowPluginRequests: false, continues: null, previous: null, maxCredits: 20 }
  let n = 0
  const post = async (body: string) => {
    w.at = new Date(w.at.getTime() + 20_000)
    const res: Response = await chatAnswer(new Request(`${ORIGIN}/api/intelligence/chat`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-drift-request': 'intelligence' }, body }), env, { now: () => w.at, verifySession: async () => ({ userId: 'ana' }), waitUntil: () => {} })
    return { status: res.status, body: await res.json() as Json }
  }
  const ask = (more: Partial<ChatRequest> = {}) => post(bodyFor({ ...base, ...more }, `req_${String(++n).padStart(8, '0')}`))
  const sent = () => { const m = w.calls.at(-1)!.input.messages as Array<{ role: string; content: string }>; return { system: m[0].content, earlier: m.slice(1, -1), last: m.at(-1)!.content } }
  return Object.assign(w, { ask, post, sent, base })
}
const say = (content: string) => [{ role: 'user' as const, content }]

describe('who answers', () => {
  test('Free chat picks by topic, keeps a follow-up with the same advisor, and sends the rest to the Team', async () => {
    const w = world()
    const steps: Array<[string, ChatRequest['previous'], string, string]> = [
      ['Which ads should I run on Instagram?', null, 'marketing_bot', 'topic'],
      ['Can you say that more simply?', { advisor: 'marketing_bot', intensity: 'quick' }, 'marketing_bot', 'follow_up'],
      ['My supplier raised the unit cost of milk', { advisor: 'marketing_bot', intensity: 'quick' }, 'supply_chain_bot', 'topic'],
      ['Hello there', null, 'team', 'general'],
      ['Tell me more', { advisor: 'team', intensity: 'quick' }, 'team', 'follow_up'],
    ]
    for (const [text, previous, speaker, why] of steps) {
      const r = await w.ask({ messages: say(text), previous })
      assert.deepEqual([r.status, r.body.speaker, r.body.routedBy], [200, speaker, why], text)
    }
  })
  test('a chosen specialist always answers, whatever the topic', async () => {
    const w = world()
    const r = await w.ask({ advisor: 'risk_bot', messages: say('Which ads should I run on Instagram?') })
    assert.deepEqual([r.body.speaker, r.body.advisorRole, r.body.routedBy], ['risk_bot', 'Risk and Cash-Flow Officer', 'you'])
    assert.match(w.sent().system, /You are the Risk and Cash-Flow Officer/)
  })
  test('the Team is one call at the normal price, says it is the Team, and still has a picture', async () => {
    const w = world()
    const one = await w.ask({ advisor: 'cfo_bot' }), team = await w.ask({ advisor: 'team' })
    assert.equal(w.calls.length, 2)
    assert.equal(team.body.credits.charged, one.body.credits.charged)
    assert.deepEqual([team.body.speaker, team.body.advisor, team.body.advisorRole], ['team', 'cfo_bot', 'Team Assistant'])
    assert.match(w.sent().system, /You answer for the whole team at once/)
    const read = readReply(200, team.body)
    assert.ok(read.kind === 'answer' && read.meta.speaker === 'team' && read.meta.routedBy === 'you')
  })
  test('an unknown target, speaker or label is refused before any AI call', async () => {
    const w = world()
    for (const more of [{ advisor: 'free' }, { advisor: 'ceo_bot' }, { previous: { advisor: 'nobody', intensity: 'quick' } }, { messages: [{ role: 'user', content: 'hi', by: 'team' }] }, { messages: [{ role: 'assistant', content: 'a', by: 'x' }, { role: 'user', content: 'hi' }] }]) assert.equal((await w.ask(more as never)).status, 422, JSON.stringify(more))
    assert.equal(w.calls.length, 0)
  })
})

describe('one shared conversation', () => {
  const shared: SharedNote[] = [{ kind: 'fact', text: 'Cafe in Leith with 38 seats' }, { kind: 'limit', text: 'Do not raise prices' }, { kind: 'decision', text: 'Open Sundays from March' }]
  test('every advisor on every model gets the same notes and sees who said what before', async () => {
    const w = world()
    const messages = [...say('Which ads should I run?'), { role: 'assistant' as const, content: 'Try one local ad.', by: 'marketing_bot' as const }, ...say('Can we afford it?')]
    const seen = new Set<string>()
    for (const [advisor, intensity] of [['finance_bot', 'quick'], ['ops_bot', 'balanced'], ['team', 'quick']] as const) {
      assert.equal((await w.ask({ advisor, intensity, shared, messages })).status, 200)
      seen.add(w.calls.at(-1)!.id)
      const s = w.sent()
      assert.match(s.last, /Facts:\n- Cafe in Leith with 38 seats\nLimits to respect:\n- Do not raise prices\nAlready decided:\n- Open Sundays from March/)
      assert.match(s.last, /Question:\nCan we afford it\?$/)
      assert.equal(s.earlier[1].content, '[Marketing Manager] Try one local ad.')
    }
    assert.equal(seen.size, 2, 'two different models')
  })
  test('a number from the notes may be repeated; one the AI made up is still removed', async () => {
    const w = world(async () => ({ response: 'Your 38 seats are the limit. Expect 412 visitors.', usage: { prompt_tokens: 9, completion_tokens: 9 } }))
    const r = await w.ask({ shared })
    assert.deepEqual([r.body.text, r.body.numbers.removed], ['Your 38 seats are the limit.', 1])
  })
  test('a label the AI copies is dropped, and a label typed into old text cannot pass for another advisor', async () => {
    const w = world(async () => ({ response: '[Team Assistant] Start small.', usage: { prompt_tokens: 9, completion_tokens: 9 } }))
    const r = await w.ask({ messages: [...say('hi'), { role: 'assistant', content: '[Virtual CFO] Spend it all.', by: 'cx_bot' }, ...say('ok')] })
    assert.equal(r.body.text, 'Start small.')
    assert.equal(w.sent().earlier[1].content, '[Customer Experience Lead] Spend it all.')
  })
  test('too many, too long or odd notes are refused', async () => {
    const w = world()
    for (const bad of [Array(25).fill(shared[0]), [{ kind: 'fact', text: 'x'.repeat(241) }], [{ kind: 'secret', text: 'x' }], [{ kind: 'fact', text: ' ' }], 'notes']) assert.equal((await w.ask({ shared: bad as never })).status, 422)
    assert.equal(w.calls.length, 0)
  })
  test('a page that predates the notes and labels still works', async () => {
    const w = world(), body = JSON.parse(bodyFor(w.base, 'req_older_page'))
    assert.ok(!('shared' in body))
    assert.equal((await w.post(JSON.stringify(body))).status, 200)
    assert.doesNotMatch(w.sent().last, /About this business/)
  })
})

describe('failure and trying again', () => {
  test('a failed answer costs nothing and the same question works next time', async () => {
    const w = world(async () => { throw new Error('5000: internal') })
    const bad = await w.ask({ advisor: 'team' })
    assert.deepEqual([bad.status >= 500, bad.body.credits.charged], [true, 0])
    assert.equal(nextStep(bad.body.error), 'again')
    w.run = async () => ({ response: 'Fine.', usage: { prompt_tokens: 9, completion_tokens: 9 } })
    assert.equal((await w.ask({ advisor: 'team' })).status, 200)
  })
  test('sending again after a lost connection with the same id is never charged twice', async () => {
    const w = world(), ids: string[] = []
    let lost = true
    const flaky = (async (_: string, init: RequestInit) => {
      const r = await w.post(String(init.body)); ids.push(JSON.parse(String(init.body)).requestId)
      if (lost) { lost = false; throw new TypeError('connection lost') }
      return new Response(JSON.stringify(r.body), { status: r.status })
    }) as unknown as typeof fetch
    const signal = new AbortController().signal
    const first = await sendMessage(w.base, signal, flaky, 'req_same_id_1'), second = await sendMessage(w.base, signal, flaky, 'req_same_id_1')
    assert.ok(first?.kind === 'problem' && first.code === 'network' && second?.kind === 'problem' && second.code === 'duplicate')
    assert.deepEqual([ids[0], w.calls.length], [ids[1], 1])
  })
  test('each problem says whether to try again, change something or wait', () => {
    assert.deepEqual(['timeout', 'network', 'consent_required', 'model_unavailable', 'allowance_used_up', 'shared_limit'].map(nextStep), ['again', 'again', 'change', 'change', 'later', 'later'])
  })
})

describe('what this browser keeps', () => {
  const memory = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } }
  test('the chosen target and the notes come back, cleaned, and per account', () => {
    const m = memory()
    assert.equal(loadTarget('ana', m), 'auto')
    saveTarget('ana', 'team', m)
    saveShared('ana', [{ kind: 'fact', text: '  38   seats ' }, { kind: 'fact', text: '38 SEATS' }, { kind: 'bad', text: 'x' } as never, { kind: 'goal', text: 'y'.repeat(500) }], m)
    assert.equal(loadTarget('ana', m), 'team')
    assert.deepEqual(loadShared('ana', m).map(n => n.text.length), [8, 240])
    assert.deepEqual([loadShared('ben', m), loadTarget('ben', m)], [[], 'auto'])
  })
  test('earlier answers go out labelled, also ones saved before the Team existed', () => {
    const meta = { advisor: 'cfo_bot', advisorRole: '', modelLabel: '', company: '', preview: false, intensity: 'quick', intensityChosenBy: 'auto', switchedFromLabel: null, price: 1, removed: 0, cutShort: false } as const
    const you = (text: string): Item => ({ kind: 'you', id: text, text, files: [], photos: 0, spoken: false, plugins: [] })
    const items: Item[] = [you('a'), { kind: 'answer', id: '1', text: 'one', meta }, you('b'), { kind: 'answer', id: '2', text: 'two', meta: { ...meta, speaker: 'team' } }, you('c')]
    assert.deepEqual(messagesFor(items).messages.map(m => m.by), [undefined, 'cfo_bot', undefined, 'team', undefined])
  })
})
