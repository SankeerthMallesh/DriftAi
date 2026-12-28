/**
 * Calendar saving on Cloudflare: the real route file and SQL against SQLite (node:sqlite) behind a
 * small D1-shaped adapter, with sign-in tokens from a stand-in for Google; and the browser's sync.
 */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { describe, test } from 'node:test'
// @ts-expect-error plain JS module without types
import { keyCache } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { SESSION_COOKIE } from '../../server/auth/session.js'
// @ts-expect-error plain JS module without types
import { handleCalendar, MAX_DAILY_WRITES, MAX_EVENTS } from '../../server/calendar/calendar.js'
import { needsUpload, syncCalendar } from '../../src/calendarSync.ts'
import type { CalendarEvent } from '../../src/types.ts'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

const ORIGIN = 'https://drift.example'
const NOW = Date.parse('2026-12-27T12:00:00Z')
const key = await makeKey()
const google = fakeGoogle([key])
const cache = keyCache()
const pat = await signToken(key, claimsAt(NOW))
const sam = await signToken(key, claimsAt(NOW, { sub: '208000000000000000043' }))
const EVENT = { date: '2027-01-15', title: 'Rent', category: 'rent', amount: -2400.5, notes: 'January', source: 'manual' }

function fakeD1() {
  const db = new DatabaseSync(':memory:')
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => db.prepare(sql).run(...(args as never[])),
    exec: () => db.prepare(sql).run(...(args as never[])),
  })
  return { prepare: (sql: string) => stmt(sql), batch: async (l: { exec: () => unknown }[]) => l.map(s => s.exec()), raw: db }
}

