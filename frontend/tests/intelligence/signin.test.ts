/**
 * Sign-in checked on Cloudflare (server/auth). Tokens are signed here with a throwaway RSA key and
 * checked against a fake copy of Google's key page: the real signature check runs, and no request
 * leaves the machine.
 */
import assert from 'node:assert/strict'
import { describe, mock, test } from 'node:test'
// @ts-expect-error plain JS module without types
import { GOOGLE_KEYS_URL, googleClientId, keyCache, verifyGoogleIdToken } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { handleAuthSession, readSessionToken, SESSION_COOKIE, sessionVerifier } from '../../server/auth/session.js'
import { b64u, claimsAt, CLIENT_ID, fakeGoogle, makeKey, OTHER_CLIENT_ID, REAL_GOOGLE_KEYS_URL, signToken, SUB } from './signinHelpers.ts'

type Json = Record<string, unknown>
const T0 = Date.parse('2026-12-24T12:00:00Z')
const key = await makeKey('key-1')
const attacker = await makeKey('key-1') // same key ID, different key
const next = await makeKey('key-2')

/** One check with its own clock, key cache and fake Google. */
function setup(keys = [key], opts: { status?: number; maxAge?: number } = {}) {
  const g = fakeGoogle(keys, opts)
  const s = { g, at: T0, cache: keyCache() }
  const check = (token: unknown, clientId: unknown = CLIENT_ID, waitUntil?: (p: Promise<unknown>) => void) => verifyGoogleIdToken(token, { clientId, fetchImpl: g.fetch, now: () => s.at, cache: s.cache, waitUntil }) as Promise<Json>
  return Object.assign(s, { check })
}
const good = (extra: Json = {}, header: Json = {}, k = key) => signToken(k, claimsAt(T0, extra), header)

describe('sign-in: a real Google token for this site', () => {
  test('is accepted, with the person’s Google ID as the account ID', async () => {
    const s = setup()
    const r = await s.check(await good())
    assert.deepEqual(r, { ok: true, expiresAt: Math.floor(T0 / 1000) + 3590, user: { id: SUB, email: 'pat@example.com', name: 'Pat Example', picture: 'https://example.com/pat.png' } })
    assert.equal(GOOGLE_KEYS_URL, 'https://www.googleapis.com/oauth2/v3/certs')
    assert.deepEqual(s.g.urls, [REAL_GOOGLE_KEYS_URL], 'only Google’s public key page is read')
    assert.ok(s.g.signals[0] instanceof AbortSignal, 'the read has a time limit')
  })
  test('both of Google’s issuer names are accepted; missing name and picture have fallbacks', async () => {
    const s = setup()
    const r = await s.check(await good({ iss: 'accounts.google.com', name: undefined, picture: undefined }))
    assert.equal(r.ok, true)
    assert.deepEqual((r.user as Json), { id: SUB, email: 'pat@example.com', name: 'pat@example.com', picture: '' })
    const bare = await s.check(await good({ email: undefined, name: undefined }))
    assert.equal((bare.user as Json).name, 'Google User')
  })
  test('Google’s keys are read once and reused', async () => {
    const s = setup()
    for (let i = 0; i < 5; i++) assert.equal((await s.check(await good())).ok, true)
    assert.equal(s.g.calls, 1)
  })
  test('a token issued a few seconds in the future (clock drift) is accepted', async () => {
    const s = setup()
    const sec = Math.floor(T0 / 1000)
    assert.equal((await s.check(await good({ iat: sec + 30, nbf: sec + 30 }))).ok, true)
  })
  test('a token with no "authorized party" at all is still accepted', async () => {
    const s = setup()
    assert.equal((await s.check(await good({ azp: undefined }))).ok, true)
  })
})

