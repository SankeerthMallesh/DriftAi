/**
 * Connect, use and disconnect an outside service. The person signs in on the provider's own page;
 * Drift never sees that password, and the browser never sees the keys the provider gives back.
 *
 *   GET     /api/connect                what is available here, and what this person has connected
 *   POST    /api/connect/<provider>     start: answers { url } for the provider's sign-in page
 *   GET     /api/connect/callback       the provider sends the person back here
 *   GET     /api/connect/<provider>     read a short list, on request only
 *   DELETE  /api/connect/<provider>     disconnect: revoke at the provider, then forget the keys
 *
 * Off until all of these exist: DRIFT_CONNECT_ENABLED=true, DRIFT_CONNECT_ORIGIN (this site's address),
 * DRIFT_CONNECT_KEY, the D1 database DRIFT_CONNECT_DB, and a provider's own two settings.
 * Setup steps: docs/CONNECTIONS.md. Nothing here logs, and no answer carries a key or a provider's own error text.
 */
import { sessionVerifier } from '../auth/session.js'
import { hashUser } from '../intelligence/freeCloudDeps.js'
import { appOf, PROVIDERS } from './providers.js'
import { randomState, vault } from './vault.js'

export const FLOW_COOKIE = '__Host-drift-connect'
// Lax, not Strict: the person arrives back from another site. It is sealed, lasts ten minutes and works once.
const FLOW_ATTRS = 'Path=/; Secure; HttpOnly; SameSite=Lax'
const FLOW_S = 600
const TIMEOUT_MS = 8000
const MAX_ANSWER = 512 * 1024
const LOCK_MS = 20_000
const SCHEMA = `CREATE TABLE IF NOT EXISTS drift_connections (
  user_hash TEXT NOT NULL, provider TEXT NOT NULL, grant_id TEXT NOT NULL, label TEXT NOT NULL, sealed TEXT NOT NULL,
  connected_at INTEGER NOT NULL, busy_until INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_hash, provider))`

function reply(status, data, cookie) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
  if (cookie) headers.append('set-cookie', cookie)
  return new Response(JSON.stringify(data), { status, headers })
}
const fail = (status, error) => reply(status, { ok: false, error })

