/**
 * Free cloud route wiring (owner decision 2026-12-20): the D1 daily ledger runs its real SQL
 * against SQLite (node:sqlite) behind a small D1-shaped adapter; the Workers AI binding is mocked,
 * and the sign-in check runs for real against a throwaway key and a fake copy of Google's key page.
 * No real Cloudflare or Google request is made.
 */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { describe, test } from 'node:test'
import { approvedForTurn, CLOUD_CONSENT_VERSION, CloudProvider, fetchCloudStatus } from '../../src/intelligence/cloudProvider.ts'
import { builderTurnSchema } from '../../src/intelligence/site/schema.ts'
// @ts-expect-error plain JS module without types
import { APPROVED_FREE_MODELS, capabilities, handleFreeChat, neuronsForModel } from '../../server/intelligence/freeChat.js'
// @ts-expect-error plain JS module without types
import { d1Limiter, freeCloudDeps, limits, sessionVerifier } from '../../server/intelligence/freeCloudDeps.js'
// @ts-expect-error plain JS module without types
import { GOOGLE_KEYS_URL, keyCache } from '../../server/auth/googleIdToken.js'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

const signKey = await makeKey()
/** A real signed sign-in for "user-1", valid for the next hour. */
const SESSION = `__Host-drift-session=${await signToken(signKey, claimsAt(Date.now(), { sub: 'user-1' }))}`

/** Minimal D1 surface (prepare/bind/first/run, batch) over a real SQLite database. */
function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) as Record<string, unknown> | undefined) ?? null,
    run: async () => db.prepare(sql).run(...(args as never[])),
    _exec: () => db.prepare(sql).run(...(args as never[])),
  })
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: { _exec: () => unknown }[]) => list.map(s => s._exec()),
    rows: () => db.prepare('SELECT * FROM drift_ai_usage').all() as { day: string; user_hash: string; neurons: number }[],
  }
}

const FUTURE = '2099-01-01T00:00:00Z'
const readyEnv = (extra: Record<string, unknown> = {}, run: (...a: unknown[]) => Promise<unknown> = async () => ({ response: '{"kind":"clarify","question":"Which city?"}' })) => ({
  DRIFT_FREE_CLOUD_ENABLED: 'true', DRIFT_CLOUD_FREE_PLAN_VERIFIED: 'true', DRIFT_CLOUD_POLICY_EXPIRES_AT: FUTURE, DRIFT_APPROVED_FREE_MODEL: 'llama-3.3-70b', DRIFT_MAX_AI_SPEND: '0',
  GOOGLE_CLIENT_ID: CLIENT_ID, AI: { run }, ...extra,
})
const req = (body: Record<string, unknown> = {}, cookie = SESSION) =>
  new Request('https://drift.example/api/intelligence/free-chat', {
    method: 'POST',
    headers: { origin: 'https://drift.example', 'content-type': 'application/json', 'x-drift-request': 'intelligence', cookie },
    body: JSON.stringify({ requestId: 'req_12345678', task: 'site', modelAlias: 'llama-3.3-70b', consentVersion: CLOUD_CONSENT_VERSION, messages: [{ role: 'user', content: 'A site for my bakery' }], ...body }),
  })
/** Google's key page, faked. The site reads it to check the session cookie's signature. */
const googleOk = () => fakeGoogle([signKey]).fetch