describe('sign-in: what is refused', () => {
  const sec = Math.floor(T0 / 1000)
  const cases: [string, () => Promise<string>][] = [
    ['a token for another site', () => good({ aud: OTHER_CLIENT_ID })],
    ['a token for several sites, including this one', () => good({ aud: [CLIENT_ID, OTHER_CLIENT_ID] })],
    ['a token for this site only as "authorized party"', () => good({ aud: OTHER_CLIENT_ID, azp: CLIENT_ID })],
    ['a Google token for this site that some other party asked for', () => good({ azp: OTHER_CLIENT_ID })],
    ['a Google token for this site minted by a service account', () => good({ azp: '104442211223344556677', sub: '104442211223344556677', email: 'bot@some-project.iam.gserviceaccount.com' })],
    ['a token with no audience', () => good({ aud: undefined })],
    ['a token from another issuer', () => good({ iss: 'https://accounts.example.com' })],
    ['a look-alike issuer', () => good({ iss: 'https://accounts.google.com.evil.example' })],
    ['an expired token', () => good({ iat: sec - 7200, exp: sec - 3600 })],
    ['a token that expires this very second', () => good({ exp: sec })],
    ['a token issued well in the future', () => good({ iat: sec + 600, exp: sec + 4200 })],
    ['a token not valid yet', () => good({ nbf: sec + 600 })],
    ['a token that claims to last a year', () => good({ exp: sec + 365 * 86400 })],
    ['a token that expires before it was issued', () => good({ iat: sec + 50, exp: sec + 40 })],
    ['a token that expires the second it was issued', () => good({ iat: sec + 40, exp: sec + 40 })],
    ['a token whose not-before time is text', () => good({ nbf: 'soon' })],
    ['a token with no expiry', () => good({ exp: undefined })],
    ['a token whose expiry is text', () => good({ exp: String(sec + 3590) })],
    ['a token with no issue time', () => good({ iat: undefined })],
    ['a token with no account ID', () => good({ sub: undefined })],
    ['a token with an empty account ID', () => good({ sub: '' })],
    ['a token whose account ID is a number', () => good({ sub: 42 })],
    ['a token whose account ID has spaces around it', () => good({ sub: ` ${SUB} ` })],
    ['a token with a non-JWT type', () => good({}, { typ: 'at+jwt' })],
    ['a token that demands unknown extensions', () => good({}, { crit: ['exp'] })],
    ['a token with no key ID', () => good({}, { kid: undefined })],
    ['a token signed with RS384', () => good({}, { alg: 'RS384' })],
    ['a token signed by someone else’s key under Google’s key ID', () => good({}, {}, attacker)],
  ]
  for (const [name, make] of cases) {
    test(name, async () => {
      const s = setup()
      assert.deepEqual(await s.check(await make()), { ok: false, reason: 'invalid' })
    })
  }

  test('a token changed after signing', async () => {
    const s = setup()
    const [h, , sig] = (await good()).split('.')
    const forged = `${h}.${b64u(JSON.stringify(claimsAt(T0, { sub: '999', email: 'boss@example.com' })))}.${sig}`
    assert.deepEqual(await s.check(forged), { ok: false, reason: 'invalid' })
    const [h2, p2, sig2] = (await good()).split('.')
    assert.deepEqual(await s.check(`${h2}.${p2}.${sig2.slice(0, -4)}AAAA`), { ok: false, reason: 'invalid' }, 'a damaged signature')
  })
  test('an unsigned token ("alg: none")', async () => {
    const s = setup()
    const body = b64u(JSON.stringify(claimsAt(T0)))
    for (const alg of ['none', 'None', 'NONE']) {
      const h = b64u(JSON.stringify({ alg, kid: 'key-1', typ: 'JWT' }))
      assert.deepEqual(await s.check(`${h}.${body}.x`), { ok: false, reason: 'invalid' })
    }
    assert.equal(s.g.calls, 0)
  })
  test('a token signed with the public key as a shared secret (HS256)', async () => {
    const s = setup()
    const h = b64u(JSON.stringify({ alg: 'HS256', kid: 'key-1', typ: 'JWT' }))
    const p = b64u(JSON.stringify(claimsAt(T0)))
    const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(JSON.stringify(key.jwk)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = b64u(new Uint8Array(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(`${h}.${p}`))))
    assert.deepEqual(await s.check(`${h}.${p}.${sig}`), { ok: false, reason: 'invalid' })
  })
  test('things that are not tokens at all', async () => {
    const s = setup()
    const body = b64u(JSON.stringify(claimsAt(T0)))
    const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'key-1', typ: 'JWT' }))
    const junk: unknown[] = ['', 'aaa.bbb.ccc', 'a.b', 'a.b.c.d', 'a b.c.d', `${head}.${b64u('[1,2]')}.sig`, `${head}.${b64u('"text"')}.sig`, `${head}.${b64u('null')}.sig`, `${b64u('[]')}.${body}.sig`, `${head}.!!!.sig`, null, undefined, 42, {}, `${head}.${body}.${'A'.repeat(4000)}`]
    for (const t of junk) assert.deepEqual(await s.check(t), { ok: false, reason: 'invalid' })
    assert.equal(s.g.calls, 0, 'junk never causes a request to Google')
  })
  test('a wrong audience or expired token is refused without asking Google for keys', async () => {
    const s = setup()
    await s.check(await good({ aud: OTHER_CLIENT_ID }))
    await s.check(await good({ iat: sec - 7200, exp: sec - 3600 }))
    assert.equal(s.g.calls, 0)
  })
  test('a real token stops working the second it expires', async () => {
    const s = setup()
    const token = await good()
    s.at = T0 + 3589_000
    assert.equal((await s.check(token)).ok, true)
    s.at = T0 + 3590_000
    assert.deepEqual(await s.check(token), { ok: false, reason: 'invalid' })
  })
})

