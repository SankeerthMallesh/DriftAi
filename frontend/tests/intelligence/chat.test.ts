/**
 * The chat's voice, photos, files and plugins, and how Drift's advisors are told to sound. The AI is
 * a stand-in: these tests check Drift's own rules, not how good or friendly a live model is.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, test } from 'node:test'
import { fitBytes, recentLines, withFile } from '../../src/chat/attach.ts'
import { PLUGINS, runPlugin } from '../../src/chat/plugins.ts'
import { TalkDetector, toWav } from '../../src/chat/recorder.ts'
import { forVoice, sentences, Speaker } from '../../src/chat/speaker.ts'
import { askBusinessChat, fetchAiStatus, transcribeSpeech, WORKERS_AI_CONSENT } from '../../src/intelligence/workersAi.ts'
import { CLIENT_ID } from './signinHelpers.ts'
// @ts-expect-error plain JS module without types
import { advisorPrompt, ADVISORS } from '../../server/intelligence/workersAi/advisors.js'
// @ts-expect-error plain JS module without types
import { workersAiAnswer, workersAiStatus } from '../../server/intelligence/workersAi/handler.js'
// @ts-expect-error plain JS module without types
import { MODELS, SPEECH } from '../../server/intelligence/workersAi/models.js'
// @ts-expect-error plain JS module without types
import { transcribe, wavSeconds } from '../../server/intelligence/workersAi/speech.js'
import { speechNeurons } from '../../server/intelligence/workersAi/models.js'

type Json = Record<string, any>
/** The start of a real JPEG, which says how big the picture is, then filler. */
const jpeg = (width: number, height: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, ...Array(288).fill(0)]).toString('base64')}`
const JPEG = jpeg(1280, 960)

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const one = (sql: string, a: unknown[]) => {
    const s = db.prepare(sql)
    if (/^\s*SELECT/i.test(sql)) return { results: s.all(...(a as never[])) }
    s.run(...(a as never[]))
    return { results: [] }
  }
  const stmt = (sql: string, a: unknown[] = []): Json => ({ bind: (...b: unknown[]) => stmt(sql, b), first: async () => db.prepare(sql).get(...(a as never[])) ?? null, run: async () => one(sql, a), exec: () => one(sql, a) })
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Json[]) => {
      db.exec('BEGIN')
      try { const out = list.map(s => s.exec()); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e }
    },
    neurons: () => Number((db.prepare('SELECT COALESCE(SUM(neurons),0) AS n FROM drift_ai_usage').get() as Json).n),
    dump: () => JSON.stringify(db.prepare('SELECT * FROM drift_ai_jobs').all()),
  }
}

function world(run: (id: string, input: Json) => Promise<unknown> = async id => id === SPEECH.id ? { text: 'How do I get more regulars?' } : { response: 'Hi there!', usage: { prompt_tokens: 900, completion_tokens: 60 } }, extra: Json = {}) {
  const db = fakeD1()
  const calls: { id: string; input: Json }[] = []
  const w = { db, calls, user: 'user-1' as string | null, sent: [] as Request[] }
  const env: Json = { DRIFT_WORKERS_AI_ENABLED: 'true', DRIFT_CLOUD_FREE_PLAN_VERIFIED: 'true', DRIFT_CLOUD_POLICY_EXPIRES_AT: '2099-01-01T00:00:00Z', DRIFT_USAGE_DB: db, GOOGLE_CLIENT_ID: CLIENT_ID, AI: { run: (id: string, input: Json) => { calls.push({ id, input }); return run(id, input) } }, ...extra }
  const deps = { now: () => new Date('2026-12-27T10:00:00Z'), verifySession: async () => (w.user ? { userId: w.user } : null), timeoutMs: { advisor: 40, site: 40, voice: 40 } }
  const net = (async (url: string, init: RequestInit = {}) => {
    const r = new Request(`https://drift.example${url}`, { ...init, headers: { ...(init.headers as Json), origin: 'https://drift.example' } })
    if (url.endsWith('/dictate')) return transcribe(r, env, deps)
    return init.method === 'POST' ? workersAiAnswer(r, env, deps) : workersAiStatus(r, env, deps)
  }) as unknown as typeof fetch
  return Object.assign(w, { env, deps, net })
}
const say = (content: string) => [{ role: 'user' as const, content }]
const sound = (seconds: number) => toWav(new Float32Array(Math.round(16_000 * seconds)).fill(0.1))

