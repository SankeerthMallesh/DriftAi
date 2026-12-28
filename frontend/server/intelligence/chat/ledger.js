/**
 * The advisor chat's daily allowance: the same number of credits for every signed-in person, back at
 * 00:00 UTC. Kept in the free D1 database (DRIFT_USAGE_DB).
 *
 * Every call also reserves its worst case in `drift_ai_usage`, the one table that free pictures, the
 * four-model AI and the older chat share, so all of them together stay under Cloudflare's free day.
 * The checks sit inside the INSERT, and D1 writes one at a time, so two requests can't both pass.
 *
 * Failing on purpose can't drain the pool: after a few answers that ran and were refunded, later
 * ones that day keep their credits.
 */
import { hashUser, limits } from '../freeCloudDeps.js'
import { nextUtcMidnight } from '../workersAi/credits.js'

export const DEFAULT_ALLOWANCE = 20
/** Most neurons one person's chat may take in a day, whatever their credits say. */
export const PERSON_NEURONS = 1200
export const FREE_FAILURES = 3
/** Two at once, so a person who stops one answer can ask again. Each is reserved in full either way. */
const AT_ONCE = 2
const IN_FLIGHT_MS = 2 * 60_000
const STALE_MS = 10 * 60_000
const PER_MINUTE = 8

/** Owner's daily credits per person. null means the setting has a mistake, which keeps the chat off. */
export function allowanceOf(env) {
  const v = env?.DRIFT_CHAT_DAILY_CREDITS
  if (v === undefined || v === null || v === '') return DEFAULT_ALLOWANCE
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : null
}

const dayOf = t => t.toISOString().slice(0, 10)
const SCHEMA = [
  // The first three match workersAi/credits.js and freeCloudDeps.js: whichever runs first creates them.
  'CREATE TABLE IF NOT EXISTS drift_ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, user_hash TEXT NOT NULL, neurons INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS drift_ai_usage_day_user ON drift_ai_usage (day, user_hash)',
  'CREATE TABLE IF NOT EXISTS drift_ai_flags (day TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (day, name))',
  `CREATE TABLE IF NOT EXISTS drift_chat_jobs (
    id TEXT PRIMARY KEY, token TEXT NOT NULL, user_hash TEXT NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL,
    kind TEXT NOT NULL, tier TEXT NOT NULL, model TEXT NOT NULL, advisor TEXT NOT NULL, credits INTEGER NOT NULL, neurons INTEGER NOT NULL,
    status TEXT NOT NULL, ran INTEGER NOT NULL DEFAULT 0, asked INTEGER NOT NULL DEFAULT 0, parent TEXT, usage_id INTEGER)`,
  'CREATE INDEX IF NOT EXISTS drift_chat_jobs_user ON drift_chat_jobs (user_hash, day)',
  'CREATE UNIQUE INDEX IF NOT EXISTS drift_chat_jobs_parent ON drift_chat_jobs (parent) WHERE parent IS NOT NULL',
]

// ?1 id  ?2 token  ?3 user  ?4 day  ?5 now  ?6 kind  ?7 tier  ?8 model  ?9 advisor  ?10 credits
// ?11 neurons  ?12 parent  ?13 allowance  ?14 site stop for this kind  ?15 person's cap on all AI
const RESERVE = `INSERT INTO drift_chat_jobs (id, token, user_hash, day, created_at, kind, tier, model, advisor, credits, neurons, status, parent)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'reserved', ?12
  WHERE NOT EXISTS (SELECT 1 FROM drift_chat_jobs WHERE id = ?1)
    AND NOT EXISTS (SELECT 1 FROM drift_ai_flags WHERE day = ?4 AND name = 'stop')
    AND (SELECT COUNT(*) FROM drift_chat_jobs WHERE user_hash = ?3 AND status = 'reserved' AND created_at > ?5 - ${IN_FLIGHT_MS}) < ${AT_ONCE}
    AND (SELECT COUNT(*) FROM drift_chat_jobs WHERE user_hash = ?3 AND created_at > ?5 - 60000) < ${PER_MINUTE}
    AND (SELECT COALESCE(SUM(credits), 0) FROM drift_chat_jobs WHERE user_hash = ?3 AND day = ?4 AND NOT (status = 'reserved' AND created_at < ?5 - ${STALE_MS})) + ?10 <= ?13
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_chat_jobs WHERE user_hash = ?3 AND day = ?4) + ?11 <= ${PERSON_NEURONS}
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?4 AND user_hash = ?3) + ?11 <= ?15
    AND (SELECT COALESCE(SUM(neurons), 0) FROM drift_ai_usage WHERE day = ?4) + ?11 <= ?14
    AND (?12 IS NULL OR (
      EXISTS (SELECT 1 FROM drift_chat_jobs WHERE id = ?12 AND user_hash = ?3 AND status = 'done' AND asked = 1 AND parent IS NULL AND created_at > ?5 - ${STALE_MS})
      AND NOT EXISTS (SELECT 1 FROM drift_chat_jobs WHERE parent = ?12)))`

