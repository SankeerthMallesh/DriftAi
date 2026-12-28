/**
 * Calendar saving on Cloudflare D1, for people signed in with Google.
 *
 *   GET    /api/calendar        every event of this person      200 [event]
 *   POST   /api/calendar        add one, or replace the copy already saved under `client_id`   201 event
 *   PATCH  /api/calendar/<id>   change some fields (PUT does the same)                         200 event · 404
 *   DELETE /api/calendar/<id>   remove it; also fine when it is already gone                   204
 *
 * Any answer other than those leaves the browser's own copy in place (src/api.ts), so every failure
 * here is a plain error status and never an empty list.
 *
 * `?v=2` is required. Pages built before calendar saving moved to Cloudflare drop events that the
 * old server had confirmed as soon as any server answers without them, and for those events the
 * browser holds the only copy. Such a page gets the same "offline" answer as before.
 *
 * Events are stored under a hash of the Google account ID; no name or email is stored with them.
 */
import { googleClientId } from '../auth/googleIdToken.js'
import { readLimited, sessionVerifier } from '../auth/session.js'

const CATEGORIES = ['revenue', 'payroll', 'rent', 'supplier', 'marketing', 'decision']
const SOURCES = ['manual', 'simulator', 'brief']
const MAX_AMOUNT = 10_000_000
const MAX_BODY_BYTES = 16_384
const ID_SHAPE = /^[\w.:-]{1,100}$/
export const MAX_EVENTS = 1000
/** Per person per day. D1's free plan has a daily write limit that the AI allowance also uses. */
export const MAX_DAILY_WRITES = 500

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS drift_calendar_events (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, client_id TEXT, date TEXT NOT NULL, title TEXT NOT NULL,
    category TEXT NOT NULL, amount REAL NOT NULL, notes TEXT NOT NULL, source TEXT NOT NULL,
    updated_at INTEGER NOT NULL)`,
  'CREATE UNIQUE INDEX IF NOT EXISTS drift_calendar_owner_client ON drift_calendar_events (owner, client_id)',
  'CREATE TABLE IF NOT EXISTS drift_calendar_writes (day TEXT NOT NULL, owner TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, owner))',
]
const OUT = 'id, date, title, category, amount, notes, source'
// A browser may know an event by its server ID or by the ID it gave the event before saving it.
const MATCH = 'owner = ?1 AND (id = ?2 OR client_id = ?2)'

function reply(status, data) {
  return new Response(data === undefined ? null : JSON.stringify(data), {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(data === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) },
  })
}
const fail = (status, error, message) => reply(status, { ok: false, error, message })

function realDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '0001-01-01') return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

const FIELDS = {
  date: v => (realDate(v) ? v : undefined),
  title: v => (typeof v === 'string' && v.trim() && v.length <= 200 ? v.trim() : undefined),
  category: v => (CATEGORIES.includes(v) ? v : undefined),
  amount: v => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_AMOUNT ? v : undefined),
  notes: v => (typeof v === 'string' && v.length <= 2000 ? v : undefined),
  source: v => (SOURCES.includes(v) ? v : undefined),
}
const DEFAULTS = { category: 'decision', amount: 0, notes: '', source: 'manual' }

/** The checked fields, or the name of the first one that is wrong. Unknown fields are ignored. */
export function readFields(body, { partial = false } = {}) {
  const out = {}
  for (const [name, check] of Object.entries(FIELDS)) {
    const given = body[name] ?? undefined
    if (given === undefined) {
      if (partial) continue
      if (!(name in DEFAULTS)) return { wrong: name }
      out[name] = DEFAULTS[name]
      continue
    }
    const value = check(given)
    if (value === undefined) return { wrong: name }
    out[name] = value
  }
  return { fields: out }
}

async function ownerHash(userId) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`drift-calendar:${userId}`))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const prepared = new WeakMap()
function setup(db) {
  let ready = prepared.get(db)
  if (!ready) {
    ready = db.batch(SCHEMA.map(q => db.prepare(q))).catch(e => { prepared.delete(db); throw e })
    prepared.set(db, ready)
  }
  return ready
}

/** Counts one write. False once this person has used up the day's. */
async function countWrite(db, owner, now) {
  const day = new Date(now).toISOString().slice(0, 10)
  const row = await db.prepare(`INSERT INTO drift_calendar_writes (day, owner, n) VALUES (?1, ?2, 1)
    ON CONFLICT (day, owner) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n`).bind(day, owner, MAX_DAILY_WRITES).first()
  if (row?.n === 1) await db.prepare('DELETE FROM drift_calendar_writes WHERE day < ?1').bind(day).run()
  return !!row
}

function update(db, owner, id, fields, now) {
  const names = Object.keys(fields)
  const sets = [...names.map((n, i) => `${n} = ?${i + 4}`), 'updated_at = ?3'].join(', ')
  return db.prepare(`UPDATE drift_calendar_events SET ${sets} WHERE ${MATCH} RETURNING ${OUT}`)
    .bind(owner, id, now, ...names.map(n => fields[n])).first()
}

function insert(db, owner, clientId, f, now) {
  // One statement, so two requests at once can't both pass the count or save the same event twice.
  return db.prepare(`INSERT INTO drift_calendar_events (id, owner, client_id, date, title, category, amount, notes, source, updated_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
    WHERE (SELECT COUNT(*) FROM drift_calendar_events WHERE owner = ?2) < ?11
    ON CONFLICT (owner, client_id) DO UPDATE SET date = excluded.date, title = excluded.title, category = excluded.category,
      amount = excluded.amount, notes = excluded.notes, source = excluded.source, updated_at = excluded.updated_at
    RETURNING ${OUT}`)
    .bind(`cal_${crypto.randomUUID()}`, owner, clientId, f.date, f.title, f.category, f.amount, f.notes, f.source, now, MAX_EVENTS).first()
}

/** `deps` carries the event ID and the platform's waitUntil; tests also replace the clock, the key cache and fetch. */
export async function handleCalendar(request, env, deps = {}) {
  const url = new URL(request.url)
  const db = env?.DRIFT_CALENDAR_DB ?? env?.DRIFT_USAGE_DB
  if (url.searchParams.get('v') !== '2' || !db?.prepare || !googleClientId(env)) {
    return fail(503, 'api_offline', 'Calendar saving is not available here. Events stay in this browser.')
  }
  const { method } = request
  const id = deps.id
  if (!(id === undefined ? ['GET', 'POST'] : ['PATCH', 'PUT', 'DELETE']).includes(method)) return fail(405, 'method', 'Not supported.')
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) return fail(403, 'origin', 'Not allowed from another site.')
  if (id !== undefined && !ID_SHAPE.test(id)) return fail(404, 'not_found', 'Calendar event not found.')

  try {
    const session = await sessionVerifier(env, deps.fetch, { now: deps.now, cache: deps.cache, waitUntil: deps.waitUntil })(request)
    if (!session) return fail(401, 'sign_in', 'Sign in to sync your calendar.')
    const now = (deps.now ?? Date.now)()
    const owner = await ownerHash(session.userId)

    let body
    let fields
    if (method !== 'GET' && method !== 'DELETE') {
      const raw = await readLimited(request, MAX_BODY_BYTES)
      if (raw === null) return fail(413, 'too_large', 'That event is too long.')
      try { body = JSON.parse(raw) } catch { /* handled below */ }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(422, 'invalid', 'Not a calendar event.')
      const read = readFields(body, { partial: method !== 'POST' })
      if (read.wrong) return fail(422, 'invalid', `Check the ${read.wrong}.`)
      fields = read.fields
      if (body.client_id != null && !(typeof body.client_id === 'string' && ID_SHAPE.test(body.client_id))) return fail(422, 'invalid', 'Check the client_id.')
    }

    await setup(db)
    if (method === 'GET') {
      const { results } = await db.prepare(`SELECT ${OUT} FROM drift_calendar_events WHERE owner = ?1 ORDER BY date, id`).bind(owner).all()
      return reply(200, results)
    }
    if (!(await countWrite(db, owner, now))) return fail(429, 'daily_limit', 'Too many calendar changes today.')
    if (method === 'DELETE') {
      await db.prepare(`DELETE FROM drift_calendar_events WHERE ${MATCH}`).bind(owner, id).run()
      return reply(204)
    }
    if (method === 'POST') {
      const clientId = body.client_id ?? null
      const row = (clientId && await update(db, owner, clientId, fields, now)) || await insert(db, owner, clientId, fields, now)
      return row ? reply(201, row) : fail(409, 'full', `A calendar holds up to ${MAX_EVENTS} events.`)
    }
    const row = await update(db, owner, id, fields, now)
    return row ? reply(200, row) : fail(404, 'not_found', 'Calendar event not found.')
  } catch {
    return fail(503, 'unavailable', 'Calendar saving is not available right now.')
  }
}