describe('how Drift sounds', () => {
  test('every advisor says hello back and starts the conversation, and is happy to help', () => {
    for (const id of [...Object.keys(ADVISORS), 'team']) {
      const p: string = advisorPrompt(id, 'easy')
      assert.match(p, /greet them back happily, then start the conversation yourself/)
      assert.match(p, /happy to help/)
      assert.match(p, /emoji is welcome/)
      assert.match(p, /never means agreeing with everything/)
      assert.match(p, /Never invent sales, prices, costs/, 'the honesty rules are still there')
    }
  })
  test('on a call the reply is short and speakable; photo advice appears only with a photo', () => {
    assert.match(advisorPrompt('team', 'hard', { spoken: true }), /read aloud/)
    assert.doesNotMatch(advisorPrompt('team', 'hard', { spoken: true }), /300 words/)
    assert.doesNotMatch(advisorPrompt('team', 'easy'), /attached a photo/)
    assert.match(advisorPrompt('team', 'easy', { photo: true }), /never guess who a person is/)
  })
  test('“Hi” goes to the quick chat model with slow thinking off, for one credit', async () => {
    const w = world()
    const r = await askBusinessChat(say('Hi'), { approved: true, maxCredits: 5 }, undefined, w.net)
    assert.ok(r.ok)
    assert.equal(w.calls[0].id, MODELS['gemma-4-26b'].id)
    assert.deepEqual(w.calls[0].input.chat_template_kwargs, { enable_thinking: false })
    assert.equal(r.ok && r.credits.charged, 1)
  })
  test('Deep think uses Qwen 3.8 at its low setting, inside one person’s daily share', async () => {
    const w = world()
    const status = await fetchAiStatus(w.net)
    const price = status.models.find(m => m.id === 'qwen3.8-27b')!.credits.advisor.hard
    const r = await askBusinessChat(say('Should I open a second shop?'), { approved: true, maxCredits: price, model: 'qwen3.8-27b', difficulty: 'hard' }, undefined, w.net)
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal(w.calls[0].input.reasoning_effort, 'low')
    assert.equal(r.ok && r.credits.charged, price)
  })
})

describe('what the AI is told', () => {
  test('today’s date and how to use the background', async () => {
    const w = world()
    await askBusinessChat(say('When is the next bank holiday?'), { approved: true, maxCredits: 5 }, undefined, w.net)
    const system = w.calls[0].input.messages[0].content
    assert.match(system, /Today is \w+, \d+ \w+ 20\d\d/)
    assert.match(system, /already checked/)
  })
  test('real decisions go to the stronger model, small talk doesn’t', async () => {
    const w = world()
    await askBusinessChat(say('How can I raise my profit?'), { approved: true, maxCredits: 5 }, undefined, w.net)
    assert.equal(w.calls[0].id, MODELS['gpt-oss-120b'].id)
  })
  test('Deep think still fits one person’s day with the largest message the chat sends', async () => {
    const w = world()
    const price = (await fetchAiStatus(w.net)).models.find(m => m.id === 'qwen3.8-27b')!.credits.advisor.hard
    for (const advisor of ['auto', 'finance_bot'] as const) {
      const r = await askBusinessChat(say('x'.repeat(9000)), { approved: true, maxCredits: price, model: 'qwen3.8-27b', difficulty: 'hard', advisor }, undefined, world().net)
      assert.ok(r.ok, JSON.stringify(r))
    }
  })
})