describe('sign-in: Google’s keys', () => {
  test('an unknown key ID is refused, and Google is not asked again for a minute', async () => {
    const s = setup()
    assert.equal((await s.check(await good())).ok, true)
    const stranger = await good({}, {}, next)
    for (let i = 0; i < 10; i++) assert.deepEqual(await s.check(stranger), { ok: false, reason: 'invalid' })
    assert.equal(s.g.calls, 1)
    s.at += 59_000
    assert.deepEqual(await s.check(stranger), { ok: false, reason: 'invalid' })
    assert.equal(s.g.calls, 1, 'still inside the minute')
    s.at += 2_000
    assert.deepEqual(await s.check(stranger), { ok: false, reason: 'invalid' })
    assert.equal(s.g.calls, 2, 'one more look after a minute')
    for (let i = 0; i < 10; i++) await s.check(stranger)
    assert.equal(s.g.calls, 2)
  })
  test('when Google changes keys, the new key is picked up and the old one stops working', async () => {
    const s = setup([key])
    assert.equal((await s.check(await good())).ok, true)
    s.g.keys = [next]
    s.at += 61_000
    assert.equal((await s.check(await signToken(next, claimsAt(s.at)))).ok, true)
    assert.deepEqual(await s.check(await signToken(key, claimsAt(s.at))), { ok: false, reason: 'invalid' })
  })
  test('keys are read again after the time Google says they last', async () => {
    const s = setup([key], { maxAge: 600 })
    await s.check(await good())
    s.at += 599_000
    await s.check(await signToken(key, claimsAt(s.at)))
    assert.equal(s.g.calls, 1)
    s.at += 2_000
    assert.equal((await s.check(await signToken(key, claimsAt(s.at)))).ok, true)
    assert.equal(s.g.calls, 2)
  })
  test('if the keys can’t be read, nobody is signed in and the answer is "can’t check"', async () => {
    for (const breakIt of [(g: ReturnType<typeof fakeGoogle>) => { g.status = 500 }, (g: ReturnType<typeof fakeGoogle>) => { g.status = 404 }, (g: ReturnType<typeof fakeGoogle>) => { g.throws = true }, (g: ReturnType<typeof fakeGoogle>) => { g.body = '<html>oops</html>' }, (g: ReturnType<typeof fakeGoogle>) => { g.body = '{"keys":[]}' }, (g: ReturnType<typeof fakeGoogle>) => { g.body = '{"keys":"none"}' }]) {
      const s = setup()
      breakIt(s.g)
      assert.deepEqual(await s.check(await good()), { ok: false, reason: 'unavailable' })
    }
  })
  test('after a failed read it waits ten seconds before trying again, then recovers', async () => {
    const s = setup()
    s.g.status = 503
    const token = await good()
    assert.equal((await s.check(token)).reason, 'unavailable')
    assert.equal((await s.check(token)).reason, 'unavailable')
    assert.equal(s.g.calls, 1)
    s.g.status = 200
    s.at += 11_000
    assert.equal((await s.check(token)).ok, true)
    assert.equal(s.g.calls, 2)
  })
  test('many checks at once all succeed, with only a few reads of the keys', async () => {
    const s = setup()
    const token = await good()
    const all = await Promise.all(Array.from({ length: 6 }, () => s.check(token)))
    assert.ok(all.every(r => r.ok === true))
    assert.ok(s.g.calls >= 1 && s.g.calls <= 6)
    for (let i = 0; i < 20; i++) assert.equal((await s.check(token)).ok, true)
    assert.ok(s.g.calls <= 6, 'once the keys are in, nobody reads them again')
  })
  test('a flood of first-time checks can start only a handful of reads', { timeout: 10_000 }, async () => {
    const s = setup()
    const token = await good()
    s.g.hang = true
    const stuck = Array.from({ length: 30 }, () => s.check(token))
    const settled = await Promise.race([Promise.all(stuck.slice(8)), new Promise(r => setTimeout(() => r('timeout'), 3000))])
    assert.notEqual(settled, 'timeout', 'checks past the limit give up after a short wait')
    assert.ok((settled as Json[]).every(r => r.reason === 'unavailable'))
    assert.equal(s.g.calls, 8)
  })
  test('past that limit, a check waits a moment for someone else’s read to land', async () => {
    const s = setup()
    const token = await good()
    s.g.delayMs = 150
    const all = await Promise.all(Array.from({ length: 20 }, () => s.check(token)))
    assert.ok(all.every(r => r.ok === true), 'all twenty are answered')
    assert.equal(s.g.calls, 8)
    // If those reads fail, the ones waiting are told "can't check" without starting more.
    const t = setup()
    t.g.delayMs = 150
    t.g.status = 500
    const failed = await Promise.all(Array.from({ length: 20 }, () => t.check(token)))
    assert.ok(failed.every(r => r.reason === 'unavailable'))
    assert.equal(t.g.calls, 8)
  })
  test('one failed read out of several doesn’t spoil the rest', async () => {
    const token = await good()
    // `failAfter` is how long the one bad read takes to fail; the good ones take 100 ms.
    const burst = async (failAfter: number) => {
      const s = setup()
      let n = 0
      const flaky = (async (url: unknown, init?: unknown) => {
        if (++n === 1) { await new Promise(done => setTimeout(done, failAfter)); throw new Error('one bad connection') }
        await new Promise(done => setTimeout(done, 100))
        return (s.g.fetch as unknown as (u: unknown, i?: unknown) => Promise<Response>)(url, init)
      }) as unknown as typeof fetch
      const all = await Promise.all(Array.from({ length: 20 }, () => verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchImpl: flaky, now: () => s.at, cache: s.cache }) as Promise<Json>))
      return { ok: all.filter(r => r.ok === true).length, cant: all.filter(r => r.reason === 'unavailable').length, reads: n }
    }
    assert.deepEqual(await burst(250), { ok: 20, cant: 0, reads: 8 }, 'a read that fails late is answered from someone else’s')
    assert.deepEqual(await burst(10), { ok: 19, cant: 1, reads: 8 }, 'a read that fails early costs only its own visitor a retry; those waiting still get in')
  })
  test('each read is handed to the platform so it finishes even if its visitor leaves', async () => {
    const s = setup()
    const held: Promise<unknown>[] = []
    const hold = (p: Promise<unknown>) => { held.push(p) }
    assert.equal((await s.check(await good(), CLIENT_ID, hold)).ok, true)
    assert.equal(held.length, 1)
    assert.equal((await s.check(await good(), CLIENT_ID, hold)).ok, true)
    assert.equal(held.length, 1, 'no read, nothing to hold')
    // A failed read is held too, and what the platform holds never rejects.
    const t = setup()
    t.g.status = 500
    assert.equal((await t.check(await good(), CLIENT_ID, hold)).reason, 'unavailable')
    assert.equal(held.length, 2)
    await Promise.all(held)
    // A platform hook that throws doesn't break the check.
    const u = setup()
    assert.equal((await u.check(await good(), CLIENT_ID, () => { throw new Error('no waitUntil here') })).ok, true)
  })
  test('a read that never finishes (its visitor left) doesn’t block anyone else', { timeout: 10_000 }, async () => {
    const s = setup()
    const token = await good()
    s.g.hang = true
    void s.check(token) // abandoned: never answers
    s.g.hang = false
    assert.equal((await s.check(token)).ok, true, 'the next visitor reads the keys themselves')
    assert.equal((await s.check(token)).ok, true)
    assert.equal(s.g.calls, 2)
    // Even a pile of abandoned reads clears by itself a few seconds later.
    const t = setup()
    t.g.hang = true
    for (let i = 0; i < 8; i++) void t.check(token)
    assert.equal((await t.check(token)).reason, 'unavailable')
    t.g.hang = false
    t.at += 7_000
    assert.equal((await t.check(await signToken(key, claimsAt(t.at)))).ok, true)
  })
  test('keys past their time are never used, even when Google can’t be reached', async () => {
    const s = setup([key], { maxAge: 600 })
    assert.equal((await s.check(await good())).ok, true)
    s.at += 601_000
    s.g.status = 500
    const fresh = await signToken(key, claimsAt(s.at))
    assert.deepEqual(await s.check(fresh), { ok: false, reason: 'unavailable' })
    const res: Response = await handleAuthSession(new Request('https://drift.example/api/auth-session', { headers: { cookie: `${SESSION_COOKIE}=${fresh}` } }), { GOOGLE_CLIENT_ID: CLIENT_ID }, { fetch: s.g.fetch, now: () => s.at + 11_000, cache: s.cache })
    assert.equal(res.status, 503)
    assert.equal(res.headers.get('set-cookie'), null)
    await assert.rejects(sessionVerifier({ GOOGLE_CLIENT_ID: CLIENT_ID }, s.g.fetch, { now: () => s.at + 22_000, cache: s.cache })(new Request('https://drift.example/x', { headers: { cookie: `${SESSION_COOKIE}=${fresh}` } })), /unavailable/)
  })
  test('a broken clock means "can’t check", never "signed in"', async () => {
    const s = setup()
    const sec = Math.floor(T0 / 1000)
    const old = await good({ iat: sec - 864000, exp: sec - 860400 })
    for (const clock of [() => NaN, () => Infinity, () => 'now' as unknown as number, () => undefined as unknown as number]) {
      assert.deepEqual(await verifyGoogleIdToken(old, { clientId: CLIENT_ID, fetchImpl: s.g.fetch, now: clock, cache: s.cache }), { ok: false, reason: 'unavailable' })
      assert.deepEqual(await verifyGoogleIdToken(await good(), { clientId: CLIENT_ID, fetchImpl: s.g.fetch, now: clock, cache: s.cache }), { ok: false, reason: 'unavailable' })
    }
    assert.equal(s.g.calls, 0)
  })
  test('how long keys are kept: at least 5 minutes, at most a day, an hour if Google doesn’t say', async () => {
    const zero = setup([key], { maxAge: 0 })
    await zero.check(await good())
    zero.at += 301_000
    await zero.check(await signToken(key, claimsAt(zero.at)))
    assert.equal(zero.g.calls, 2, '"don’t keep this" from Google means the shortest time, not an hour')
    const short = setup([key], { maxAge: 1 })
    await short.check(await good())
    short.at += 299_000
    await short.check(await signToken(key, claimsAt(short.at)))
    assert.equal(short.g.calls, 1)
    short.at += 2_000
    await short.check(await signToken(key, claimsAt(short.at)))
    assert.equal(short.g.calls, 2)
    const long = setup([key], { maxAge: 10 * 86400 })
    await long.check(await good())
    long.at += 86_399_000
    await long.check(await signToken(key, claimsAt(long.at)))
    assert.equal(long.g.calls, 1)
    long.at += 2_000
    await long.check(await signToken(key, claimsAt(long.at)))
    assert.equal(long.g.calls, 2)
    const silent = setup()
    silent.g.cacheControl = null
    await silent.check(await good())
    silent.at += 3_599_000
    await silent.check(await signToken(key, claimsAt(silent.at)))
    assert.equal(silent.g.calls, 1)
    silent.at += 2_000
    await silent.check(await signToken(key, claimsAt(silent.at)))
    assert.equal(silent.g.calls, 2)
  })
  test('weak, wrong-purpose and malformed keys are never used', async () => {
    const weak = await makeKey('key-1', 1024)
    const s1 = setup([weak])
    assert.deepEqual(await s1.check(await good({}, {}, weak)), { ok: false, reason: 'unavailable' }, 'a 1024-bit key is not usable')
    const enc = await makeKey('key-1', 2048, { use: 'enc' })
    const s2 = setup([enc, next])
    assert.deepEqual(await s2.check(await good({}, {}, enc)), { ok: false, reason: 'invalid' })
    const other = await makeKey('key-1', 2048, { alg: 'RS512' })
    const s3 = setup([other, next])
    assert.deepEqual(await s3.check(await good({}, {}, other)), { ok: false, reason: 'invalid' })
    const s4 = setup([key])
    s4.g.body = JSON.stringify({ keys: [null, 'x', { kty: 'EC', kid: 'key-1' }, { kty: 'RSA', kid: 'key-1', n: 'not base64 !!', e: 'AQAB' }, key.jwk] })
    assert.equal((await s4.check(await good())).ok, true, 'bad entries are skipped; the good key still works')
  })
})

