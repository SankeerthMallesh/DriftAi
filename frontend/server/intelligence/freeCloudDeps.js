/**
 * Real dependencies for the free-cloud route (freeChat.js), built from the Pages environment.
 * Anything missing leaves that dependency out, so the route stays off (503) with a named reason.
 *
 *   verifySession   the existing Google sign-in cookie, checked by the Drift API on Fly
 *   limiter         an atomic daily ledger in a free Cloudflare D1 database (binding DRIFT_USAGE_DB)
 *   neuronsFor      the reviewed per-model rates in APPROVED_FREE_MODELS
 *
 * The global cap keeps reserved neurons under Workers AI's 10,000-per-day free allocation, so
 * even an account with billing turned on should not be charged by this route. Reservations use
 * the pessimistic estimate and are never refunded once the model was called.
 */
import { neuronsForModel } from './freeChat.js'

const SESSION_COOKIE = '__Host-drift-session'
const VERIFY_URL = 'https://driftai-api.fly.dev/api/auth/google'
/** Workers AI's free allocation is 10,000 neurons/day (UTC). Never configurable above this. */
const HARD_GLOBAL_CAP = 9500
const DEFAULT_GLOBAL_CAP = 9000
const DEFAULT_USER_CAP = 1500
/** About 60 pictures at 58 neurons each, if nothing else has been used that day. */
const DEFAULT_IMAGE_CEILING = 3500

function cap(value, fallback, max) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback
}

export function limits(env) {
  const globalCap = cap(env.DRIFT_CLOUD_DAILY_NEURONS, DEFAULT_GLOBAL_CAP, HARD_GLOBAL_CAP)
  const userCap = cap(env.DRIFT_CLOUD_USER_DAILY_NEURONS, DEFAULT_USER_CAP, globalCap)
  return { globalCap, userCap }
}

/**
 * Limits for free pictures. Pictures need no sign-in, so when signed-in advisors and websites run on
 * the same Workers AI allowance, pictures stop once the day's total reaches this ceiling and the
 * rest is kept for signed-in people. With Workers AI text off, nothing changes.
 */
export function imageLimits(env) {
  const l = limits(env)
  if (env.DRIFT_WORKERS_AI_ENABLED !== 'true') return l
  const ceiling = cap(env.DRIFT_IMAGE_DAILY_CEILING, Math.min(DEFAULT_IMAGE_CEILING, l.globalCap), l.globalCap)
  return { globalCap: ceiling, userCap: Math.min(l.userCap, ceiling) }
}

/** Reads the existing sign-in cookie and asks the Drift API whether it is valid. */
export function sessionVerifier(fetchImpl = (...a) => fetch(...a)) {
  return async function verifySession(request) {
    const token = (request.headers.get('cookie') || '')
      .split(';')
      .map(x => x.trim())
      .find(x => x.startsWith(SESSION_COOKIE + '='))
      ?.slice(SESSION_COOKIE.length + 1)
    if (typeof token !== 'string' || token.length > 3800 || !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)) return null
    const res = await fetchImpl(VERIFY_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: token }), signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    const id = data && data.verified === true && data.user ? data.user.id : null
    return id === null || id === undefined || String(id) === '' ? null : { userId: String(id) }
  }
}

export async function hashUser(userId) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`drift-cloud:${userId}`))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS drift_ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, user_hash TEXT NOT NULL, neurons INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS drift_ai_usage_day_user ON drift_ai_usage (day, user_hash)',
]
// One INSERT … SELECT: the check and the write are a single statement, so two requests can't both
// pass the check. D1 runs writes one at a time.
const RESERVE = `INSERT INTO drift_ai_usage (day, user_hash, neurons)
  SELECT ?1, ?2, ?3
  WHERE (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?1) + ?3 <= ?4
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?1 AND user_hash = ?2) + ?3 <= ?5
  RETURNING id`

/** Atomic daily ledger in D1. `db` is a D1Database binding. */
export function d1Limiter(db, { globalCap, userCap }, now = () => new Date()) {
  let ready = null
  const setup = () => (ready ??= db.batch(SCHEMA.map(q => db.prepare(q))).catch(e => { ready = null; throw e }))
  return {
    async reserve({ userId, neurons }) {
      if (!Number.isInteger(neurons) || neurons <= 0 || neurons > userCap) return { ok: false, reason: 'too_large' }
      await setup()
      const day = now().toISOString().slice(0, 10)
      const user = await hashUser(userId)
      // Old days are no longer needed; deleting them never touches today's totals.
      await db.prepare('DELETE FROM drift_ai_usage WHERE day < ?1').bind(day).run()
      const row = await db.prepare(RESERVE).bind(day, user, neurons, globalCap, userCap).first()
      if (!row || row.id === undefined || row.id === null) return { ok: false, reason: 'daily_limit' }
      return { ok: true, release: () => db.prepare('DELETE FROM drift_ai_usage WHERE id = ?1').bind(row.id).run().catch(() => {}) }
    },
    async remaining(userId) {
      await setup()
      const day = now().toISOString().slice(0, 10)
      const user = await hashUser(userId)
      const r = await db.prepare('SELECT COALESCE(SUM(neurons), 0) AS total, COALESCE(SUM(CASE WHEN user_hash = ?2 THEN neurons END), 0) AS mine FROM drift_ai_usage WHERE day = ?1').bind(day, user).first()
      return Math.max(0, Math.min(userCap - Number(r?.mine ?? 0), globalCap - Number(r?.total ?? 0)))
    },
  }
}

/** Builds the deps object for handleFreeChat/capabilities. Missing pieces are simply left out. */
export function freeCloudDeps(env, fetchImpl) {
  const deps = { verifySession: sessionVerifier(fetchImpl), neuronsFor: neuronsForModel }
  if (env && env.DRIFT_USAGE_DB && typeof env.DRIFT_USAGE_DB.prepare === 'function') deps.limiter = d1Limiter(env.DRIFT_USAGE_DB, limits(env))
  return deps
}
