/**
 * Saves a signed-in person's calendar entries and their latest plan, so they outlive one browser.
 *
 *   GET    /api/calendar        the person's entries           200 [entry]
 *   POST   /api/calendar        add one                        201 entry
 *   PATCH  /api/calendar/<id>   change one (PUT works too)     200 entry · 404
 *   DELETE /api/calendar/<id>   remove one                     204, also when it is already gone; takes the entry's client_id too
 *   GET    /api/plan            the latest saved plan          200 { version, plan } (version 0, plan null when none)
 *   PUT    /api/plan            save it { plan, base }         200 { version } · 409 { version, plan } when another device saved since
 *
 * Every request names the account its page was opened for (x-drift-account). It never chooses the account:
 * the verified sign-in does that, and a request that names another one, or none, is refused.
 *
 * Kept in the free D1 database the AI allowance already uses (DRIFT_USAGE_DB), in tables of its own.
 * Without that database or a verified sign-in, nothing is read or written. The person is stored as a
 * hash, never as an email or Google number, and nothing here logs what they wrote.
 *
 * D1's free plan answers with errors past its daily limits; it never bills. The limits below stay well
 * inside it, so a busy calendar can't use up the writes that the AI allowance needs.
 */
import { LIMITS, TEMPLATES } from '../../src/fallbackEngine.ts'
import { CALENDAR_CATEGORIES, CALENDAR_SOURCES } from '../../src/types.ts'
import { readLimited, sessionVerifier } from '../auth/session.js'