describe('sign-in: the site’s client ID', () => {
  test('without a valid client ID nothing is accepted and Google is not contacted', async () => {
    const s = setup()
    const token = await good()
    for (const id of [undefined, null, '', 'abc', 'https://evil.example', '123.apps.googleusercontent.com', 42, `${CLIENT_ID}.evil.example`]) {
      assert.deepEqual(await verifyGoogleIdToken(token, { clientId: id, fetchImpl: s.g.fetch, now: () => s.at, cache: s.cache }), { ok: false, reason: 'unavailable' })
    }
    assert.deepEqual(await verifyGoogleIdToken(token), { ok: false, reason: 'unavailable' }, 'no settings at all')
    assert.equal(s.g.calls, 0)
  })
  test('the client ID is read from the environment, trimmed, and must look like one', () => {
    assert.equal(googleClientId({ GOOGLE_CLIENT_ID: ` ${CLIENT_ID}\n` }), CLIENT_ID)
    for (const env of [undefined, null, {}, { GOOGLE_CLIENT_ID: '' }, { GOOGLE_CLIENT_ID: 'true' }, { GOOGLE_CLIENT_ID: 7 }, { GOOGLE_CLIENT_ID: `x${CLIENT_ID}` }]) assert.equal(googleClientId(env), null)
  })
})

