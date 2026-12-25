/**
 * Test-only stand-in for Google: a real RSA key pair made on the spot, tokens signed with it, and a
 * fake copy of Google's public-key page. No request leaves the machine and no real account is used.
 */
/** Written out here, not imported, so a change to the address the site trusts fails the tests. */
export const REAL_GOOGLE_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

export const CLIENT_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
export const OTHER_CLIENT_ID = '999999999999-zyxwvutsrqponmlkjihgfedcba543210.apps.googleusercontent.com'
export const SUB = '108000000000000000042'

export const b64u = (v: Uint8Array | string) => Buffer.from(v as never).toString('base64url')

export interface TestKey { kid: string; pair: CryptoKeyPair; jwk: Record<string, unknown> }

export async function makeKey(kid = 'key-1', bits = 2048, jwkExtra: Record<string, unknown> = {}): Promise<TestKey> {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  const pub = await crypto.subtle.exportKey('jwk', pair.publicKey)
  return { kid, pair, jwk: { kty: 'RSA', kid, alg: 'RS256', use: 'sig', n: pub.n, e: pub.e, ...jwkExtra } }
}

/** What Google puts in a sign-in token, valid for about an hour from `nowMs`. */
export function claimsAt(nowMs: number, extra: Record<string, unknown> = {}) {
  const s = Math.floor(nowMs / 1000)
  return { iss: 'https://accounts.google.com', azp: CLIENT_ID, aud: CLIENT_ID, sub: SUB, email: 'pat@example.com', email_verified: true, name: 'Pat Example', picture: 'https://example.com/pat.png', iat: s - 10, exp: s + 3590, ...extra }
}

export async function signToken(key: TestKey, claims: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header }))
  const p = b64u(JSON.stringify(claims))
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.pair.privateKey, new TextEncoder().encode(`${h}.${p}`))
  return `${h}.${p}.${b64u(new Uint8Array(sig))}`
}

/** A fake of Google's key page. Change `keys`, `status`, `body`, `hang` or `cacheControl` between calls to script it. */
export function fakeGoogle(keys: TestKey[], { status = 200, maxAge = 3600 }: { status?: number; maxAge?: number } = {}) {
  const g = {
    keys, status, maxAge, calls: 0, urls: [] as string[], signals: [] as unknown[], body: null as string | null, throws: false,
    /** When true a read never answers, like one whose visitor went away mid-request. */
    hang: false,
    /** Milliseconds each read takes (real time). */
    delayMs: 0,
    /** `undefined` sends Google's usual header; `null` sends none; text is sent as is. */
    cacheControl: undefined as string | null | undefined,
    fetch: (async (url: unknown, init?: { signal?: unknown }) => {
      g.calls++
      g.urls.push(String(url))
      g.signals.push(init?.signal)
      if (g.hang) return new Promise(() => {})
      if (g.delayMs) await new Promise(done => setTimeout(done, g.delayMs))
      if (g.throws) throw new Error('network down')
      if (String(url) !== REAL_GOOGLE_KEYS_URL) return new Response('not found', { status: 404 })
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      const cc = g.cacheControl === undefined ? `public, max-age=${g.maxAge}, must-revalidate, no-transform` : g.cacheControl
      if (cc !== null) headers['cache-control'] = cc
      return new Response(g.body ?? JSON.stringify({ keys: g.keys.map(k => k.jwk) }), { status: g.status, headers })
    }) as unknown as typeof fetch,
  }
  return g
}