describe('free cloud: cost estimate', () => {
  test('uses the reviewed per-model rates and rounds up', () => {
    const m = APPROVED_FREE_MODELS['llama-3.3-70b']
    // 1,000 in × 26,668/M + 1,536 out × 204,805/M = 26.668 + 314.58… → 342
    assert.equal(neuronsForModel(m, 1000, 1536), 342)
    assert.throws(() => neuronsForModel('@cf/unknown', 10, 10))
    for (const entry of Object.values(APPROVED_FREE_MODELS) as { id: string }[]) assert.match(entry.id, /^@cf\//)
  })
})

describe('free cloud: D1 daily ledger', () => {
  test('per-user and global caps hold, and a new UTC day starts fresh', async () => {
    const db = fakeD1()
    let now = new Date('2026-12-20T10:00:00Z')
    const lim = d1Limiter(db, { globalCap: 1000, userCap: 400 }, () => now)
    assert.equal((await lim.reserve({ userId: 'a', neurons: 300 })).ok, true)
    assert.equal((await lim.reserve({ userId: 'a', neurons: 150 })).ok, false, 'user cap 400')
    assert.equal((await lim.reserve({ userId: 'b', neurons: 400 })).ok, true)
    assert.equal((await lim.reserve({ userId: 'c', neurons: 300 })).ok, true)
    assert.equal((await lim.reserve({ userId: 'd', neurons: 1 })).ok, false, 'global cap 1000 reached')
    assert.equal(await lim.remaining('a'), 0)
    assert.ok(db.rows().every(r => /^[0-9a-f]{64}$/.test(r.user_hash)), 'user ids are stored hashed')
    now = new Date('2026-12-21T00:00:01Z')
    assert.equal((await lim.reserve({ userId: 'd', neurons: 1 })).ok, true)
    assert.equal(db.rows().length, 1, 'yesterday’s rows are cleared')
  })
  test('many concurrent requests never go over the cap', async () => {
    const db = fakeD1()
    const lim = d1Limiter(db, { globalCap: 1000, userCap: 1000 })
    const results = await Promise.all(Array.from({ length: 40 }, (_, n) => lim.reserve({ userId: `u${n % 5}`, neurons: 70 })))
    assert.equal(results.filter(r => r.ok).length, 14)
    assert.ok(db.rows().reduce((n, r) => n + r.neurons, 0) <= 1000)
  })
  test('release removes an unused reservation; oversize requests are refused', async () => {
    const db = fakeD1()
    const lim = d1Limiter(db, { globalCap: 500, userCap: 300 })
    const r = await lim.reserve({ userId: 'a', neurons: 300 })
    await r.release()
    assert.equal((await lim.reserve({ userId: 'a', neurons: 300 })).ok, true)
    assert.equal((await lim.reserve({ userId: 'z', neurons: 301 })).ok, false)
  })
  test('caps from the environment can never exceed the free allocation', () => {
    assert.deepEqual(limits({}), { globalCap: 9000, userCap: 1500 })
    assert.deepEqual(limits({ DRIFT_CLOUD_DAILY_NEURONS: '50000', DRIFT_CLOUD_USER_DAILY_NEURONS: '99999' }), { globalCap: 9500, userCap: 9500 })
    assert.deepEqual(limits({ DRIFT_CLOUD_DAILY_NEURONS: 'lots', DRIFT_CLOUD_USER_DAILY_NEURONS: '-1' }), { globalCap: 9000, userCap: 1500 })
  })
})

describe('free cloud: sign-in check', () => {
  test('only a well-formed session cookie whose Google signature checks out counts', async () => {
    const g = fakeGoogle([signKey])
    const verify = sessionVerifier(readyEnv(), g.fetch, { cache: keyCache() })
    assert.deepEqual(await verify(req()), { userId: 'user-1' })
    assert.deepEqual(g.urls, [GOOGLE_KEYS_URL], 'the only request is for Google\u2019s public keys')
    assert.equal(await verify(req({}, '')), null, 'no cookie')
    assert.equal(await verify(req({}, '__Host-drift-session=not a token')), null)
    assert.equal(await verify(req({}, '__Host-drift-session=aaa.bbb.ccc')), null, 'token-shaped junk')
    const stranger = await makeKey()
    assert.equal(await verify(req({}, `__Host-drift-session=${await signToken(stranger, claimsAt(Date.now(), { sub: 'user-1' }))}`)), null, 'signed by someone else')
    assert.equal(g.calls, 1, 'junk and forgeries never cause another request')
  })
  test('with no client ID set, the route is off: sign-in can\u2019t be checked', async () => {
    const env = readyEnv({ DRIFT_USAGE_DB: fakeD1(), GOOGLE_CLIENT_ID: undefined })
    const deps = freeCloudDeps(env, googleOk())
    const res = await handleFreeChat(req(), env, deps)
    assert.equal(res.status, 503)
    assert.equal((await res.json() as { error: string }).error, 'not_configured')
    assert.ok(capabilities(env, deps).freeCloud.reasons.includes('no_verified_session'))
    const set = readyEnv({ DRIFT_USAGE_DB: fakeD1() })
    assert.ok(!capabilities(set, freeCloudDeps(set, googleOk())).freeCloud.reasons.includes('no_verified_session'))
  })
  test('if Google\u2019s keys can\u2019t be read, the answer is "can\u2019t check", not "sign in first"', async () => {
    let calls = 0
    const env = readyEnv({ DRIFT_USAGE_DB: fakeD1() }, async () => { calls++; return { response: 'x' } })
    const down = fakeGoogle([signKey])
    down.status = 503
    // Its own key ID, so the keys this file already loaded can't answer for it.
    const other = await makeKey('key-outage')
    const cookie = `__Host-drift-session=${await signToken(other, claimsAt(Date.now(), { sub: 'user-1' }))}`
    const res = await handleFreeChat(req({}, cookie), env, { ...freeCloudDeps(env), verifySession: sessionVerifier(env, down.fetch, { cache: keyCache() }) })
    assert.equal(res.status, 503)
    assert.equal((await res.json() as { error: string }).error, 'sign_in_check_failed')
    assert.equal(calls, 0)
    assert.equal((await handleFreeChat(req({}, ''), env, freeCloudDeps(env, googleOk()))).status, 403, 'no cookie is still a plain "sign in first"')
  })
})

describe('free cloud: route with real deps', () => {
  test('without the D1 binding the route stays off and the model is never called', async () => {
    let calls = 0
    const env = readyEnv({}, async () => { calls++; return { response: 'x' } })
    const deps = freeCloudDeps(env, googleOk())
    const res = await handleFreeChat(req(), env, deps)
    assert.equal(res.status, 503)
    assert.equal(calls, 0)
    assert.ok(capabilities(env, deps).freeCloud.reasons.includes('no_verified_atomic_limiter'))
  })
  test('a configured site turn uses the real site prompt, JSON Mode, the cap, and charges the ledger', async () => {
    const db = fakeD1()
    let seen: { model: string; input: { max_tokens: number; messages: { role: string; content: string }[]; response_format?: { type: string; json_schema: unknown } } } | null = null
    const env = readyEnv({ DRIFT_USAGE_DB: db }, async (model, input) => { seen = { model: model as string, input: input as never }; return { response: { kind: 'clarify', question: 'Which city?' } } })
    const res = await handleFreeChat(req({ hasSite: false, maxOutputTokens: 1536 }), env, freeCloudDeps(env, googleOk()))
    assert.equal(res.status, 200)
    const data = await res.json() as { text: string; origin: string }
    assert.deepEqual(JSON.parse(data.text), { kind: 'clarify', question: 'Which city?' }, 'object responses come back as JSON text')
    assert.equal(data.origin, 'free_cloud_ai')
    assert.equal(seen!.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    assert.equal(seen!.input.max_tokens, 1536)
    assert.match(seen!.input.messages[0].content, /original private static website drafts/)
    assert.deepEqual(seen!.input.response_format, { type: 'json_schema', json_schema: JSON.parse(builderTurnSchema(false)) })
    assert.equal(db.rows().length, 1)
    assert.ok(db.rows()[0].neurons >= 315, 'the pessimistic estimate covers 1,536 output tokens')
    assert.equal(capabilities(env, freeCloudDeps(env, googleOk())).freeCloud.modelAlias, 'llama-3.3-70b')
  })
  test('no JSON Mode for a model the docs don’t list for it; output is capped per task', async () => {
    let input: { max_tokens: number; response_format?: unknown } | null = null
    const env = readyEnv({ DRIFT_USAGE_DB: fakeD1(), DRIFT_APPROVED_FREE_MODEL: 'gemma-4-26b' }, async (_m, i) => { input = i as never; return { response: 'ok' } })
    const res = await handleFreeChat(req({ modelAlias: 'gemma-4-26b', hasSite: true, maxOutputTokens: 99999 }), env, freeCloudDeps(env, googleOk()))
    assert.equal(res.status, 200)
    assert.equal(input!.response_format, undefined)
    assert.equal(input!.max_tokens, 1536)
  })
  test('signed out → 403; daily limit → 429; the model is not called', async () => {
    let calls = 0
    const env = readyEnv({ DRIFT_USAGE_DB: fakeD1(), DRIFT_CLOUD_USER_DAILY_NEURONS: '300' }, async () => { calls++; return { response: 'ok' } })
    assert.equal((await handleFreeChat(req({}, ''), env, freeCloudDeps(env, googleOk()))).status, 403)
    assert.equal((await handleFreeChat(req({ maxOutputTokens: 1536 }), env, freeCloudDeps(env, googleOk()))).status, 429, 'a full site draft (~400 neurons) is over a 300 cap')
    assert.equal(calls, 0)
  })
})

describe('free cloud: browser side', () => {
  test('capabilities are read defensively', async () => {
    const ok = (async () => new Response(JSON.stringify({ freeCloud: { ready: true, modelAlias: 'llama-3.3-70b' } }))) as unknown as typeof fetch
    assert.deepEqual(await fetchCloudStatus(ok), { ready: true, modelAlias: 'llama-3.3-70b', provider: 'cloudflare', fallback: null })
    const groq = (async () => new Response(JSON.stringify({ freeCloud: { ready: true, provider: 'groq', modelAlias: 'gpt-oss-120b' } }))) as unknown as typeof fetch
    assert.deepEqual(await fetchCloudStatus(groq), { ready: true, modelAlias: 'gpt-oss-120b', provider: 'groq', fallback: null })
    const off = (async () => new Response(JSON.stringify({ freeCloud: { ready: false, reasons: ['kill_switch_off'] } }))) as unknown as typeof fetch
    assert.deepEqual(await fetchCloudStatus(off), { ready: false, modelAlias: null, provider: null, fallback: null })
    assert.deepEqual(await fetchCloudStatus((async () => { throw new Error('offline') }) as unknown as typeof fetch), { ready: false, modelAlias: null, provider: null, fallback: null })
  })
  test('a turn sent with the cloud option on approves each call for exactly its text, and says which grammar', async () => {
    const bodies: Record<string, unknown>[] = []
    const fake = (async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true, text: '{"kind":"clarify","question":"Which city?"}' })) }) as unknown as typeof fetch
    const cloud = new CloudProvider({ enabled: true, localAi: true, freeCloudDisplay: true }, fake)
    const p = approvedForTurn(cloud)
    for (const hasSite of [false, true]) {
      const events = []
      for await (const ev of p.generate({ runId: 'run_abcdefgh', task: 'site', modelId: 'llama-3.3-70b', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'bakery' }], maxOutputTokens: 1536, deadlineMs: 1000, jsonMode: true, jsonSchema: builderTurnSchema(hasSite) }, new AbortController().signal)) events.push(ev.kind)
      assert.deepEqual(events, ['complete'])
    }
    assert.equal(bodies[0].hasSite, false)
    assert.equal(bodies[1].hasSite, true)
    assert.equal(bodies[0].maxOutputTokens, 1536)
    assert.deepEqual(bodies[0].messages, [{ role: 'user', content: 'bakery' }], 'the client’s system prompt is not sent')
    // The bare provider still refuses without an approval.
    const kinds = []
    for await (const ev of cloud.generate({ runId: 'run_abcdefgh', task: 'site', modelId: 'x', messages: [{ role: 'user', content: 'hi' }], maxOutputTokens: 10, deadlineMs: 1000 }, new AbortController().signal)) kinds.push(ev.kind)
    assert.deepEqual(kinds, ['error'])
    assert.equal(bodies.length, 2)
  })
})