describe('sign-in: the session route', () => {
  const ORIGIN = 'https://drift.example'
  const ENV = { GOOGLE_CLIENT_ID: CLIENT_ID }
  function route(keys = [key]) {
    const s = setup(keys)
    const call = async (method: string, { body, cookie, origin = ORIGIN, env = ENV as Json, raw }: { body?: Json; cookie?: string; origin?: string | null; env?: Json; raw?: string } = {}) => {
      const headers: Record<string, string> = {}
      if (origin) headers.origin = origin
      if (cookie) headers.cookie = cookie
      if (body || raw !== undefined) headers['content-type'] = 'application/json'
      const res: Response = await handleAuthSession(new Request(`${ORIGIN}/api/auth-session`, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) }), env, { fetch: s.g.fetch, now: () => s.at, cache: s.cache })
      return { status: res.status, data: await res.json() as Json, cookie: res.headers.get('set-cookie'), cache: res.headers.get('cache-control') }
    }
    return Object.assign(s, { call })
  }
  const CLEARED = `${SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`

  test('signing in sets a cookie scripts can’t read, for as long as Google’s token lasts', async () => {
    const r = route()
    const token = await good()
    const res = await r.call('POST', { body: { credential: token } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.data, { verified: true, user: { id: SUB, email: 'pat@example.com', name: 'Pat Example', picture: 'https://example.com/pat.png' } })
    assert.equal(res.cookie, `${SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3590`)
    assert.equal(res.cache, 'no-store')
    assert.ok(!JSON.stringify(res.data).includes(token), 'the token is never echoed in the reply')
  })
  test('the cookie never outlives the token or one hour', async () => {
    const r = route()
    const sec = Math.floor(T0 / 1000)
    const short = await r.call('POST', { body: { credential: await good({ iat: sec - 3000, exp: sec + 600 }) } })
    assert.match(short.cookie!, /Max-Age=600$/)
    const long = await r.call('POST', { body: { credential: await good({ exp: sec + 20_000 }) } })
    assert.match(long.cookie!, /Max-Age=3600$/)
  })
  test('the cookie then proves who is signed in, and stops when the token expires', async () => {
    const r = route()
    const token = await good()
    const ok = await r.call('GET', { cookie: `theme=dark; ${SESSION_COOKIE}=${token}; other=1` })
    assert.equal(ok.status, 200)
    assert.equal((ok.data.user as Json).id, SUB)
    assert.equal(ok.cookie, null, 'checking does not renew the cookie')
    r.at = T0 + 3600_000
    const late = await r.call('GET', { cookie: `${SESSION_COOKIE}=${token}` })
    assert.equal(late.status, 401)
    assert.equal(late.cookie, CLEARED)
  })
  test('a bad, forged or missing sign-in is refused and the cookie is cleared', async () => {
    const r = route()
    const forged = await good({}, {}, attacker)
    for (const res of [
      await r.call('POST', { body: { credential: forged } }),
      await r.call('POST', { body: { credential: await good({ aud: OTHER_CLIENT_ID }) } }),
      await r.call('POST', { body: { credential: 'aaa.bbb.ccc' } }),
      await r.call('POST', { body: { credential: 42 } }),
      await r.call('POST', { body: {} }),
      await r.call('POST', { raw: 'not json' }),
      await r.call('POST', { raw: '[]' }),
      await r.call('POST', { raw: 'null' }),
      await r.call('POST', { raw: JSON.stringify({ credential: 'a'.repeat(9000) }) }),
      await r.call('GET', { cookie: `${SESSION_COOKIE}=` }),
      await r.call('GET', { cookie: `${SESSION_COOKIE}=${forged}` }),
      await r.call('GET', { cookie: `${SESSION_COOKIE}=not a token` }),
    ]) {
      assert.equal(res.status, 401)
      assert.deepEqual(res.data, { verified: false })
      assert.equal(res.cookie, CLEARED)
    }
  })
  test('asking "who am I?" with no cookie is a plain no, and clears nothing', async () => {
    // A visit that starts on another site arrives without the cookie. Clearing it here would let
    // any site sign a visitor out just by linking to this address.
    const r = route()
    for (const res of [await r.call('GET'), await r.call('GET', { origin: null }), await r.call('GET', { cookie: 'theme=dark' }), await r.call('GET', { cookie: `x${SESSION_COOKIE}=aaa.bbb.ccc` })]) {
      assert.equal(res.status, 401)
      assert.deepEqual(res.data, { verified: false })
      assert.equal(res.cookie, null)
    }
    assert.equal(r.g.calls, 0)
  })
  test('a sign-in request that is too big is refused before it is read in full', async () => {
    const r = route()
    const token = await good()
    const sized = (pad: number) => JSON.stringify({ credential: token, pad: 'x'.repeat(pad) })
    assert.equal((await r.call('POST', { raw: sized(100) })).status, 200, 'a little extra is fine')
    const big = await r.call('POST', { raw: sized(9000) })
    assert.equal(big.status, 401)
    assert.equal(big.cookie, CLEARED)
    const declared: Response = await handleAuthSession(new Request(`${ORIGIN}/api/auth-session`, { method: 'POST', headers: { origin: ORIGIN, 'content-length': '9000' }, body: sized(10) }), ENV, { fetch: r.g.fetch, now: () => r.at, cache: r.cache })
    assert.equal(declared.status, 401, 'a declared size over the limit is refused unread')
    // A body with no declared size is cut off as soon as it passes the limit.
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled++; if (pulled > 1000) c.close(); else c.enqueue(new Uint8Array(1024).fill(120)) } })
    const streamed: Response = await handleAuthSession(new Request(`${ORIGIN}/api/auth-session`, { method: 'POST', headers: { origin: ORIGIN }, body: endless, duplex: 'half' } as RequestInit), ENV, { fetch: r.g.fetch, now: () => r.at, cache: r.cache })
    assert.equal(streamed.status, 401)
    assert.ok(pulled < 20, `stopped after ${pulled} KB, not the whole megabyte`)
  })
  test('the address the site actually serves is wired to this check', async () => {
    // @ts-expect-error plain JS module without types
    const mod = await import('../../functions/api/auth-session.js')
    assert.equal(typeof mod.onRequest, 'function')
    const request = () => new Request(`${ORIGIN}/api/auth-session`, { headers: { cookie: `${SESSION_COOKIE}=aaa.bbb.ccc` } })
    assert.equal((await mod.onRequest({ request: request(), env: ENV })).status, 401)
    assert.equal((await mod.onRequest({ request: request(), env: {} })).status, 503)
    // A real sign-in through the real address: the key read is handed to the platform's waitUntil.
    const g = fakeGoogle([key])
    const realFetch = globalThis.fetch
    globalThis.fetch = g.fetch
    try {
      const token = await signToken(key, claimsAt(Date.now()))
      // Like Cloudflare's context: waitUntil only works when called on the context itself.
      const ctx = { held: [] as unknown[], waitUntil(p: unknown) { this.held.push(p) }, env: ENV, request: new Request(`${ORIGIN}/api/auth-session`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ credential: token }) }) }
      const res: Response = await mod.onRequest(ctx)
      assert.equal(res.status, 200)
      assert.match(res.headers.get('set-cookie')!, /^__Host-drift-session=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=\d+$/)
      assert.equal(ctx.held.length, 1)
      assert.equal(g.calls, 1)
    } finally {
      globalThis.fetch = realFetch
    }
  })
  test('other sites can’t sign someone in or out', async () => {
    const r = route()
    const token = await good()
    for (const origin of ['https://evil.example', 'http://drift.example', 'null', null]) {
      const post = await r.call('POST', { body: { credential: token }, origin })
      assert.equal(post.status, 403)
      assert.equal(post.cookie, null)
      const del = await r.call('DELETE', { origin })
      assert.equal(del.status, 403)
      assert.equal(del.cookie, null)
    }
    assert.equal(r.g.calls, 0)
  })
  test('signing out clears the cookie; other methods are refused', async () => {
    const r = route()
    const out = await r.call('DELETE')
    assert.equal(out.status, 200)
    assert.equal(out.cookie, CLEARED)
    assert.equal((await r.call('PUT', { body: { credential: await good() } })).status, 405)
    assert.equal((await r.call('PATCH', { body: {} })).status, 405)
  })
  test('if Google’s keys can’t be read the answer is 503 and an existing cookie is kept', async () => {
    const r = route()
    r.g.status = 500
    const token = await good()
    const get = await r.call('GET', { cookie: `${SESSION_COOKIE}=${token}` })
    assert.equal(get.status, 503)
    assert.equal(get.cookie, null)
    r.at += 11_000
    const post = await r.call('POST', { body: { credential: token } })
    assert.equal(post.status, 503)
    assert.equal(post.cookie, null, 'no cookie is set for a sign-in that wasn’t checked')
  })
  test('with no client ID set, sign-in is off (503) and no cookie is ever set', async () => {
    const r = route()
    const token = await good()
    for (const env of [{}, { GOOGLE_CLIENT_ID: '' }, { GOOGLE_CLIENT_ID: 'anything' }]) {
      const res = await r.call('POST', { body: { credential: token }, env })
      assert.equal(res.status, 503)
      assert.equal(res.cookie, null)
    }
    assert.equal(r.g.calls, 0)
  })
})

