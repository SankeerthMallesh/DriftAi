/**
 * Trial credits and the shared neuron budget, kept in the free D1 database (DRIFT_USAGE_DB).
 *
 * Two separate limits:
 *   credits   what one signed-in person may spend. A fixed price per answer, shown first.
 *   neurons   what the whole Cloudflare account may use per UTC day. Every call, by anyone, on any
 *             model, reserves its worst case first, then settles to the real usage afterwards.
 *
 * Neurons go in the existing `drift_ai_usage` table, which free pictures and the older free chat
 * route also use, so all three share one cap. Drift can't see Workers AI use by anything else on
 * the account; see docs/intelligence/WORKERS_AI_CREDITS.md for that limitation.
 *
 * D1 runs a batch as one transaction and one write at a time, and the checks sit inside the INSERT
 * itself, so simultaneous requests can't both spend the same credits or the same neurons.
 */
import { hashUser, limits } from '../freeCloudDeps.js'

const DEFAULT_GRANT = 60
const DEFAULT_EXPIRY_DAYS = 30
const DAY_MS = 86_400_000
/** One answer at a time per person. A call that never finished stops blocking after this long. */
const IN_FLIGHT_MS = 3 * 60_000
/** A reservation nobody settled (the server stopped mid-call) gives its credits back after this.
 *  Its neurons stay counted for the day, because the model may have run. */
const STALE_MS = 10 * 60_000
const PER_MINUTE = 6
/** Speech is counted apart from answers, so talking (a recording, then its answer) isn't cut to half speed. */
export const VOICE = 'voice'
/** What a website request costs when the reply is a question or an answer instead of a draft. Such
 *  a reply can't be "corrected" for free, or it would buy a whole draft for one credit. */
export const SHORT_REPLY_CREDITS = 1