export function chatLedger(db, env, now = () => new Date()) {
  const allowance = allowanceOf(env)
  if (allowance === null) throw new Error('chat settings are not valid')
  const { globalCap, userCap } = limits(env)
  let ready = null
  const setup = () => (ready ??= db.batch(SCHEMA.map(q => db.prepare(q))).catch(e => { ready = null; throw e }))

  async function read(user, t) {
    const [mine, usage, flags] = await db.batch([
      db.prepare(`SELECT COALESCE(SUM(CASE WHEN NOT (status = 'reserved' AND created_at < ?3) THEN credits END), 0) AS credits, COALESCE(SUM(neurons), 0) AS neurons,
        COALESCE(SUM(status = 'reserved' AND created_at > ?4), 0) AS busy, COALESCE(SUM(created_at > ?5), 0) AS minute
        FROM drift_chat_jobs WHERE user_hash = ?1 AND day = ?2`).bind(user, dayOf(t), t.getTime() - STALE_MS, t.getTime() - IN_FLIGHT_MS, t.getTime() - 60_000),
      db.prepare('SELECT COALESCE(SUM(neurons), 0) AS total, COALESCE(SUM(CASE WHEN user_hash = ?2 THEN neurons END), 0) AS mine FROM drift_ai_usage WHERE day = ?1').bind(dayOf(t), user),
      db.prepare('SELECT name FROM drift_ai_flags WHERE day = ?1').bind(dayOf(t)),
    ])
    const m = mine.results[0], u = usage.results[0]
    return { used: Number(m.credits), chat: Number(m.neurons), busy: Number(m.busy) >= AT_ONCE, minute: Number(m.minute), total: Number(u.total), mine: Number(u.mine), flags: new Set(flags.results.map(r => String(r.name))) }
  }
  const balanceFrom = (s, t) => ({ allowance, used: Math.min(s.used, allowance), remaining: Math.max(0, allowance - s.used), resetsAt: nextUtcMidnight(t) })

  return {
    allowance,
    siteStop: share => Math.floor(globalCap * share),
    personCap: Math.min(PERSON_NEURONS, userCap),
    async balance(userId) {
      await setup()
      const t = now()
      return balanceFrom(await read(await hashUser(userId), t), t)
    },
    /** Shared state for today: neurons used by everyone, and what Cloudflare refused. */
    async today() {
      await setup()
      const s = await read('', now())
      return { total: s.total, stopped: s.flags.has('stop'), down: new Set([...s.flags].filter(n => n.startsWith('model:')).map(n => n.slice(6))) }
    },
    async flag(name) {
      await setup()
      await db.prepare('INSERT OR IGNORE INTO drift_ai_flags (day, name) VALUES (?1, ?2)').bind(dayOf(now()), name).run()
    },
    /** The paid question a follow-up belongs to. Only its owner can see it. */
    async parentOf(userId, requestId) {
      await setup()
      const row = await db.prepare(`SELECT tier, model, advisor FROM drift_chat_jobs WHERE id = ?1 AND status = 'done' AND asked = 1`).bind(`${await hashUser(userId)}:${requestId}`).first()
      return row ? { tier: String(row.tier), model: String(row.model), advisor: String(row.advisor) } : null
    },
    async reserve({ userId, requestId, kind, tier = '', model, advisor = '', credits, neurons, stop, parent = null }) {
      if (!Number.isInteger(credits) || credits < 0 || !Number.isInteger(neurons) || neurons <= 0) throw new Error('bad reservation')
      await setup()
      const t = now(), day = dayOf(t), user = await hashUser(userId), token = crypto.randomUUID()
      const id = `${user}:${requestId}`, above = parent ? `${user}:${parent}` : null
      const out = await db.batch([
        db.prepare('DELETE FROM drift_ai_usage WHERE day < ?1').bind(day),
        db.prepare('DELETE FROM drift_ai_flags WHERE day < ?1').bind(day),
        db.prepare('DELETE FROM drift_chat_jobs WHERE day < ?1').bind(dayOf(new Date(t.getTime() - 86_400_000))),
        db.prepare(RESERVE).bind(id, token, user, day, t.getTime(), kind, tier, model, advisor, credits, neurons, above, allowance, stop, userCap),
        db.prepare('INSERT INTO drift_ai_usage (day, user_hash, neurons) SELECT day, user_hash, neurons FROM drift_chat_jobs WHERE id = ?1 AND token = ?2').bind(id, token),
        // Same transaction, and AUTOINCREMENT ids only go up, so the highest id is the row above.
        db.prepare('UPDATE drift_chat_jobs SET usage_id = (SELECT MAX(id) FROM drift_ai_usage) WHERE id = ?1 AND token = ?2').bind(id, token),
        db.prepare('SELECT id FROM drift_chat_jobs WHERE id = ?1 AND token = ?2').bind(id, token),
      ])
      if (out[out.length - 1].results.length === 1) return { ok: true, job: { id, token, user, day } }
      // Refused, and nothing was written. This second read only explains why.
      const s = await read(user, t)
      const seen = await db.prepare('SELECT id FROM drift_chat_jobs WHERE id = ?1').bind(id).first()
      const reason = seen ? 'duplicate' : s.busy ? 'busy' : s.minute >= PER_MINUTE ? 'too_fast'
        : s.used + credits > allowance ? 'allowance_used_up'
          : s.flags.has('stop') || s.total + neurons > stop ? 'shared_limit'
            : s.chat + neurons > PERSON_NEURONS || s.mine + neurons > userCap ? 'personal_limit'
              : parent ? 'follow_up_not_allowed' : 'try_again'
      return { ok: false, reason, balance: balanceFrom(s, t) }
    },
    /**
     * Closes a reservation once and returns the credits kept.
     *   done     the person got a usable answer
     *   ran      a model did the work, whatever came of it
     *   neurons  real usage, 0 when nothing ran, or null to keep the full estimate
     */
    async settle(job, { credits, done, ran, neurons = null, asked = false, model = null }) {
      const n = neurons === null ? null : Math.max(0, Math.ceil(neurons))
      const out = await db.batch([
        db.prepare(`UPDATE drift_ai_usage SET neurons = COALESCE(?3, neurons) WHERE id = (SELECT usage_id FROM drift_chat_jobs WHERE id = ?1 AND token = ?2 AND status = 'reserved')`).bind(job.id, job.token, n),
        db.prepare(`UPDATE drift_chat_jobs SET neurons = COALESCE(?3, neurons), ran = ?4, asked = ?5, model = COALESCE(?6, model),
          credits = CASE WHEN ?7 = 1 THEN MIN(credits, ?8)
            WHEN ?4 = 1 AND (SELECT COUNT(*) FROM drift_chat_jobs WHERE user_hash = ?9 AND day = ?10 AND status = 'refunded' AND ran = 1) >= ${FREE_FAILURES} THEN credits
            ELSE 0 END,
          status = CASE WHEN ?7 = 1 THEN 'done' ELSE 'refunded' END
          WHERE id = ?1 AND token = ?2 AND status = 'reserved'`).bind(job.id, job.token, n, ran ? 1 : 0, asked ? 1 : 0, model, done ? 1 : 0, Math.max(0, credits), job.user, job.day),
        db.prepare('SELECT credits FROM drift_chat_jobs WHERE id = ?1').bind(job.id),
      ])
      return Number(out[2].results[0]?.credits ?? 0)
    },
  }
}