function site(extra: Record<string, unknown> = {}) {
  const db = fakeD1()
  const env = { GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: db, ...extra }
  const call = async (method: string, id?: string, body?: unknown, { who = pat, origin = ORIGIN, v = '?v=2' }: { who?: string | null; origin?: string; v?: string } = {}) => {
    const headers: Record<string, string> = { ...(who ? { cookie: `${SESSION_COOKIE}=${who}` } : {}), ...(method === 'GET' ? {} : { origin }) }
    const request = new Request(`${ORIGIN}/api/calendar${id ? '/' + id : ''}${v}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    const r: Response = await handleCalendar(request, env, { id, now: () => NOW, cache, fetch: google.fetch })
    const text = await r.text()
    return { status: r.status, data: text ? JSON.parse(text) : null, headers: r.headers }
  }
  return { db, call }
}

describe('calendar route', () => {
  test('adds, lists, changes and removes an event', async () => {
    const { call } = site()
    assert.deepEqual((await call('GET')).data, [])
    const made = await call('POST', undefined, EVENT)
    assert.equal(made.status, 201)
    const { id, ...rest } = made.data
    assert.match(id, /^cal_/)
    assert.deepEqual(rest, EVENT)
    const changed = await call('PATCH', id, { amount: 0, title: '  Rent paid ' })
    assert.deepEqual(changed.data, { ...EVENT, id, amount: 0, title: 'Rent paid' })
    assert.deepEqual((await call('GET')).data, [changed.data])
    assert.equal((await call('DELETE', id)).status, 204)
    assert.deepEqual((await call('GET')).data, [])
    assert.equal((await call('DELETE', id)).status, 204, 'already gone is fine')
    assert.equal((await call('PATCH', id, { amount: 1 })).status, 404)
  })

  test('one person can never see, change or remove another’s events', async () => {
    const { call } = site()
    const { id } = (await call('POST', undefined, { ...EVENT, client_id: 'local-1' })).data
    assert.deepEqual((await call('GET', undefined, undefined, { who: sam })).data, [])
    assert.equal((await call('PATCH', id, { title: 'Hi' }, { who: sam })).status, 404)
    await call('DELETE', id, undefined, { who: sam })
    const other = (await call('POST', undefined, { ...EVENT, title: 'Sam', client_id: 'local-1' }, { who: sam })).data
    assert.notEqual(other.id, id)
    assert.deepEqual((await call('GET')).data.map((e: CalendarEvent) => e.title), ['Rent'])
  })

  test('uploading the same event twice, even at once, keeps one with the latest details', async () => {
    const { call } = site()
    await Promise.all([call('POST', undefined, { ...EVENT, client_id: 'local-1' }), call('POST', undefined, { ...EVENT, client_id: 'local-1' })])
    const again = (await call('POST', undefined, { ...EVENT, title: 'New', client_id: 'local-1' })).data
    await call('POST', undefined, { ...EVENT, title: 'Newer', client_id: again.id })
    assert.deepEqual((await call('GET')).data.map((e: CalendarEvent) => [e.id, e.title]), [[again.id, 'Newer']])
  })

  test('refuses signed-out people, forged sign-ins, other sites and unknown methods', async () => {
    const { call } = site()
    const forged = await signToken(await makeKey(key.kid), claimsAt(NOW))
    assert.equal((await call('GET', undefined, undefined, { who: null })).status, 401)
    assert.equal((await call('GET', undefined, undefined, { who: forged })).status, 401)
    assert.equal((await call('POST', undefined, EVENT, { origin: 'https://evil.example' })).status, 403)
    assert.equal((await call('DELETE')).status, 405, 'no way to remove everything at once')
  })

  test('stays offline for pages from before the move, and without its settings', async () => {
    const old = await site().call('GET', undefined, undefined, { v: '' })
    assert.equal(old.status, 503)
    assert.equal(old.data.error, 'api_offline')
    assert.equal((await site({ DRIFT_USAGE_DB: undefined }).call('GET')).status, 503)
    assert.equal((await site({ GOOGLE_CLIENT_ID: undefined }).call('GET')).status, 503)
  })

  test('a broken database is an error, never an empty calendar', async () => {
    const broken = { prepare: () => ({}), batch: async () => { throw new Error('D1 down') } }
    assert.equal((await site({ DRIFT_USAGE_DB: broken }).call('GET')).status, 503)
  })

  test('refuses events the calendar could not show', async () => {
    const { call } = site()
    for (const bad of [{ date: '2027-02-30' }, { date: '0000-01-01' }, { date: undefined }, { title: '   ' }, { title: 'x'.repeat(201) }, { category: 'gifts' }, { amount: '5' }, { amount: 1e8 }, { notes: 'x'.repeat(2001) }, { source: 'x' }, { client_id: 'a b' }]) {
      assert.equal((await call('POST', undefined, { ...EVENT, ...bad })).status, 422, JSON.stringify(bad).slice(0, 60))
    }
    assert.equal((await call('POST', undefined, 'nonsense')).status, 422)
    assert.equal((await call('POST', undefined, 'x'.repeat(20_000))).status, 413)
  })

  test('has a limit on events and on changes in a day', async () => {
    const { call, db } = site()
    const first = (await call('POST', undefined, { ...EVENT, client_id: 'local-1' })).data
    const { owner } = db.raw.prepare('SELECT owner FROM drift_calendar_events').get() as { owner: string }
    assert.match(owner, /^[0-9a-f]{64}$/, 'the Google ID itself is not stored')
    const add = db.raw.prepare("INSERT INTO drift_calendar_events VALUES (?, ?, NULL, '2027-01-01', 'x', 'rent', 0, '', 'manual', 0)")
    for (let i = 1; i < MAX_EVENTS; i++) add.run(`cal_${i}`, owner)
    assert.equal((await call('POST', undefined, EVENT)).status, 409)
    assert.equal((await call('POST', undefined, { ...EVENT, client_id: 'local-1' })).data.id, first.id, 'a full calendar can still be edited')
    db.raw.prepare('UPDATE drift_calendar_writes SET n = ?').run(MAX_DAILY_WRITES)
    assert.equal((await call('PATCH', first.id, { amount: 1 })).status, 429)
    assert.equal((await call('GET')).status, 200)
  })
})

describe('calendar sync in the browser', () => {
  const ev = (id: string, syncState?: CalendarEvent['syncState'], title = id): CalendarEvent => ({ id, date: '2027-01-01', title, category: 'rent', amount: 1, syncState })
  /** A server holding `rows`; `fails` names events it refuses. */
  function server(rows: CalendarEvent[], fails: string[] = []) {
    const sent: string[] = []
    return {
      sent,
      list: async () => rows.map(({ syncState: _, ...e }) => e as CalendarEvent),
      upload: async (e: CalendarEvent) => {
        sent.push(e.id)
        if (fails.includes(e.id)) return null
        const { syncState: _, ...plain } = e
        const row = { ...plain, id: e.id.startsWith('cal_') ? e.id : `cal_${e.id}` } as CalendarEvent
        const at = rows.findIndex(r => r.id === row.id)
        if (at < 0) rows.push(row)
        else rows[at] = row
        return row
      },
    }
  }
  const ids = (l: CalendarEvent[]) => l.map(e => `${e.id}:${e.syncState}`).sort()

  test('events the retired server had confirmed are uploaded, not dropped', async () => {
    const s = server([])
    const r = await syncCalendar([ev('9f3c', 'confirmed')], s.upload, s.list)
    assert.deepEqual(ids(r.events), ['cal_9f3c:confirmed'])
  })

  test('uploads unsaved events; signed-out events and examples stay in the browser', async () => {
    const s = server([ev('cal_a')])
    const r = await syncCalendar([ev('local-1', 'unconfirmed'), ev('local-2', 'device'), ev('seed-1')], s.upload, s.list)
    assert.deepEqual(s.sent, ['local-1'])
    assert.deepEqual(ids(r.events), ['cal_a:confirmed', 'cal_local-1:confirmed', 'local-2:device', 'seed-1:device'])
  })

  test('an event deleted on another device goes; an unsaved change to one is kept', async () => {
    const s = server([])
    assert.deepEqual((await syncCalendar([ev('cal_a', 'confirmed')], s.upload, s.list)).events, [])
    const kept = await syncCalendar([ev('cal_a', 'unconfirmed', 'Edited')], s.upload, s.list)
    assert.equal(kept.events[0].title, 'Edited')
  })

  test('one refused event does not hold back the others, and stays', async () => {
    const s = server([], ['local-1'])
    const r = await syncCalendar([ev('local-1', 'unconfirmed'), ev('local-2', 'unconfirmed')], s.upload, s.list)
    assert.deepEqual(ids(r.events), ['cal_local-2:confirmed', 'local-1:unconfirmed'])
  })

  test('with the server down nothing is sent or lost', async () => {
    const s = server([])
    const local = [ev('9f3c', 'confirmed'), ev('local-1', 'unconfirmed')]
    const r = await syncCalendar(local, s.upload, async () => null)
    assert.deepEqual(r, { events: local, read: false })
    assert.deepEqual(s.sent, [])
    const many = Array.from({ length: 9 }, (_, i) => ev(`local-${i}`, 'unconfirmed'))
    const cut = server([], many.map(e => e.id))
    assert.equal((await syncCalendar(many, cut.upload, cut.list)).events.length, 9)
    assert.equal(cut.sent.length, 3, 'stops after three failures in a row')
  })

  test('needsUpload', () => {
    assert.equal(needsUpload(ev('cal_a', 'confirmed')), false)
    assert.equal(needsUpload(ev('cal_a', 'unconfirmed')), true)
  })
})