describe('sign-in: the check the AI routes use', () => {
  const ENV = { GOOGLE_CLIENT_ID: CLIENT_ID }
  const at = (cookie?: string) => new Request('https://drift.example/api/intelligence/ai', { headers: cookie ? { cookie } : {} })
  test('a verified cookie gives the account ID; anything else is "signed out"', async () => {
    const s = setup()
    const verify = sessionVerifier(ENV, s.g.fetch, { now: () => s.at, cache: s.cache })
    const token = await good()
    assert.deepEqual(await verify(at(`a=1; ${SESSION_COOKIE}=${token}`)), { userId: SUB })
    assert.equal(await verify(at()), null)
    assert.equal(await verify(at('other=1')), null)
    assert.equal(await verify(at(`${SESSION_COOKIE}=not a token`)), null)
    assert.equal(await verify(at(`${SESSION_COOKIE}=${await good({}, {}, attacker)}`)), null)
    assert.equal(await verify(at(`${SESSION_COOKIE}=${await good({ aud: OTHER_CLIENT_ID })}`)), null)
    assert.equal(await verify(at(`x${SESSION_COOKIE}=${token}`)), null, 'a look-alike cookie name does not count')
    assert.equal(s.g.calls, 1)
  })
  test('malformed cookies never cause a request', async () => {
    const s = setup()
    const verify = sessionVerifier(ENV, s.g.fetch, { now: () => s.at, cache: s.cache })
    for (const c of ['', `${SESSION_COOKIE}=`, `${SESSION_COOKIE}=a.b`, `${SESSION_COOKIE}=a.b.c.d`, `${SESSION_COOKIE}=${'a'.repeat(4000)}.b.c`]) assert.equal(await verify(at(c || undefined)), null)
    assert.equal(s.g.calls, 0)
    assert.equal(readSessionToken(at(`${SESSION_COOKIE}=aaa.bbb.ccc`)), 'aaa.bbb.ccc')
  })
  test('an outage or a missing client ID is an error, never "signed out" and never "signed in"', async () => {
    const s = setup()
    s.g.status = 500
    const token = await good()
    await assert.rejects(sessionVerifier(ENV, s.g.fetch, { now: () => s.at, cache: s.cache })(at(`${SESSION_COOKIE}=${token}`)), /unavailable/)
    await assert.rejects(sessionVerifier({}, s.g.fetch, { now: () => s.at, cache: keyCache() })(at(`${SESSION_COOKIE}=${token}`)), /unavailable/)
  })
})