export const MAX_ENTRIES = 500
/** Changes one person, and everyone together, may save in a day. A change writes at most four rows, and the day's first also clears yesterday's counts. */
export const PERSON_CHANGES = 400
export const SITE_CHANGES = 8000
const MAX_BODY = 32 * 1024
const TYPES = [...TEMPLATES.map(t => t.business_type), 'other']
const FIELDS = 'id, date, title, category, amount, notes, source, client_id'

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS drift_calendar (
    who TEXT NOT NULL, id TEXT NOT NULL, date TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL,
    notes TEXT NOT NULL, source TEXT NOT NULL, client_id TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (who, id)) WITHOUT ROWID`,
  // Deleted entries by id only, so a late or repeated add can't bring one back.
  'CREATE TABLE IF NOT EXISTS drift_calendar_gone (who TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (who, id)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS drift_plans (who TEXT PRIMARY KEY, plan TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS drift_saved_changes (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who)) WITHOUT ROWID',
]

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const reply = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: HEADERS })
const fail = (status, error) => reply(status, { ok: false, error })

const chars = s => [...s].length
function realDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '0001') return false
  const d = new Date(v + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v
}
const text = v => v.replaceAll('\0', '')
const CHECKS = {
  date: v => (realDate(v) ? v : undefined),
  title: v => { const t = typeof v === 'string' ? text(v).trim() : ''; return t && chars(t) <= 200 ? t : undefined },
  category: v => (CALENDAR_CATEGORIES.includes(v) ? v : undefined),
  amount: v => (typeof v === 'number' && Math.abs(v) <= 10_000_000 ? v : undefined),
  notes: v => (typeof v === 'string' && chars(v) <= 2000 ? text(v) : undefined),
  source: v => (CALENDAR_SOURCES.includes(v) ? v : undefined),
}
/** The entry's fields, checked; null when one is wrong. `whole` fills what a new entry may leave out. */
function entryFrom(body, whole) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const given = whole ? { category: 'decision', amount: 0, notes: '', source: 'manual', ...body } : body
  const out = {}
  for (const k of Object.keys(CHECKS)) {
    if (given[k] === undefined || given[k] === null) { if (whole) return null; continue }
    out[k] = CHECKS[k](given[k])
    if (out[k] === undefined) return null
  }
  return out
}

function inputsFrom(v) {
  if (!v || typeof v !== 'object') return null
  const out = {}
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    if (typeof v[k] !== 'number' || !(v[k] >= lo && v[k] <= hi) || (k === 'capacity_per_worker' && !Number.isInteger(v[k]))) return null
    out[k] = v[k]
  }
  return out
}
/** Only the numbers and choices. The business name is never kept here, whatever was sent. */
function planFrom(v) {
  const A = inputsFrom(v?.plans?.A), B = inputsFrom(v?.plans?.B)
  if (!A || !B || !TYPES.includes(v.type) || typeof v.comparing !== 'boolean' || !['A', 'B'].includes(v.active)) return null
  return { type: v.type, plans: { A, B }, comparing: v.comparing, active: v.active }
}

const ID = /^ev-[0-9a-f]{32}$/
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
/** Whose rows these are. Changing this would cut everyone off from what they saved; a test pins it. */
export const ownerKey = userId => sha256('drift-saved:' + userId)
const CLIENT_ID = /^[-\w]{8,64}$/
/** The same unsaved entry always gets the same id, so sending it twice after a lost answer can't make two. */
const idFor = async (who, clientId) => 'ev-' + (clientId ? (await sha256(`${who}|${clientId}`)).slice(0, 32) : hex(crypto.getRandomValues(new Uint8Array(16))))

/** Every change runs as one D1 transaction: count it, then make it only if both counts allow. ?1 day, ?2 person. */
const ALLOWED = `(SELECT n FROM drift_saved_changes WHERE day = ?1 AND who = ?2) <= ${PERSON_CHANGES} AND (SELECT n FROM drift_saved_changes WHERE day = ?1 AND who = '*') <= ${SITE_CHANGES}`
async function change(db, day, who, [sql, ...args], after, ...also) {
  const results = await db.batch([
    db.prepare('DELETE FROM drift_saved_changes WHERE day < ?1').bind(day),
    // Counting stops one past the limit, so refused tries stop writing too.
    db.prepare(`INSERT INTO drift_saved_changes (day, who, n) SELECT ?1, ?2, 1 WHERE COALESCE((SELECT n FROM drift_saved_changes WHERE day = ?1 AND who = '*'), 0) <= ${SITE_CHANGES}
      ON CONFLICT (day, who) DO UPDATE SET n = n + 1 WHERE n <= ${PERSON_CHANGES}`).bind(day, who),
    db.prepare(`INSERT INTO drift_saved_changes (day, who, n) SELECT ?1, '*', 1 WHERE (SELECT n FROM drift_saved_changes WHERE day = ?1 AND who = ?2) <= ${PERSON_CHANGES}
      ON CONFLICT (day, who) DO UPDATE SET n = n + 1 WHERE n <= ${SITE_CHANGES}`).bind(day, who),
    db.prepare(sql).bind(day, who, ...args),
    ...also.map(([q, ...a]) => db.prepare(q).bind(day, who, ...a)),
    db.prepare(`SELECT COALESCE(${ALLOWED}, 0) AS allowed, ${after[0]}`).bind(day, who, ...after.slice(1)),
  ])
  return { made: results[3].results?.[0] ?? null, state: results.at(-1).results[0] }
}

/** Only a finished setup is remembered. Waiting on another request's work could hang if that request was cancelled. */
const ready = new WeakSet()
async function setup(db) {
  if (ready.has(db)) return
  await db.batch(SCHEMA.map(q => db.prepare(q)))
  ready.add(db)
}

export async function handleSaved(request, env, deps = {}) {
  const now = deps.now ?? (() => Date.now()), url = new URL(request.url), method = request.method
  const [, , kind, id, extra] = url.pathname.replace(/\/$/, '').split('/')
  const allowed = kind === 'plan' ? (id ? null : ['GET', 'PUT']) : kind === 'calendar' ? (id ? ['PATCH', 'PUT', 'DELETE'] : ['GET', 'POST']) : null
  if (!allowed || extra) return fail(404, 'not_found')
  if (!allowed.includes(method)) return fail(405, 'method_not_allowed')
  if (method !== 'GET' && request.headers.get('origin') !== url.origin) return fail(403, 'wrong_origin')
  const db = env?.DRIFT_USAGE_DB
  if (typeof db?.batch !== 'function') return fail(503, 'saving_unavailable')

  let person
  try {
    person = await sessionVerifier(env, deps.fetch, { now, cache: deps.cache, waitUntil: deps.waitUntil })(request)
  } catch { return fail(503, 'saving_unavailable') }
  if (!person) return fail(401, 'sign_in')
  if (request.headers.get('x-drift-account') !== person.userId) return fail(409, 'other_account')

  let body
  if (method !== 'GET' && method !== 'DELETE') {
    const raw = await readLimited(request, MAX_BODY).catch(() => null)
    if (raw === null) return fail(413, 'too_large')
    try { body = JSON.parse(raw) } catch { return fail(400, 'not_valid') }
  }
  try {
    const who = await ownerKey(person.userId), at = now(), day = new Date(at).toISOString().slice(0, 10)
    await setup(db)
    return kind === 'plan' ? await plan() : await calendar()

    async function plan() {
      const current = row => ({ version: row?.version ?? 0, plan: row ? JSON.parse(row.plan) : null })
      if (method === 'GET') return reply(200, current(await db.prepare('SELECT plan, version FROM drift_plans WHERE who = ?1').bind(who).first()))
      const next = planFrom(body?.plan), base = body?.base
      if (!next || !Number.isInteger(base) || base < 0) return fail(400, 'not_valid')
      // Saved only over the version this device last saw. The very same plan again is not a clash, and with no
      // plan in the account there is nothing to lose. Versions follow the clock, so one is never used twice,
      // not even after the database was restored to an earlier day.
      const { made, state } = await change(db, day, who, [`INSERT INTO drift_plans (who, plan, version, updated_at) SELECT ?2, ?3, ?5, ?5
          WHERE ${ALLOWED} AND NOT EXISTS (SELECT 1 FROM drift_plans WHERE who = ?2 AND version <> ?4 AND plan <> ?3)
        ON CONFLICT (who) DO UPDATE SET version = CASE WHEN plan = excluded.plan THEN version ELSE MAX(version + 1, excluded.version) END, plan = excluded.plan, updated_at = excluded.updated_at RETURNING version`,
        JSON.stringify(next), base, at], ['(SELECT plan FROM drift_plans WHERE who = ?2) AS plan, (SELECT version FROM drift_plans WHERE who = ?2) AS version'])
      if (made) return reply(200, { version: made.version })
      if (!state.allowed) return fail(429, 'daily_limit')
      return reply(409, { ok: false, error: 'newer_plan', ...current(state.plan ? state : null) })
    }

    async function calendar() {
      if (method === 'GET') {
        const { results } = await db.prepare(`SELECT ${FIELDS} FROM drift_calendar WHERE who = ?1 ORDER BY date, id LIMIT ${MAX_ENTRIES}`).bind(who).all()
        return reply(200, results)
      }
      if (method === 'DELETE') {
        if (!ID.test(id) && !CLIENT_ID.test(id)) return reply(204)
        const key = ID.test(id) ? id : await idFor(who, id)
        const { state } = await change(db, day, who, [`DELETE FROM drift_calendar WHERE who = ?2 AND id = ?3 AND ${ALLOWED}`, key], ['1 AS ok'],
          [`INSERT INTO drift_calendar_gone (who, id) SELECT ?2, ?3 WHERE ${ALLOWED} ON CONFLICT DO NOTHING`, key])
        return state.allowed ? reply(204) : fail(429, 'daily_limit')
      }
      if (id !== undefined && !ID.test(id)) return fail(404, 'not_found')
      const e = entryFrom(body, method === 'POST')
      if (!e) return fail(400, 'not_valid')
      const values = [e.date ?? null, e.title ?? null, e.category ?? null, e.amount ?? null, e.notes ?? null, e.source ?? null, at]
      if (method === 'POST') {
        const clientId = typeof body.client_id === 'string' && CLIENT_ID.test(body.client_id) ? body.client_id : '', key = await idFor(who, clientId)
        // Sent again after a lost answer: what the account has is kept and returned, as it may have been changed since.
        const { made, state } = await change(db, day, who, [`INSERT INTO drift_calendar (who, ${FIELDS}, updated_at) SELECT ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?11, ?10
            WHERE ${ALLOWED} AND NOT EXISTS (SELECT 1 FROM drift_calendar_gone WHERE who = ?2 AND id = ?3)
              AND ((SELECT COUNT(*) FROM drift_calendar WHERE who = ?2) < ${MAX_ENTRIES} OR EXISTS (SELECT 1 FROM drift_calendar WHERE who = ?2 AND id = ?3))
          ON CONFLICT (who, id) DO UPDATE SET id = id RETURNING ${FIELDS}`, key, ...values, clientId], ['EXISTS (SELECT 1 FROM drift_calendar_gone WHERE who = ?2 AND id = ?3) AS gone', key])
        return made ? reply(201, made) : !state.allowed ? fail(429, 'daily_limit') : state.gone ? fail(404, 'not_found') : fail(409, 'calendar_full')
      }
      const { made, state } = await change(db, day, who, [`UPDATE drift_calendar SET date = COALESCE(?4, date), title = COALESCE(?5, title), category = COALESCE(?6, category),
          amount = COALESCE(?7, amount), notes = COALESCE(?8, notes), source = COALESCE(?9, source), updated_at = ?10
        WHERE who = ?2 AND id = ?3 AND ${ALLOWED} RETURNING ${FIELDS}`, id, ...values], ['1 AS ok'])
      return made ? reply(200, made) : state.allowed ? fail(404, 'not_found') : fail(429, 'daily_limit')
    }
  } catch {
    // The tables are looked for again next time: a restored database may be from before they existed.
    ready.delete(db)
    return fail(503, 'saving_unavailable')
  }
}
