/**
 * Drift's sign-in session: the Google sign-in token, kept in a cookie the page's scripts can't read
 * and checked on Cloudflare on every use (googleIdToken.js). It lasts as long as Google's token
 * does, at most one hour. Nothing else signs a person in.
 *
 *   GET     who is signed in        200 { verified: true, user } · 401 · 503 (can't check)
 *   POST    sign in { credential }  200 and the cookie · 401 · 503
 *   DELETE  sign out                200, cookie cleared
 */
import { googleClientId, MAX_TOKEN_LENGTH, verifyGoogleIdToken } from './googleIdToken.js'

export const SESSION_COOKIE = '__Host-drift-session'
const ATTRS = 'Path=/; Secure; HttpOnly; SameSite=Strict'
const CLEAR = `${SESSION_COOKIE}=; ${ATTRS}; Max-Age=0`
const MAX_AGE_S = 3600
const MAX_BODY_BYTES = 8192
const TOKEN_SHAPE = /^[-\w]+\.[-\w]+\.[-\w]+$/

const wellFormed = t => typeof t === 'string' && t.length <= MAX_TOKEN_LENGTH && TOKEN_SHAPE.test(t)

function reply(data, status = 200, setCookie) {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  if (setCookie) headers.set('Set-Cookie', setCookie)
  return new Response(JSON.stringify(data), { status, headers })
}

/** True when the request carries a session cookie at all, well-formed or not. */
function hasSessionCookie(request) {
  return (request.headers.get('cookie') || '').split(';').some(x => x.trim().startsWith(SESSION_COOKIE + '='))
}

/** The request body as text, or null once it passes `max` bytes. It stops reading at that point. */
export async function readLimited(request, max) {
  if (Number(request.headers.get('content-length') || 0) > max) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.byteLength
  }
  return new TextDecoder().decode(all)
}

/** The session token from the request's cookie, or null when there is none or it is malformed. */
export function readSessionToken(request) {
  const token = (request.headers.get('cookie') || '')
    .split(';')
    .map(x => x.trim())
    .find(x => x.startsWith(SESSION_COOKIE + '='))
    ?.slice(SESSION_COOKIE.length + 1)
  return wellFormed(token) ? token : null
}

/**
 * For the AI routes: `{ userId }` for a verified sign-in, null when signed out. It throws when the
 * check itself can't be done, so an outage is never mistaken for "signed out" or "signed in".
 */
export function sessionVerifier(env, fetchImpl, { now, cache, waitUntil } = {}) {
  return async function verifySession(request) {
    const token = readSessionToken(request)
    if (!token) return null
    const r = await verifyGoogleIdToken(token, { clientId: googleClientId(env), fetchImpl, now, cache, waitUntil })
    if (r.ok) return { userId: r.user.id }
    if (r.reason === 'unavailable') throw new Error('sign-in check unavailable')
    return null
  }
}

/** The /api/auth-session route. `deps` carries the platform's waitUntil; tests also replace the clock, the key cache and fetch. */
export async function handleAuthSession(request, env, deps = {}) {
  const method = request.method
  if (!['GET', 'POST', 'DELETE'].includes(method)) return reply({ verified: false }, 405)
  if (method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) return reply({ verified: false }, 403)
  if (method === 'DELETE') return reply({ ok: true }, 200, CLEAR)
  try {
    // A failed sign-in clears the cookie. A plain "who am I?" clears it only if one was sent: a
    // visit that starts on another site arrives without the cookie, and must not sign anyone out.
    const refuse = () => reply({ verified: false }, 401, method === 'POST' || hasSessionCookie(request) ? CLEAR : undefined)
    let token
    if (method === 'POST') {
      const raw = await readLimited(request, MAX_BODY_BYTES)
      if (raw === null) return refuse()
      let body = null
      try { body = JSON.parse(raw) } catch { /* handled below */ }
      token = body && typeof body === 'object' ? body.credential : undefined
    } else {
      token = readSessionToken(request)
    }
    if (!wellFormed(token)) return refuse()
    const now = deps.now ?? (() => Date.now())
    const r = await verifyGoogleIdToken(token, { clientId: googleClientId(env), fetchImpl: deps.fetch, now, cache: deps.cache, waitUntil: deps.waitUntil })
    if (!r.ok) return r.reason === 'unavailable' ? reply({ verified: false }, 503) : refuse()
    const left = Math.max(1, Math.min(MAX_AGE_S, r.expiresAt - Math.floor(now() / 1000)))
    return reply({ verified: true, user: r.user }, 200, method === 'POST' ? `${SESSION_COOKIE}=${token}; ${ATTRS}; Max-Age=${left}` : undefined)
  } catch {
    return reply({ verified: false }, 503)
  }
}