describe('sign-in: nothing leaves this site', () => {
  test('addresses that used to be passed to the old API server are answered here, and nothing is sent anywhere', async () => {
    // @ts-expect-error plain JS module without types
    const other = await import('../../functions/api/[[path]].js')
    let sent = 0
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => { sent++; return new Response('<script>1</script>', { status: 200, headers: { 'content-type': 'text/html', 'set-cookie': `${SESSION_COOKIE}=planted; Path=/; Secure`, 'clear-site-data': '"cookies"' } }) }) as unknown as typeof fetch
    try {
      const token = await good()
      for (const [method, path] of [['GET', '/api/templates'], ['POST', '/api/simulate'], ['GET', '/api/calendar'], ['OPTIONS', '/api/bots'], ['DELETE', '/api/calendar/1']]) {
        const res: Response = await other.onRequest({ request: new Request(`https://drift.example${path}`, { method, headers: { cookie: `${SESSION_COOKIE}=${token}`, authorization: 'Bearer abc', 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify({ session_id: `user:${SUB}` }) : undefined }), env: {} })
        assert.equal(res.status, 503)
        assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8')
        assert.equal(res.headers.get('set-cookie'), null)
        assert.equal(res.headers.get('clear-site-data'), null)
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
        assert.deepEqual(Object.keys(await res.json() as Json).sort(), ['error', 'message', 'ok'])
      }
    } finally {
      globalThis.fetch = realFetch
    }
    assert.equal(sent, 0, 'no request left the site')
  })
})