/** One answer from a provider, size-limited, never following a redirect. */
async function call(fetchImpl, url, init) {
  const res = await fetchImpl(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
  const raw = await res.text()
  let data = null
  if (raw.length <= MAX_ANSWER) try { data = raw ? JSON.parse(raw) : {} } catch { /* not JSON */ }
  return { ok: res.status >= 200 && res.status < 300, status: res.status, data }
}
const key = v => (typeof v === 'string' && v.length >= 8 && v.length <= 8192 && /^[\x21-\x7e]+$/.test(v) ? v : null)
function tokensFrom(data, now, old) {
  const access = key(data?.access_token)
  if (!access || (data.token_type !== undefined && String(data.token_type).toLowerCase() !== 'bearer')) return null
  const life = Number(data.expires_in)
  return { access, refresh: key(data.refresh_token) ?? old?.refresh ?? null, until: Number.isFinite(life) && life > 0 ? now + life * 1000 : null }
}
const purposeOf = (user, provider) => `connection|${user}|${provider}`

export async function handleConnect(request, env, deps = {}) {
  const now = deps.now ?? (() => Date.now()), fetchImpl = deps.fetch ?? ((...a) => fetch(...a))
  const url = new URL(request.url), method = request.method
  const path = url.pathname.replace(/^\/api\/connect\/?/, '').replace(/\/$/, '')
  if (path && path !== 'callback' && !Object.hasOwn(PROVIDERS, path)) return fail(404, 'unknown_service')

  const box = env?.DRIFT_CONNECT_ENABLED === 'true' ? await vault(env) : null
  const db = env?.DRIFT_CONNECT_DB
  // The exact address registered with every provider. A copy of the site on another address can't start or finish.
  const ready = !!box && typeof db?.prepare === 'function' && env.DRIFT_CONNECT_ORIGIN === url.origin
  const back = `${url.origin}/api/connect/callback`
  const available = id => ready && !!appOf(id, env)
  const listed = connected => Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name, available: available(id), connected: connected?.get(id) ?? null }))

  if (path === 'callback') return method === 'GET' ? finish() : fail(405, 'method_not_allowed')
  if (!['GET', 'POST', 'DELETE'].includes(method) || (!path && method !== 'GET')) return fail(405, 'method_not_allowed')
  if (method !== 'GET' && request.headers.get('origin') !== url.origin) return fail(403, 'wrong_site')

  let person
  try { person = await sessionVerifier(env, deps.keysFetch ?? fetchImpl, { now, cache: deps.cache, waitUntil: deps.waitUntil })(request) } catch { return fail(503, 'sign_in_unavailable') }
  if (!path && (!person || !ready)) return reply(200, { ok: true, ready, signedIn: !!person, services: listed() })
  if (!person) return fail(401, 'sign_in_first')
  if (!ready || (path && !appOf(path, env) && method !== 'DELETE')) return fail(503, 'not_set_up')
  const user = await hashUser(person.userId)

  try {
    await db.prepare(SCHEMA).run()
    if (!path) {
      const rows = (await db.prepare('SELECT provider, label, connected_at FROM drift_connections WHERE user_hash = ?1').bind(user).all()).results
      return reply(200, { ok: true, ready, signedIn: true, services: listed(new Map(rows.map(r => [r.provider, { label: r.label, since: Number(r.connected_at) }]))) })
    }
    if (method === 'POST') return await start(path, user)
    if (method === 'DELETE') return await disconnect(path, user)
    return await read(path, user)
  } catch { return fail(503, 'try_again') }

  async function start(id, user) {
    const p = PROVIDERS[id], state = randomState()
    const flow = await box.seal({ user, id, state, until: now() + FLOW_S * 1000 }, 'flow')
    const to = new URL(p.authorize)
    for (const [k, v] of Object.entries({ ...p.params, client_id: appOf(id, env).id, redirect_uri: back, response_type: 'code', state, ...(p.scope && { scope: p.scope }) })) to.searchParams.set(k, v)
    return reply(200, { ok: true, url: to.href }, `${FLOW_COOKIE}=${flow}; ${FLOW_ATTRS}; Max-Age=${FLOW_S}`)
  }

  /** Only fixed words go into the address. Whatever happened, the cookie is used up. */
  function home(result, id = '') {
    const headers = new Headers({ location: `${url.origin}/#connections=${result}${id && ':' + id}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
    headers.append('set-cookie', `${FLOW_COOKIE}=; ${FLOW_ATTRS}; Max-Age=0`)
    return new Response(null, { status: 303, headers })
  }

  async function finish() {
    if (!ready) return home('unavailable')
    const cookie = (request.headers.get('cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(FLOW_COOKIE + '='))
    const flow = cookie.length === 1 ? await box.open(cookie[0].slice(FLOW_COOKIE.length + 1), 'flow') : null
    const states = url.searchParams.getAll('state')
    // Checked before anything else, so a link made by someone else can't attach their account here.
    if (!flow || states.length !== 1 || states[0] !== flow.state || now() > flow.until) return home('expired')
    const { id, user } = flow, app = appOf(id, env), p = PROVIDERS[id]
    if (!app) return home('unavailable')
    if (url.searchParams.has('error')) return home(url.searchParams.get('error') === 'access_denied' ? 'declined' : 'failed', id)
    const codes = url.searchParams.getAll('code')
    if (codes.length !== 1 || !codes[0] || codes[0].length > 2048) return home('failed', id)
    let tokens = null
    try {
      const got = await call(fetchImpl, p.token.url, { method: 'POST', ...p.token.body(app, { grant_type: 'authorization_code', code: codes[0], redirect_uri: back }) })
      tokens = got.ok ? tokensFrom(got.data, now()) : null
      if (!tokens) return home('failed', id)
      // The person can untick access on the provider's page. Without it there is nothing to connect.
      if (p.scope && !String(got.data.scope ?? '').split(' ').includes(p.scope)) { await revoke(id, app, tokens); return home('missing_access', id) }
      await db.prepare(SCHEMA).run()
      await db.prepare(`INSERT INTO drift_connections (user_hash, provider, grant_id, label, sealed, connected_at, busy_until) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)
        ON CONFLICT (user_hash, provider) DO UPDATE SET grant_id = ?3, label = ?4, sealed = ?5, connected_at = ?6, busy_until = 0`)
        .bind(user, id, randomState(), p.label(got.data), await box.seal(tokens, purposeOf(user, id)), now()).run()
      return home('connected', id)
    } catch {
      // The keys were issued but could not be saved: hand them back instead of leaving them live.
      if (tokens) await revoke(id, app, tokens)
      return home('failed', id)
    }
  }

  async function revoke(id, app, tokens) {
    try { return (await call(fetchImpl, PROVIDERS[id].revoke.url, { method: 'POST', ...PROVIDERS[id].revoke.body(app, tokens) })).ok } catch { return false }
  }

  async function disconnect(id, user) {
    const row = await db.prepare('DELETE FROM drift_connections WHERE user_hash = ?1 AND provider = ?2 RETURNING sealed').bind(user, id).first()
    if (!row) return reply(200, { ok: true, revoked: true })
    const app = appOf(id, env), tokens = await box.open(row.sealed, purposeOf(user, id))
    // Drift's copy is gone either way. The answer says whether the provider confirmed its side.
    return reply(200, { ok: true, revoked: !!app && !!tokens && await revoke(id, app, tokens) })
  }

  async function read(id, user) {
    const p = PROVIDERS[id], app = appOf(id, env), t = now()
    // One read at a time per connection. A refresh can replace the keys, and two at once would break them.
    const row = await db.prepare('UPDATE drift_connections SET busy_until = ?3 WHERE user_hash = ?1 AND provider = ?2 AND busy_until < ?4 RETURNING grant_id, sealed').bind(user, id, t + LOCK_MS, t).first()
    if (!row) return await db.prepare('SELECT 1 AS n FROM drift_connections WHERE user_hash = ?1 AND provider = ?2').bind(user, id).first() ? fail(429, 'one_at_a_time') : fail(404, 'not_connected')
    const mine = 'user_hash = ?1 AND provider = ?2 AND grant_id = ?3'
    try {
      let tokens = await box.open(row.sealed, purposeOf(user, id))
      if (!tokens) return fail(409, 'reconnect')
      const refresh = async () => {
        if (!tokens.refresh) return false
        const got = await call(fetchImpl, p.token.url, { method: 'POST', ...p.token.body(app, { grant_type: 'refresh_token', refresh_token: tokens.refresh }) })
        const next = got.ok ? tokensFrom(got.data, now(), tokens) : null
        if (!next) return false
        tokens = next
        // Saved only if this is still the same connection, so a disconnect during the read stays a disconnect.
        const saved = await db.prepare(`UPDATE drift_connections SET sealed = ?4 WHERE ${mine} RETURNING provider`).bind(user, id, row.grant_id, await box.seal(tokens, purposeOf(user, id))).first()
        if (!saved) await revoke(id, app, tokens)
        return !!saved
      }
      if (tokens.until && tokens.until < now() + 60_000 && !await refresh()) return fail(409, 'reconnect')
      let got = await call(fetchImpl, ...p.read.request(tokens, now()))
      if (got.status === 401) {
        if (!await refresh()) return fail(409, 'reconnect')
        got = await call(fetchImpl, ...p.read.request(tokens, now()))
      }
      if (got.status === 429) return fail(429, 'service_busy')
      if (!got.ok || !got.data) return fail(502, 'service_error')
      return reply(200, { ok: true, items: p.read.items(got.data) })
    } finally {
      await db.prepare(`UPDATE drift_connections SET busy_until = 0 WHERE ${mine}`).bind(user, id, row.grant_id).run().catch(() => {})
    }
  }
}