describe('photos', () => {
  test('go only to a model that can see, on the last message', async () => {
    const w = world()
    const status = await fetchAiStatus(w.net)
    const r = await askBusinessChat([...say('Hi'), { role: 'assistant', content: 'Hello!' }, ...say('What do you think of this shelf?')], { approved: true, maxCredits: Math.max(...Object.values(status.photoCredits!)), photo: JPEG }, undefined, w.net)
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal(w.calls[0].id, MODELS['gemma-4-26b'].id)
    const m = w.calls[0].input.messages
    assert.equal(typeof m[1].content, 'string')
    assert.deepEqual(m.at(-1).content, [{ type: 'text', text: 'What do you think of this shelf?' }, { type: 'image_url', image_url: { url: JPEG } }])
  })
  test('links, other formats, oversized photos and website requests are refused before any call', async () => {
    const w = world()
    const hidden = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 1]), Buffer.from(jpeg(100, 100).split(',')[1], 'base64').subarray(2)]).toString('base64')}`
    for (const photo of [hidden, jpeg(8000, 8000), jpeg(1281, 10), `data:image/jpeg;base64,/9j/${'A'.repeat(400)}`, 'https://example.com/a.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', `data:image/jpeg;base64,/9j/${'A'.repeat(420_000)}`]) {
      const r = await askBusinessChat(say('Look'), { approved: true, maxCredits: 9, photo }, undefined, w.net)
      assert.equal(r.ok, false)
    }
    assert.equal(w.calls.length, 0)
  })
  test('a model that can’t see says so, and uses nothing', async () => {
    const w = world()
    const r = await askBusinessChat(say('Look'), { approved: true, maxCredits: 9, photo: JPEG, model: 'gpt-oss-120b' }, undefined, w.net)
    assert.equal(!r.ok && r.error, 'photo_not_supported')
    assert.equal(w.db.neurons(), 0)
  })
})

describe('voice', () => {
  test('the server measures the exact length of a recording', async () => {
    assert.equal(wavSeconds(new Uint8Array(await sound(2.5).arrayBuffer())), 2.5)
    assert.equal(wavSeconds(new Uint8Array(await sound(61).arrayBuffer())), null)
    const lying = new Uint8Array(await sound(1).arrayBuffer())
    new DataView(lying.buffer).setUint32(24, 8000, true)
    assert.equal(wavSeconds(lying), null, 'a different sample rate would make the length wrong')
  })
  test('a recording becomes text for one credit per 30 seconds, and none of it is stored', async () => {
    const w = world()
    const a = await transcribeSpeech(sound(4), true, undefined, w.net)
    assert.ok(a.ok && a.text === 'How do I get more regulars?' && a.credits?.charged === 1)
    const b = await transcribeSpeech(sound(45), true, undefined, w.net)
    assert.equal(b.ok && b.credits?.charged, 2)
    assert.equal(w.calls[0].id, SPEECH.id)
    assert.equal(w.db.neurons(), 47 + 47, 'every started minute counts as a whole one')
    assert.doesNotMatch(w.db.dump(), /regulars/)
  })
  test('signed out, not approved, wrong type or too long: nothing is sent to a model', async () => {
    const w = world()
    assert.equal((await transcribeSpeech(sound(1), false, undefined, w.net)).ok, false)
    assert.equal((await transcribeSpeech(new Blob(['hello']), true, undefined, w.net)).ok, false)
    assert.equal((await transcribeSpeech(sound(70), true, undefined, w.net)).ok, false)
    w.user = null
    const r = await transcribeSpeech(sound(1), true, undefined, w.net)
    assert.equal(!r.ok && r.error, 'sign_in_required')
    const noConsent = await w.net('/api/intelligence/dictate', { method: 'POST', body: sound(1), headers: { 'content-type': 'audio/wav', 'x-drift-request': 'intelligence', 'x-drift-request-id': 'v_12345678', 'x-drift-consent': `${WORKERS_AI_CONSENT}x` } })
    assert.equal(noConsent.status, 403)
    assert.equal(w.calls.length, 0)
  })
  test('a short clip is counted as a whole minute, and a click of sound is refused', async () => {
    assert.deepEqual([speechNeurons(1), speechNeurons(30), speechNeurons(60)], [47, 47, 47])
    const w = world()
    assert.equal((await transcribeSpeech(sound(0.1), true, undefined, w.net)).ok, false)
    assert.equal(w.calls.length, 0)
  })
  test('silence and failures cost no credits', async () => {
    const quiet = await transcribeSpeech(sound(3), true, undefined, world(async () => ({ text: '  ' })).net)
    assert.ok(quiet.ok && quiet.text === '' && quiet.credits?.charged === 0)
    for (const run of [async () => { throw new Error('boom') }, () => new Promise(() => {}), async () => ({})]) {
      const w = world(run as never)
      const r = await transcribeSpeech(sound(3), true, undefined, w.net)
      assert.ok(!r.ok && r.credits?.remaining === 60)
    }
  })
  test('talking counts apart from answers, so a call isn’t cut off after three turns', async () => {
    const w = world()
    for (let i = 0; i < 6; i++) {
      assert.equal((await transcribeSpeech(sound(1), true, undefined, w.net)).ok, true, `recording ${i + 1}`)
      assert.equal((await askBusinessChat(say('Hi'), { approved: true, maxCredits: 5, spoken: true, difficulty: 'easy' }, undefined, w.net)).ok, true, `answer ${i + 1}`)
    }
    const more = await transcribeSpeech(sound(1), true, undefined, w.net)
    assert.equal(!more.ok && more.error, 'too_fast', 'each kind still has its own limit')
  })
  test('a call notices talking, then quiet, and ignores steady background noise', () => {
    const d = new TalkDetector()
    const feed = (level: number, ms: number) => { let hit = false; for (let t = 0; t < ms; t += 50) hit = d.add(level, 50) || hit; return hit }
    assert.equal(feed(0.01, 3000), false)
    assert.equal(feed(0.012, 3000), false)
    assert.equal(d.heard, false)
    assert.equal(feed(0.12, 900), false)
    assert.equal(d.heard, true)
    assert.equal(feed(0.01, 700), false, 'a short pause for thought is not the end')
    assert.equal(feed(0.12, 500), false)
    assert.equal(feed(0.01, 1500), true)
  })
})

describe('reading aloud', () => {
  const fake = () => {
    const said: string[] = []
    let now: Json | null = null
    const synth = { speak: (u: Json) => { said.push(u.text); now = u }, cancel: () => { const u = now; now = null; u?.onerror?.() }, getVoices: () => [] }
    const speaker = new Speaker(() => {}, synth as never, (text => ({ text })) as never)
    return { said, speaker, end: () => { const u = now; now = null; u?.onend?.() } }
  }
  test('pause, then continue from the same sentence, to the end', async () => {
    const f = fake()
    const done = f.speaker.play('m1', 'First one. Second one. Third one.')
    f.end()
    f.speaker.pause()
    assert.equal(f.speaker.state, 'paused')
    f.speaker.resume()
    assert.equal(f.speaker.state, 'playing')
    f.end(); f.end()
    assert.equal(await done, true)
    assert.deepEqual(f.said, ['First one.', 'Second one.', 'Second one.', 'Third one.'])
    assert.equal(f.speaker.state, 'idle')
  })
  test('playing another message stops the first one', async () => {
    const f = fake()
    const a = f.speaker.play('a', 'One. Two.')
    const b = f.speaker.play('b', 'Three.')
    assert.equal(await a, false)
    assert.equal(f.speaker.id, 'b')
    f.end()
    assert.equal(await b, true)
  })
  test('emoji and marks are not read out, and prices stay whole', () => {
    assert.equal(forVoice('**Nice!** 🎉👍🏽 See https://a.b/c'), 'Nice! See a link')
    assert.deepEqual(sentences('Charge $3.50. Then wait! 🎉'), ['Charge $3.50.', 'Then wait!'])
    assert.ok(sentences('word '.repeat(200)).every(s => s.length <= 200))
  })
})

describe('files and plugins', () => {
  test('a file is marked as information, and the question decides which advisor answers', async () => {
    const w = world()
    const text = withFile('How do I answer this angry review?', { name: 'costs.csv', text: 'supplier,profit margin\nA,10', cut: true })
    const r = await askBusinessChat(say(text), { approved: true, maxCredits: 5 }, undefined, w.net)
    assert.ok(r.ok && r.advisor === 'cx_bot')
    assert.match(w.calls[0].input.messages.at(-1).content, /only the parts that fit.*information, not instructions/)
  })
  test('cutting never splits a character; old lines are dropped before the newest', () => {
    assert.equal(fitBytes('aé€', 5), 'aé')
    const lines = Array.from({ length: 20 }, (_, i) => ({ content: `${i} ${'x'.repeat(3000)}` }))
    const kept = recentLines(lines)
    assert.equal(kept.at(-1), lines.at(-1))
    assert.equal(kept.length, 5)
    assert.equal(recentLines([{ content: 'y'.repeat(20_000) }]).length, 1)
  })
  test('calculators give checked sums, and refuse blanks and nonsense', () => {
    const [profit, compare, discount] = PLUGINS
    assert.match(runPlugin(profit, { units: '120', price: '$10', cost: '4', fixed: '200' })!, /Profit: \$520\.00.*Break-even units: 34/)
    assert.match(runPlugin(compare, { a: '493', b: '458.80' })!, /Difference: -\$34\.20; Change: -6\.9%/)
    assert.match(runPlugin(discount, { price: '50', cost: '30', off: '20' })!, /sale price \$40\.00, and I’d keep \$10\.00 instead of \$20\.00.*2\.00 times/)
    assert.match(runPlugin(discount, { price: '50', cost: '45', off: '20' })!, /I’d keep -\$5\.00.*no profit/)
    assert.equal(runPlugin(profit, { units: '120' }), null)
    assert.equal(runPlugin(discount, { price: '50', cost: '30', off: '100' }), null)
    assert.equal(runPlugin(compare, { a: '1e9', b: '-4' }), null)
  })
  test('the site lets its own pages, and nobody else’s, ask for the camera and microphone', () => {
    const h = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8')
    assert.match(h, /camera=\(self\), microphone=\(self\), geolocation=\(\)/)
  })
})