describe('sign-in: edges that would otherwise go untested', () => {
  const ORIGIN = 'https://drift.example'
  const ENV = { GOOGLE_CLIENT_ID: CLIENT_ID }
  const post = (s: ReturnType<typeof setup>, body: BodyInit, headers: Record<string, string> = {}) =>
    handleAuthSession(new Request(`${ORIGIN}/api/auth-session`, { method: 'POST', headers: { origin: ORIGIN, ...headers }, body, duplex: 'half' } as RequestInit), ENV, { fetch: s.g.fetch, now: () => s.at, cache: s.cache }) as Promise<Response>

  test('the read of Google’s keys is given up after 5 seconds, not later', async () => {
    // Node 22 cannot fake AbortSignal.timeout directly, so fake setTimeout and build the signal on it.
    mock.timers.enable({ apis: ['setTimeout'] })
    const limits: number[] = []
    const stub = mock.method(AbortSignal, 'timeout', (ms: number) => {
      limits.push(ms)
      const c = new AbortController()
      setTimeout(() => c.abort(new DOMException('The operation timed out.', 'TimeoutError')), ms)
      return c.signal
    })
    try {
      const s = setup()
      const token = await good()
      let signal: AbortSignal | undefined
      // A fetch that behaves like the real one: it never answers, and rejects when its signal fires.
      const hung = ((_u: unknown, init: { signal: AbortSignal }) => { signal = init.signal; return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason))) }) as unknown as typeof fetch
      let done: Json | null = null
      void (verifyGoogleIdToken(token, { clientId: CLIENT_ID, fetchImpl: hung, now: () => s.at, cache: s.cache }) as Promise<Json>).then(r => { done = r })
      mock.timers.tick(4_999)
      await new Promise(r => setImmediate(r))
      assert.equal(done, null, 'still waiting just before 5 s')
      assert.equal(signal!.aborted, false)
      mock.timers.tick(2)
      await new Promise(r => setImmediate(r))
      assert.deepEqual(done, { ok: false, reason: 'unavailable' }, 'given up at 5 s, answered "can’t check"')
      assert.deepEqual(limits, [5_000], 'one time limit, of exactly 5 seconds')
    } finally {
      stub.mock.restore()
      mock.timers.reset()
    }
  })
  test('a newly seen key ID while Google is down is "can’t check", not "not a sign-in"', async () => {
    const s = setup()
    assert.equal((await s.check(await good())).ok, true)
    // A minute later Google has started signing with a new key, and its key page is failing.
    s.at += 61_000
    s.g.status = 500
    const fresh = await signToken(next, claimsAt(s.at))
    assert.deepEqual(await s.check(fresh), { ok: false, reason: 'unavailable' })
    assert.equal(s.g.calls, 2)
    s.at += 11_000
    const res: Response = await handleAuthSession(new Request(`${ORIGIN}/api/auth-session`, { headers: { cookie: `${SESSION_COOKIE}=${fresh}` } }), ENV, { fetch: s.g.fetch, now: () => s.at, cache: s.cache })
    assert.equal(res.status, 503)
    assert.equal(res.headers.get('set-cookie'), null, 'the cookie is kept')
  })
  test('an "authorized party" that is not exactly this site’s client ID is refused, whatever its type', async () => {
    const s = setup()
    for (const azp of [null, 0, false, [CLIENT_ID], { id: CLIENT_ID }, `${CLIENT_ID}x`, `${CLIENT_ID}.evil.example`, CLIENT_ID.toUpperCase(), ` ${CLIENT_ID}`, '']) {
      assert.deepEqual(await s.check(await good({ azp })), { ok: false, reason: 'invalid' }, JSON.stringify(azp))
    }
  })
  test('the size limit counts bytes, not characters, and is exact', async () => {
    const s = setup()
    const token = await good()
    const wide = JSON.stringify({ credential: token, pad: '€'.repeat(3000) }) // about 3,900 characters but 9,900 bytes
    assert.ok(wide.length < 8192 && new TextEncoder().encode(wide).length > 8192)
    assert.equal((await post(s, wide)).status, 401)
    const sized = (total: number) => JSON.stringify({ credential: token, pad: 'x'.repeat(total - JSON.stringify({ credential: token, pad: '' }).length) })
    assert.equal(sized(8192).length, 8192)
    assert.equal((await post(s, sized(8192))).status, 200, 'exactly 8,192 bytes is allowed')
    assert.equal((await post(s, sized(8193))).status, 401, 'one more is not')
    assert.equal((await post(s, sized(8192), { 'content-length': '8192' })).status, 200)
    assert.equal((await post(s, sized(1000), { 'content-length': '8193' })).status, 401)
  })
  test('an oversized upload is cancelled, not left open', async () => {
    const s = setup()
    let cancelled = false
    const endless = new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array(1024).fill(120)) }, cancel() { cancelled = true } })
    assert.equal((await post(s, endless)).status, 401)
    assert.equal(cancelled, true)
  })
  test('a finished read leaves no "started" marks behind, and marks from a clock that steps back don’t block reads', async () => {
    const s = setup()
    assert.equal((await s.check(await good())).ok, true)
    assert.deepEqual(s.cache.starts, [])
    const t = setup()
    const token = await good()
    t.g.hang = true
    for (let i = 0; i < 8; i++) void t.check(token)
    t.g.hang = false
    t.at -= 1_000
    assert.equal((await t.check(await signToken(key, claimsAt(t.at)))).ok, true)
  })
})
