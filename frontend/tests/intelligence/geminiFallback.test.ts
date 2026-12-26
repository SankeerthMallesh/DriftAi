/**
 * Drift Cloud AI backup (Google's free tier) and the Groq → Google chain. No network: fetch is injected.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geminiModel, handleGeminiChat } from '../../server/intelligence/geminiFree.js'
import { cloudChainCapabilities, cloudChainSelected, handleCloudChat } from '../../server/intelligence/cloudChain.js'

const GROQ_KEY = 'gsk_test_0123456789abcdefghijklmnop'
const G_KEY = 'AIza_test_0123456789abcdefghijklmnop'
const groqEnv = { DRIFT_FREE_CLOUD_ENABLED: 'true', DRIFT_CLOUD_PROVIDER: 'groq', DRIFT_GROQ_NO_CARD_CONFIRMED: 'true', GROQ_FREE_KEY: GROQ_KEY }
const gEnv = { DRIFT_FREE_CLOUD_ENABLED: 'true', DRIFT_GEMINI_NO_BILLING_CONFIRMED: 'true', GEMINI_FREE_KEY: G_KEY }
const both = { ...groqEnv, ...gEnv }
const body = (extra: Record<string, unknown> = {}) => ({ requestId: 'req_12345678', task: 'site', modelAlias: 'gpt-oss-120b', consentVersion: 'drift-cloud-consent-1', messages: [{ role: 'user', content: 'A site for a bakery' }, { role: 'assistant', content: '{"kind":"clarify","question":"Which city?"}' }, { role: 'user', content: 'Leeds' }], hasSite: false, maxOutputTokens: 1536, ...extra })
const req = (b: unknown = body(), headers: Record<string, string> = {}) =>
  new Request('https://driftai.pages.dev/api/intelligence/free-chat', { method: 'POST', headers: { origin: 'https://driftai.pages.dev', 'x-drift-request': 'intelligence', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', ...headers }, body: JSON.stringify(b) })
const gOk = (text: string, finish = 'STOP') => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking about it', thought: true }, { text }] }, finishReason: finish }] }), { status: 200 })
const groqOk = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 })
function memCounter() {
  let takes = 0
  const m = new Map<string, number>()
  return { get takes() { return takes }, take: async (id: string, limit: number) => { takes++; const n = m.get(id) ?? 0; if (n >= limit) return false; m.set(id, n + 1); return true } }
}

test('Google backup: off unless every switch is set, and never called then', async () => {
  for (const drop of Object.keys(gEnv)) {
    const e: Record<string, string> = { ...gEnv }
    delete e[drop]
    let called = false
    const res = await handleGeminiChat(req(), e, { fetch: async () => ((called = true), gOk('{}')), counter: memCounter() })
    assert.equal(res.status, 503, drop)
    assert.equal(called, false, drop)
  }
})

test('Google backup: one call, key in a header (never the URL), roles mapped, thoughts dropped', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const res = await handleGeminiChat(req(), gEnv, { fetch: async (url: string, init: RequestInit) => (calls.push({ url, init }), gOk('{"kind":"clarify","question":"Which street?"}')), counter: memCounter() })
  assert.equal(res.status, 200)
  const data = await res.json()
  assert.equal(data.text, '{"kind":"clarify","question":"Which street?"}')
  assert.equal(data.origin, 'free_cloud_ai')
  assert.equal(calls.length, 1)
  assert.ok(calls[0].url.endsWith('/gemini-3.5-flash-lite:generateContent'))
  assert.ok(!calls[0].url.includes(G_KEY))
  assert.equal((calls[0].init.headers as Record<string, string>)['x-goog-api-key'], G_KEY)
  const sent = JSON.parse(String(calls[0].init.body))
  assert.deepEqual(sent.contents.map((c: { role: string }) => c.role), ['user', 'model', 'user'])
  assert.match(sent.systemInstruction.parts[0].text, /Never invent prices/)
  assert.ok(sent.generationConfig.maxOutputTokens <= 6000)
  assert.equal(sent.generationConfig.responseMimeType, 'application/json', 'site turns use JSON mode so a stray bracket cannot break a draft')
  assert.ok(!JSON.stringify(sent).includes('system":'), 'no browser-supplied system text')
})

test('Google backup: gates, limits and errors', async () => {
  for (const [r, status] of [[req(body(), { origin: 'https://evil.example' }), 403], [req(body({ consentVersion: 'old' })), 403], [req(body({ modelAlias: 'llama' })), 422]] as Array<[Request, number]>) {
    let called = false
    const res = await handleGeminiChat(r, gEnv, { fetch: async () => ((called = true), gOk('{}')), counter: memCounter() })
    assert.equal(res.status, status)
    assert.equal(called, false)
  }
  const mk = (status: number, b: unknown) => async () => new Response(JSON.stringify(b), { status })
  assert.equal((await handleGeminiChat(req(), gEnv, { fetch: mk(429, { error: { status: 'RESOURCE_EXHAUSTED' } }), counter: memCounter() })).status, 429)
  assert.equal((await handleGeminiChat(req(), gEnv, { fetch: mk(400, { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid.' } }), counter: memCounter() })).status, 503)
  assert.equal((await handleGeminiChat(req(), gEnv, { fetch: mk(500, { error: { status: 'INTERNAL' } }), counter: memCounter() })).status, 502)
  assert.equal((await handleGeminiChat(req(), gEnv, { fetch: mk(200, { candidates: [] }), counter: memCounter() })).status, 502)
  const limited = memCounter()
  const e = { ...gEnv, DRIFT_CLOUD_PER_VISITOR_DAILY: '1' }
  assert.equal((await handleGeminiChat(req(), e, { fetch: async () => gOk('{}'), counter: limited })).status, 200)
  assert.equal((await handleGeminiChat(req(), e, { fetch: async () => gOk('{}'), counter: limited })).status, 429)
  assert.equal(geminiModel({ DRIFT_GEMINI_MODEL: 'gemini-3.8-flash' }), 'gemini-3.8-flash')
  assert.equal(geminiModel({ DRIFT_GEMINI_MODEL: '../../evil' }), 'gemini-3.5-flash-lite')
})

test('chain: capabilities say who answers and never leak a key', () => {
  assert.equal(cloudChainSelected({}), false)
  assert.equal(cloudChainSelected(gEnv), true)
  const c = cloudChainCapabilities(both)
  assert.deepEqual([c.freeCloud.ready, c.freeCloud.provider, c.freeCloud.fallback, c.freeCloud.modelAlias], [true, 'groq', 'google', 'gpt-oss-120b'])
  const g = cloudChainCapabilities(gEnv)
  assert.deepEqual([g.freeCloud.ready, g.freeCloud.provider, g.freeCloud.fallback], [true, 'google', null])
  assert.equal(cloudChainCapabilities({}).freeCloud.ready, false)
  const s = JSON.stringify([c, g])
  assert.ok(!s.includes(GROQ_KEY) && !s.includes(G_KEY))
})

test('chain: Groq answers when it can; Google only when Groq is out of free allowance or down', async () => {
  const run = async (groqRes: () => Response) => {
    const hosts: string[] = []
    const counter = memCounter()
    const res = await handleCloudChat(req(), both, {
      groq: { fetch: async (u: string) => (hosts.push(new URL(u).host), groqRes()), counter },
      google: { fetch: async (u: string) => (hosts.push(new URL(u).host), gOk('{"kind":"clarify","question":"G?"}')), counter },
    })
    return { status: res.status, hosts, takes: counter.takes, data: await res.json() }
  }
  const fine = await run(() => groqOk('{"kind":"clarify","question":"Q?"}'))
  assert.deepEqual([fine.status, fine.hosts.length, fine.data.model], [200, 1, 'gpt-oss-120b'])
  const limit = await run(() => new Response('{}', { status: 429 }))
  assert.deepEqual([limit.status, limit.hosts.length, limit.data.model, limit.takes], [200, 2, 'gemini-flash-lite', 1])
  const down = await run(() => new Response('oops', { status: 500 }))
  assert.deepEqual([down.status, down.hosts.length], [200, 2])
  // A bad format answer is not retried on another model.
  const badFormat = await run(() => new Response(JSON.stringify({ error: { code: 'json_validate_failed' } }), { status: 400 }))
  assert.deepEqual([badFormat.status, badFormat.hosts.length], [502, 1])
  assert.equal(badFormat.data.reason, 'format_rejected')
  // Nor is a refused draft that Groq handed back: it goes to the browser's checks as Groq's answer.
  const handedOn = await run(() => new Response(JSON.stringify({ error: { code: 'json_validate_failed', failed_generation: '{"kind":"clarify","question":"Q?"}' } }), { status: 400 }))
  assert.deepEqual([handedOn.status, handedOn.hosts.length, handedOn.data.model, handedOn.data.formatRejected, handedOn.takes], [200, 1, 'gpt-oss-120b', true, 1])
  // The builder's correction after a format refusal stays with Groq whatever Groq answers.
  const marked = async (groqRes: () => Response) => {
    const hosts: string[] = []
    const counter = memCounter()
    const res = await handleCloudChat(req(body({ afterFormatRefusal: true })), both, {
      groq: { fetch: async (u: string) => (hosts.push(new URL(u).host), groqRes()), counter },
      google: { fetch: async (u: string) => (hosts.push(new URL(u).host), gOk('{"kind":"clarify","question":"G?"}')), counter },
    })
    return { status: res.status, hosts, data: await res.json() }
  }
  for (const groqRes of [() => new Response('{}', { status: 429 }), () => new Response('oops', { status: 500 }), () => new Response('{}', { status: 401 }), () => new Response(JSON.stringify({ error: { code: 'json_validate_failed' } }), { status: 400 })]) {
    const r = await marked(groqRes)
    assert.deepEqual([r.hosts, r.data.noBackup, r.status >= 400], [['api.groq.com'], true, true])
  }
  const markedFine = await marked(() => groqOk('{"kind":"clarify","question":"Q?"}'))
  assert.deepEqual([markedFine.status, markedFine.hosts.length, markedFine.data.model], [200, 1, 'gpt-oss-120b'])
  // The visitor's own daily limit is final.
  const counter = memCounter()
  const e = { ...both, DRIFT_CLOUD_PER_VISITOR_DAILY: '1' }
  let calls = 0
  const deps = { groq: { fetch: async () => (calls++, groqOk('{}')), counter }, google: { fetch: async () => (calls++, gOk('{}')), counter } }
  await handleCloudChat(req(), e, deps)
  const second = await handleCloudChat(req(), e, deps)
  assert.deepEqual([second.status, calls], [429, 1])
})

test('chain: Google alone when Groq is not set up', async () => {
  let host = ''
  const res = await handleCloudChat(req(body({ modelAlias: 'gemini-flash-lite' })), gEnv, { google: { fetch: async (u: string) => ((host = new URL(u).host), gOk('{}')), counter: memCounter() } })
  assert.equal(res.status, 200)
  assert.equal(host, 'generativelanguage.googleapis.com')
})