function whole(value, fallback, max) {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

/** Owner settings. Returns null when one is mistyped, which keeps the feature off. */
export function creditSettings(env) {
  const grant = whole(env?.DRIFT_CREDITS_GRANT, DEFAULT_GRANT, 1000)
  const expiryDays = whole(env?.DRIFT_CREDITS_EXPIRY_DAYS, DEFAULT_EXPIRY_DAYS, 366)
  const reset = env?.DRIFT_CREDITS_RESET || 'none'
  if (grant === null || expiryDays === null || !['none', 'monthly'].includes(reset)) return null
  return { grant, expiryDays, reset }
}

const dayOf = now => now.toISOString().slice(0, 10)
export const nextUtcMidnight = now => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString()
const nextUtcMonth = now => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString()

const SCHEMA = [
  // Same definition as freeCloudDeps.js: whichever route runs first creates it.
  'CREATE TABLE IF NOT EXISTS drift_ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, user_hash TEXT NOT NULL, neurons INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS drift_ai_usage_day_user ON drift_ai_usage (day, user_hash)',
  `CREATE TABLE IF NOT EXISTS drift_ai_jobs (
    id TEXT PRIMARY KEY, token TEXT NOT NULL, user_hash TEXT NOT NULL, period TEXT NOT NULL, created_at INTEGER NOT NULL,
    task TEXT NOT NULL, model TEXT NOT NULL, credits INTEGER NOT NULL, neurons INTEGER NOT NULL,
    status TEXT NOT NULL, repair_of TEXT, usage_id INTEGER)`,
  'CREATE INDEX IF NOT EXISTS drift_ai_jobs_user ON drift_ai_jobs (user_hash, period, created_at)',
  'CREATE UNIQUE INDEX IF NOT EXISTS drift_ai_jobs_repair ON drift_ai_jobs (repair_of) WHERE repair_of IS NOT NULL',
  'CREATE TABLE IF NOT EXISTS drift_ai_trials (user_hash TEXT PRIMARY KEY, started_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS drift_ai_flags (day TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (day, name))',
]

// ?1 id  ?2 token  ?3 user  ?4 period  ?5 now  ?6 task  ?7 model  ?8 credits  ?9 neurons
// ?10 repair_of  ?11 day  ?12 global cap  ?13 user cap  ?14 grant  ?15 oldest valid trial start
const USED = `(SELECT COALESCE(SUM(credits), 0) FROM drift_ai_jobs WHERE user_hash = ?3 AND period = ?4 AND NOT (status = 'reserved' AND created_at < ?5 - ${STALE_MS}))`
const RESERVE = `INSERT INTO drift_ai_jobs (id, token, user_hash, period, created_at, task, model, credits, neurons, status, repair_of)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'reserved', ?10
  WHERE NOT EXISTS (SELECT 1 FROM drift_ai_jobs WHERE id = ?1)
    AND NOT EXISTS (SELECT 1 FROM drift_ai_flags WHERE day = ?11 AND name = 'stop')
    AND NOT EXISTS (SELECT 1 FROM drift_ai_trials WHERE user_hash = ?3 AND started_at < ?15)
    AND NOT EXISTS (SELECT 1 FROM drift_ai_jobs WHERE user_hash = ?3 AND status = 'reserved' AND created_at > ?5 - ${IN_FLIGHT_MS})
    AND (SELECT COUNT(*) FROM drift_ai_jobs WHERE user_hash = ?3 AND (task = '${VOICE}') = (?6 = '${VOICE}') AND created_at > ?5 - 60000) < ${PER_MINUTE}
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?11) + ?9 <= ?12
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?11 AND user_hash = ?3) + ?9 <= ?13
    AND ${USED} + ?8 <= ?14
    AND (?10 IS NULL OR (
      EXISTS (SELECT 1 FROM drift_ai_jobs WHERE id = ?10 AND user_hash = ?3 AND status = 'done' AND task = 'site' AND credits > ${SHORT_REPLY_CREDITS} AND repair_of IS NULL AND created_at > ?5 - ${STALE_MS})
      AND NOT EXISTS (SELECT 1 FROM drift_ai_jobs WHERE repair_of = ?10)))`

export function creditLedger(db, env, now = () => new Date()) {
  const settings = creditSettings(env)
  const { globalCap, userCap } = limits(env)
  if (!settings) throw new Error('credit settings are not valid')
  let ready = null
  const setup = () => (ready ??= db.batch(SCHEMA.map(q => db.prepare(q))).catch(e => { ready = null; throw e }))
  const periodOf = t => (settings.reset === 'monthly' ? t.toISOString().slice(0, 7) : 'trial')
  // Monthly credits end with the month, so the expiry in days applies only to a one-time trial.
  const expires = settings.reset === 'none' && settings.expiryDays > 0

  async function read(user, t, task = 'advisor') {
    const [used, trial, usage, flags, busy, minute] = await db.batch([
      db.prepare(`SELECT COALESCE(SUM(credits), 0) AS n FROM drift_ai_jobs WHERE user_hash = ?1 AND period = ?2 AND NOT (status = 'reserved' AND created_at < ?3)`).bind(user, periodOf(t), t.getTime() - STALE_MS),
      db.prepare('SELECT started_at AS n FROM drift_ai_trials WHERE user_hash = ?1').bind(user),
      db.prepare('SELECT COALESCE(SUM(neurons), 0) AS total, COALESCE(SUM(CASE WHEN user_hash = ?2 THEN neurons END), 0) AS mine FROM drift_ai_usage WHERE day = ?1').bind(dayOf(t), user),
      db.prepare('SELECT name FROM drift_ai_flags WHERE day = ?1').bind(dayOf(t)),
      db.prepare(`SELECT COUNT(*) AS n FROM drift_ai_jobs WHERE user_hash = ?1 AND status = 'reserved' AND created_at > ?2`).bind(user, t.getTime() - IN_FLIGHT_MS),
      db.prepare('SELECT COUNT(*) AS n FROM drift_ai_jobs WHERE user_hash = ?1 AND created_at > ?2 AND (task = ?3) = (?4 = ?3)').bind(user, t.getTime() - 60_000, VOICE, task),
    ])
    const one = r => r.results[0]
    const startedAt = one(trial) ? Number(one(trial).n) : null
    return {
      used: Number(one(used).n),
      startedAt,
      expired: expires && startedAt !== null && startedAt < t.getTime() - settings.expiryDays * DAY_MS,
      total: Number(one(usage).total),
      mine: Number(one(usage).mine),
      flags: new Set(flags.results.map(r => String(r.name))),
      busy: Number(one(busy).n) > 0,
      minute: Number(one(minute).n),
    }
  }

  /** What to show the person. Nothing here starts the trial clock; the first answer does. */
  function balanceFrom(s) {
    const t = now()
    return {
      grant: settings.grant,
      used: Math.min(s.used, settings.grant),
      remaining: s.expired ? 0 : Math.max(0, settings.grant - s.used),
      expired: s.expired,
      expiresAt: expires && s.startedAt !== null ? new Date(s.startedAt + settings.expiryDays * DAY_MS).toISOString() : null,
      resetsAt: settings.reset === 'monthly' ? nextUtcMonth(t) : null,
    }
  }

  return {
    settings,
    userCap,

    async balance(userId) {
      await setup()
      return balanceFrom(await read(await hashUser(userId), now()))
    },

    /** Today's shared state: whether anything is left, and models Cloudflare refused today. */
    async today() {
      await setup()
      const day = dayOf(now())
      const [usage, flags] = await db.batch([
        db.prepare('SELECT COALESCE(SUM(neurons), 0) AS n FROM drift_ai_usage WHERE day = ?1').bind(day),
        db.prepare('SELECT name FROM drift_ai_flags WHERE day = ?1').bind(day),
      ])
      const names = flags.results.map(r => String(r.name))
      const left = globalCap - Number(usage.results[0].n)
      return {
        state: names.includes('stop') || left <= 0 ? 'used_up' : left < globalCap / 5 ? 'low' : 'ok',
        down: new Set(names.filter(n => n.startsWith('model:')).map(n => n.slice(6))),
      }
    },

    /** Remembers until 00:00 UTC that Cloudflare refused: 'stop' (allowance gone) or 'model:<alias>'. */
    async flag(name) {
      await setup()
      await db.prepare('INSERT OR IGNORE INTO drift_ai_flags (day, name) VALUES (?1, ?2)').bind(dayOf(now()), name).run()
    },

    /** All or nothing. Returns { ok: true, job } or { ok: false, reason, balance }. */
    async reserve({ userId, requestId, task, model, credits, neurons, repairOf = null }) {
      if (!Number.isInteger(credits) || credits < 0 || !Number.isInteger(neurons) || neurons <= 0) throw new Error('bad reservation')
      await setup()
      const t = now()
      const user = await hashUser(userId)
      // Scoped to the person, so one person's request id can't collide with or reveal another's.
      const id = `${user}:${requestId}`
      const parent = repairOf ? `${user}:${repairOf}` : null
      const token = crypto.randomUUID()
      const oldest = expires ? t.getTime() - settings.expiryDays * DAY_MS : 0
      const out = await db.batch([
        db.prepare('DELETE FROM drift_ai_usage WHERE day < ?1').bind(dayOf(t)),
        db.prepare('DELETE FROM drift_ai_flags WHERE day < ?1').bind(dayOf(t)),
        db.prepare(RESERVE).bind(id, token, user, periodOf(t), t.getTime(), task, model, credits, neurons, parent, dayOf(t), globalCap, userCap, settings.grant, oldest),
        db.prepare('INSERT INTO drift_ai_usage (day, user_hash, neurons) SELECT ?1, user_hash, neurons FROM drift_ai_jobs WHERE id = ?2 AND token = ?3').bind(dayOf(t), id, token),
        // Same transaction, and AUTOINCREMENT ids only go up, so the highest id is the row above.
        db.prepare('UPDATE drift_ai_jobs SET usage_id = (SELECT MAX(id) FROM drift_ai_usage) WHERE id = ?1 AND token = ?2').bind(id, token),
        db.prepare('INSERT OR IGNORE INTO drift_ai_trials (user_hash, started_at) SELECT user_hash, created_at FROM drift_ai_jobs WHERE id = ?1 AND token = ?2').bind(id, token),
        db.prepare('SELECT id FROM drift_ai_jobs WHERE id = ?1 AND token = ?2').bind(id, token),
      ])
      if (out[out.length - 1].results.length === 1) return { ok: true, job: { id, token } }

      // Refused, and nothing was written. This second read only explains why.
      const s = await read(user, t, task)
      const seen = await db.prepare('SELECT id FROM drift_ai_jobs WHERE id = ?1').bind(id).first()
      const reason = seen ? 'duplicate'
        : s.expired ? 'credits_expired'
          : s.used + credits > settings.grant ? 'credits_used_up'
            : s.busy ? 'busy'
              : s.minute >= PER_MINUTE ? 'too_fast'
                : s.flags.has('stop') || s.total + neurons > globalCap ? 'shared_limit'
                  : s.mine + neurons > userCap ? 'personal_daily_limit'
                    : parent ? 'repair_not_allowed' : 'try_again'
      return { ok: false, reason, balance: balanceFrom(s) }
    },

    /**
     * Closes a reservation once; a second call changes nothing.
     *   credits  what to keep, never more than was reserved; the rest goes back
     *   done     true when the person got a usable answer
     *   neurons  the real usage, 0 when the model never ran, or null to keep the full estimate
     */
    async settle(job, { credits, done, neurons = null }) {
      const n = neurons === null ? null : Math.max(0, Math.ceil(neurons))
      await db.batch([
        db.prepare(`UPDATE drift_ai_usage SET neurons = COALESCE(?3, neurons) WHERE id = (SELECT usage_id FROM drift_ai_jobs WHERE id = ?1 AND token = ?2 AND status = 'reserved')`).bind(job.id, job.token, n),
        db.prepare(`UPDATE drift_ai_jobs SET neurons = COALESCE(?3, neurons), credits = MIN(credits, ?4), status = ?5 WHERE id = ?1 AND token = ?2 AND status = 'reserved'`).bind(job.id, job.token, n, done ? Math.max(0, credits) : 0, done ? 'done' : 'refunded'),
      ])
    },
  }
}
