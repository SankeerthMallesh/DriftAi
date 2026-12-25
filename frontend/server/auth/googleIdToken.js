/**
 * Checks a Google sign-in on Cloudflare itself, with no other server.
 *
 * The browser gets an ID token from Google Identity Services: a JWT that Google signs with one of
 * its published RSA keys. This reads Google's public keys (free, no account, no key of ours),
 * checks the signature with WebCrypto, and checks that the token was issued by Google, for this
 * site's own client ID, and has not expired.
 *
 *   { ok: true, user, expiresAt }     a real, current sign-in for this site
 *   { ok: false, reason: 'invalid' }      not a sign-in: wrong signature, audience, issuer or time
 *   { ok: false, reason: 'unavailable' }  can't check right now: no client ID set, or Google's keys
 *                                         could not be read. Never treated as signed in.
 */
export const GOOGLE_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

const ISSUERS = ['accounts.google.com', 'https://accounts.google.com']
const TOKEN_SHAPE = /^[-\w]+\.[-\w]+\.[-\w]+$/
const CLIENT_ID_SHAPE = /^[0-9]{6,}-[a-z0-9]{8,}\.apps\.googleusercontent\.com$/
export const MAX_TOKEN_LENGTH = 3800
/** Clocks differ a little. Used only for "issued in the future", never to accept an expired token. */
const LEEWAY_S = 60
/** Google's sign-in tokens last one hour. Anything claiming much longer is not one of them. */
const MAX_LIFETIME_S = 24 * 60 * 60
const KEYS_TIMEOUT_MS = 5000
const KEYS_TTL_MS = { min: 5 * 60_000, fallback: 60 * 60_000, max: 24 * 60 * 60_000 }
/** After Google changes keys, look again at most this often, so junk tokens can't cause a flood. */
const REFETCH_GAP_MS = 60_000
/** After a failed read of the keys, wait this long before trying again. */
const RETRY_GAP_MS = 10_000
/** At most this many reads of the keys may be under way at once in one running copy of the site. */
const MAX_READS = 8
/** When that many are under way, a request waits this long for one of them to land before giving up. */
const BUSY_WAIT_MS = 1000
const BUSY_STEP_MS = 50
const MIN_KEY_BITS = 2048

const invalid = { ok: false, reason: 'invalid' }
const unavailable = { ok: false, reason: 'unavailable' }

/** The site's Google client ID from the environment, or null. It is public, not a secret. */
export function googleClientId(env) {
  const id = typeof env?.GOOGLE_CLIENT_ID === 'string' ? env.GOOGLE_CLIENT_ID.trim() : ''
  return CLIENT_ID_SHAPE.test(id) ? id : null
}

/** A fresh cache of Google's keys. One is shared per running copy of the site; tests make their own. */
export function keyCache() {
  return { keys: new Map(), until: 0, fetchedAt: -Infinity, failedAt: -Infinity, starts: [] }
}
const shared = keyCache()

function decode(part) {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function readObject(part) {
  try {
    const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(part)))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

async function loadKeys(cache, fetchImpl, now) {
  const res = await fetchImpl(GOOGLE_KEYS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(KEYS_TIMEOUT_MS) })
  if (!res.ok) throw new Error('keys unavailable')
  const body = await res.json()
  if (!body || !Array.isArray(body.keys)) throw new Error('keys unreadable')
  const keys = new Map()
  for (const k of body.keys.slice(0, 20)) {
    if (!k || k.kty !== 'RSA' || typeof k.kid !== 'string' || !k.kid || typeof k.n !== 'string' || typeof k.e !== 'string') continue
    if ((k.alg !== undefined && k.alg !== 'RS256') || (k.use !== undefined && k.use !== 'sig')) continue
    try {
      const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
      if (key.algorithm.modulusLength >= MIN_KEY_BITS) keys.set(k.kid, key)
    } catch {
      /* skip a key that can't be read */
    }
  }
  if (!keys.size) throw new Error('no usable keys')
  const age = Number((/max-age=(\d+)/i.exec(res.headers.get('cache-control') || '') || [])[1])
  const ttl = Number.isFinite(age) ? Math.min(Math.max(age * 1000, KEYS_TTL_MS.min), KEYS_TTL_MS.max) : KEYS_TTL_MS.fallback
  cache.keys = keys
  cache.fetchedAt = now
  cache.until = now + ttl
  cache.starts = []
}

