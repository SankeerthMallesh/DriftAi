/**
 * The sign-in check as each real route file wires it. Every route must hand its read of Google's
 * keys to the platform's waitUntil, so the read still finishes if that visitor leaves.
 *
 * The route files use the one key list shared by the whole site, so the clock is moved on by more
 * than a minute between tests and each test signs with a key Google "has just started using".
 */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { after, before, describe, mock, test } from 'node:test'
// @ts-expect-error plain JS module without types
import { keyCache } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { SESSION_COOKIE, sessionVerifier } from '../../server/auth/session.js'
// @ts-expect-error plain JS module without types
import { freeCloudDeps } from '../../server/intelligence/freeCloudDeps.js'
// @ts-expect-error plain JS module without types
import { WORKERS_AI_CONSENT } from '../../server/intelligence/workersAi/handler.js'
import { CLOUD_CONSENT_VERSION } from '../../src/intelligence/cloudProvider.ts'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

type Json = Record<string, unknown>
const ORIGIN = 'https://drift.example'
const START = Date.parse('2026-12-24T12:00:00Z')

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const one = (sql: string, args: unknown[]) => {
    const s = db.prepare(sql)
    if (/^\s*SELECT/i.test(sql)) return { results: s.all(...(args as never[])) }
    s.run(...(args as never[]))
    return { results: [] }
  }
  const stmt = (sql: string, args: unknown[] = []): Json => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) as Json | undefined) ?? null,
    run: async () => one(sql, args),
    exec: () => one(sql, args),
  })
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Json[]) => {
      db.exec('BEGIN')
      try {
        const out = list.map(s => s.exec())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    all: (sql: string) => db.prepare(sql).all() as Json[],
    neurons: () => Number((db.prepare('SELECT COALESCE(SUM(neurons), 0) AS n FROM drift_ai_usage').get() as Json).n),
  }
}

/** Like Cloudflare's context: waitUntil only works when called on the context itself. */
function context(request: Request, env: Json) {
  return { held: [] as unknown[], waitUntil(p: unknown) { this.held.push(p) }, env, request }
}
/** A signed-in visitor whose token is signed by a brand-new key, plus the fake Google that knows it. */
async function visitor(kid: string) {
  const key = await makeKey(kid)
  return { g: fakeGoogle([key]), cookie: `${SESSION_COOKIE}=${await signToken(key, claimsAt(Date.now(), { sub: `user-${kid}` }))}` }
}
const aiEnv = () => ({
  DRIFT_WORKERS_AI_ENABLED: 'true', DRIFT_CLOUD_FREE_PLAN_VERIFIED: 'true', DRIFT_CLOUD_POLICY_EXPIRES_AT: '2099-01-01T00:00:00Z', GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: fakeD1(),
  AI: { run: async () => ({ response: 'Keep prices steady this week.', usage: { prompt_tokens: 900, completion_tokens: 200, total_tokens: 1100 } }) },
})

describe('sign-in: every route hands its key read to the platform', () => {
  const realFetch = globalThis.fetch
  before(() => mock.timers.enable({ apis: ['Date'], now: START }))
  after(() => { mock.timers.reset(); globalThis.fetch = realFetch })
  const nextMinute = () => mock.timers.tick(61_000)

  test('the check the AI routes share passes it on', async () => {
    const v = await visitor('wire-0')
    const held: unknown[] = []
    const verify = sessionVerifier({ GOOGLE_CLIENT_ID: CLIENT_ID }, v.g.fetch, { cache: keyCache(), waitUntil: (p: unknown) => { held.push(p) } })
    assert.deepEqual(await verify(new Request(`${ORIGIN}/x`, { headers: { cookie: v.cookie } })), { userId: 'user-wire-0' })
    assert.equal(held.length, 1)
  })
  test('free chat’s own settings pass it on', async () => {
    const v = await visitor('wire-1')
    const held: unknown[] = []
    const deps = freeCloudDeps({ GOOGLE_CLIENT_ID: CLIENT_ID }, v.g.fetch, { waitUntil: (p: unknown) => { held.push(p) } })
    assert.deepEqual(await deps.verifySession(new Request(`${ORIGIN}/x`, { headers: { cookie: v.cookie } })), { userId: 'user-wire-1' })
    assert.equal(v.g.calls, 1)
    assert.equal(held.length, 1)
  })
  test('/api/intelligence/free-chat', async () => {
    nextMinute()
    // @ts-expect-error plain JS module without types
    const mod = await import('../../functions/api/intelligence/free-chat.js')
    const v = await visitor('wire-2')
    globalThis.fetch = v.g.fetch
    const env = { DRIFT_FREE_CLOUD_ENABLED: 'true', DRIFT_CLOUD_FREE_PLAN_VERIFIED: 'true', DRIFT_CLOUD_POLICY_EXPIRES_AT: '2099-01-01T00:00:00Z', DRIFT_APPROVED_FREE_MODEL: 'llama-3.3-70b', DRIFT_MAX_AI_SPEND: '0', GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: fakeD1(), AI: { run: async () => ({ response: '{"kind":"clarify","question":"Which city?"}' }) } }
    const ctx = context(new Request(`${ORIGIN}/api/intelligence/free-chat`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-drift-request': 'intelligence', cookie: v.cookie }, body: JSON.stringify({ requestId: 'req_12345678', task: 'site', modelAlias: 'llama-3.3-70b', consentVersion: CLOUD_CONSENT_VERSION, messages: [{ role: 'user', content: 'A site for my bakery' }] }) }), env)
    const res: Response = await mod.onRequestPost(ctx)
    assert.equal(res.status, 200)
    assert.equal(v.g.calls, 1)
    assert.equal(ctx.held.length, 1)
  })
  test('/api/intelligence/ai, status', async () => {
    nextMinute()
    // @ts-expect-error plain JS module without types
    const mod = await import('../../functions/api/intelligence/ai.js')
    const v = await visitor('wire-3')
    globalThis.fetch = v.g.fetch
    const ctx = context(new Request(`${ORIGIN}/api/intelligence/ai`, { headers: { cookie: v.cookie } }), aiEnv())
    const res: Response = await mod.onRequestGet(ctx)
    const data = await res.json() as Json
    assert.equal(data.ready, true)
    assert.equal(data.signedIn, true)
    assert.equal(v.g.calls, 1)
    assert.equal(ctx.held.length, 1)
  })
  test('/api/intelligence/ai, a question', async () => {
    nextMinute()
    // @ts-expect-error plain JS module without types
    const mod = await import('../../functions/api/intelligence/ai.js')
    const v = await visitor('wire-4')
    globalThis.fetch = v.g.fetch
    const ctx = context(new Request(`${ORIGIN}/api/intelligence/ai`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-drift-request': 'intelligence', cookie: v.cookie }, body: JSON.stringify({ requestId: 'req_00000001', task: 'advisor', advisor: 'auto', model: 'auto', difficulty: 'auto', consentVersion: WORKERS_AI_CONSENT, maxCredits: 1000, messages: [{ role: 'user', content: 'How do I raise my profit margin?' }] }) }), aiEnv())
    const res: Response = await mod.onRequestPost(ctx)
    assert.equal(res.status, 200)
    assert.equal(v.g.calls, 1)
    assert.ok(ctx.held.length >= 1, 'the route passes the platform hook on (the answer’s bookkeeping uses it too)')
  })
})