/**
 * The key with this ID, or null if Google has no such key. Throws if the keys can't be read.
 *
 * Every request that needs the keys reads them itself and only the finished result is shared. On
 * Cloudflare a read belongs to the request that started it, so nothing here ever waits on another
 * request's promise: an abandoned read can't leave anything stuck. `hold` is the platform's
 * waitUntil; with it a read still finishes, and still fills the shared list, after its own visitor
 * has gone. The limits are plain timestamps for the same reason.
 */
async function keyFor(kid, cache, fetchImpl, now, hold) {
  const fresh = now < cache.until
  if (fresh && cache.keys.has(kid)) return cache.keys.get(kid)
  // An unknown key ID while the list is fresh usually means junk; look again only now and then.
  if (fresh && now - cache.fetchedAt < REFETCH_GAP_MS) return null
  if (now - cache.failedAt < RETRY_GAP_MS) throw new Error('keys unavailable')
  const before = cache.fetchedAt
  /** True once some other request's read has landed since this one started looking. */
  const landed = () => cache.fetchedAt !== before && now < cache.until
  cache.starts = cache.starts.filter(t => t <= now && now - t < KEYS_TIMEOUT_MS + 1000)
  if (cache.starts.length >= MAX_READS) {
    // Enough reads are under way. Wait a moment, on this request's own timer, for one to land.
    for (let waited = 0; waited < BUSY_WAIT_MS; waited += BUSY_STEP_MS) {
      await new Promise(done => setTimeout(done, BUSY_STEP_MS))
      if (landed()) return cache.keys.get(kid) ?? null
    }
    throw new Error('keys busy')
  }
  cache.starts.push(now)
  const read = loadKeys(cache, fetchImpl, now).catch(e => {
    cache.failedAt = now
    throw e
  })
  try {
    hold?.(read.catch(() => {}))
  } catch {
    /* no keep-alive here (tests, or a platform without one): the read still runs for this request */
  }
  try {
    await read
  } catch (e) {
    // This read failed, but someone else's may have got through in the meantime.
    if (landed()) return cache.keys.get(kid) ?? null
    throw e
  }
  return cache.keys.get(kid) ?? null
}

export async function verifyGoogleIdToken(token, { clientId, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), cache = shared, waitUntil } = {}) {
  if (typeof clientId !== 'string' || !CLIENT_ID_SHAPE.test(clientId)) return unavailable
  const ms = now()
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return unavailable
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || !TOKEN_SHAPE.test(token)) return invalid
  const [h, p, s] = token.split('.')
  const header = readObject(h)
  const claims = readObject(p)
  if (!header || !claims) return invalid
  // Only Google's own algorithm. "none" and shared-secret algorithms are refused outright.
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || header.kid.length > 200) return invalid
  if ((header.typ !== undefined && header.typ !== 'JWT') || header.crit !== undefined) return invalid

  const t = Math.floor(ms / 1000)
  const whole = n => typeof n === 'number' && Number.isFinite(n)
  if (!ISSUERS.includes(claims.iss)) return invalid
  if (claims.aud !== clientId) return invalid
  // Google's sign-in button sets "authorized party" to the site's own client ID. A Google token
  // minted some other way for this audience (a service account, say) names someone else there.
  if (claims.azp !== undefined && claims.azp !== clientId) return invalid
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 || claims.sub !== claims.sub.trim()) return invalid
  if (!whole(claims.exp) || !whole(claims.iat)) return invalid
  if (t >= claims.exp || claims.iat > t + LEEWAY_S) return invalid
  if (claims.exp <= claims.iat || claims.exp - claims.iat > MAX_LIFETIME_S) return invalid
  if (claims.nbf !== undefined && (!whole(claims.nbf) || claims.nbf > t + LEEWAY_S)) return invalid

  let key
  try {
    key = await keyFor(header.kid, cache, fetchImpl, ms, waitUntil)
  } catch {
    return unavailable
  }
  if (!key) return invalid
  let good = false
  try {
    good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(s), new TextEncoder().encode(`${h}.${p}`))
  } catch {
    good = false
  }
  if (!good) return invalid

  const text = v => (typeof v === 'string' ? v : '')
  const email = text(claims.email)
  return { ok: true, expiresAt: claims.exp, user: { id: claims.sub, email, name: text(claims.name) || email || 'Google User', picture: text(claims.picture) } }
}
