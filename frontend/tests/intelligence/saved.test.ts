/** Saving to an account, end to end against a real SQLite database. No request leaves this machine and no real account is used. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
// @ts-expect-error plain JS module without types
import { keyCache } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { handleSaved, MAX_ENTRIES, ownerKey, PERSON_CHANGES, SITE_CHANGES } from '../../server/saved/handler.js'
import { TEMPLATES } from '../../src/fallbackEngine.ts'
import { CALENDAR_CATEGORIES, CALENDAR_SOURCES } from '../../src/types.ts'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

type Json = Record<string, any>
const SITE = 'https://driftai.example', NOW = Date.UTC(2026, 11, 27, 12), signer = await makeKey()
const RENT = { date: '2026-12-30', title: 'Rent', category: 'rent', amount: -1200.5, notes: 'Unit 4', source: 'manual' }
const PLAN = { type: 'cafe', plans: { A: TEMPLATES[0].inputs, B: { ...TEMPLATES[0].inputs, avg_price: 6 } }, comparing: true, active: 'B' }

/** D1's shape over node:sqlite. A batch is one transaction, as on D1. */
function database() {
  const db = new DatabaseSync(':memory:')
  let calls = 0, broken = false
  const exec = (sql: string, args: unknown[]) => { calls++; if (broken) throw new Error('D1_ERROR: limit reached'); return db.prepare(sql).all(...(args as never[])) as Json[] }
  const stmt = (sql: string, args: unknown[] = []): Json => ({
    sql, args, bind: (...a: unknown[]) => stmt(sql, a),
    // Only the parameters a statement names are given to it, which is what D1's own numbering does.
    run_: () => exec(sql, args.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map(m => +m[1])))),
    first: async () => stmt(sql, args).run_()[0] ?? null, all: async () => ({ results: stmt(sql, args).run_() }),
  })
  return {
    prepare: (sql: string) => stmt(sql), rows: (sql: string) => db.prepare(sql).all() as Json[], run: (sql: string) => db.exec(sql), calls: () => calls, breaks: (v: boolean) => { broken = v },
    batch: async (list: Json[]) => { db.exec('BEGIN'); try { const out = list.map(s => ({ results: s.run_() })); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e } },
  }
}
function site(change: Json = {}) {
  const db = database(), google = fakeGoogle([signer]), cache = keyCache()
  let clock = NOW
  const env: Json = { GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_USAGE_DB: db, ...change }
  const ask = async (method: string, path: string, { as, body, raw, origin = SITE, token, account = as }: { as?: string; body?: unknown; raw?: string; origin?: string | null; token?: string; account?: string | null } = {}) => {
    const headers: Record<string, string> = {}, t = token ?? (as && await signToken(signer, claimsAt(clock, { sub: as })))
    if (t) headers.cookie = '__Host-drift-session=' + t
    if (origin && method !== 'GET') headers.origin = origin
    if (account) headers['x-drift-account'] = account
    const res: Response = await handleSaved(new Request(SITE + path, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }), env, { now: () => clock, cache, fetch: google.fetch })
    const text = await res.text()
    return { status: res.status, headers: res.headers, text, body: (text ? JSON.parse(text) : null) as any }
  }
  const add = async (as: string, e: Json = RENT) => (await ask('POST', '/api/calendar', { as, body: e })).body
  return { env, db, google, ask, add, pass: (ms: number) => { clock += ms } }
}

test('an entry can be added, read back, changed and deleted', async () => {
  const s = site(), made = await s.ask('POST', '/api/calendar', { as: 'pat', body: RENT })
  assert.equal(made.status, 201)
  const { id, ...rest } = made.body
  assert.match(id, /^ev-[0-9a-f]{32}$/)
  assert.deepEqual(rest, { ...RENT, client_id: '' })
  assert.deepEqual((await s.ask('GET', '/api/calendar', { as: 'pat' })).body, [made.body])
  const changed = await s.ask('PATCH', '/api/calendar/' + id, { as: 'pat', body: { title: ' Rent, paid ', amount: 0, notes: '' } })
  assert.deepEqual([changed.status, changed.body], [200, { ...made.body, title: 'Rent, paid', amount: 0, notes: '' }])
  assert.deepEqual([(await s.ask('DELETE', '/api/calendar/' + id, { as: 'pat' })).status, (await s.ask('GET', '/api/calendar', { as: 'pat' })).body], [204, []])
  assert.equal((await s.ask('DELETE', '/api/calendar/' + id, { as: 'pat' })).status, 204, 'deleting twice is fine')
  assert.equal((await s.ask('PATCH', '/api/calendar/' + id, { as: 'pat', body: { title: 'x' } })).status, 404)
})

test('nobody can see or touch another person’s entries or plan', async () => {
  const s = site(), mine = await s.add('pat')
  await s.ask('PUT', '/api/plan', { as: 'pat', body: { plan: PLAN, base: 0 } })
  assert.deepEqual((await s.ask('GET', '/api/calendar?who=pat&session_id=user:pat', { as: 'sam' })).body, [])
  assert.equal((await s.ask('PATCH', '/api/calendar/' + mine.id, { as: 'sam', body: { title: 'stolen' } })).status, 404)
  await s.ask('DELETE', '/api/calendar/' + mine.id, { as: 'sam' })
  await s.add('sam', { ...RENT, session_id: 'user:pat', who: 'pat', id: mine.id })
  assert.deepEqual((await s.ask('GET', '/api/calendar', { as: 'pat' })).body, [mine])
  assert.deepEqual((await s.ask('GET', '/api/plan', { as: 'sam' })).body, { version: 0, plan: null })
  // The same waiting entry id from two people makes two separate entries.
  const a = await s.add('pat', { ...RENT, client_id: 'local-12345678' }), b = await s.add('sam', { ...RENT, client_id: 'local-12345678' })
  assert.notEqual(a.id, b.id)
})

test('without a real sign-in, the right origin and the database, nothing is read or written', async () => {
  const s = site()
  for (const [m, p] of [['GET', '/api/calendar'], ['POST', '/api/calendar'], ['PATCH', '/api/calendar/ev-1'], ['DELETE', '/api/calendar/ev-1'], ['GET', '/api/plan'], ['PUT', '/api/plan']]) {
    const body = ['POST', 'PATCH', 'PUT'].includes(m) ? RENT : undefined
    assert.equal((await s.ask(m, p, { body })).status, 401, m + p)
    const other = await makeKey('key-1')
    assert.equal((await s.ask(m, p, { body, token: await signToken(other, claimsAt(NOW)) })).status, 401, 'a forged sign-in')
    assert.equal((await s.ask(m, p, { body, token: await signToken(signer, claimsAt(NOW - 7_200_000)) })).status, 401, 'an expired sign-in')
    if (m !== 'GET') for (const origin of [null, 'https://evil.example', 'null']) assert.equal((await s.ask(m, p, { as: 'pat', body, origin })).status, 403)
    assert.equal((await site({ DRIFT_USAGE_DB: undefined }).ask(m, p, { as: 'pat', body })).status, 503)
    assert.equal((await site({ GOOGLE_CLIENT_ID: undefined }).ask(m, p, { as: 'pat', body })).status, 503, 'can’t check is not signed out')
  }
  assert.equal(s.db.calls(), 0)
  for (const [m, p, code] of [['PUT', '/api/calendar', 405], ['POST', '/api/calendar/ev-1', 405], ['POST', '/api/plan', 405], ['GET', '/api/plan/x', 404], ['GET', '/api/calendar/a/b', 404]] as const) assert.equal((await s.ask(m, p, { as: 'pat' })).status, code)
})

test('only sensible entries are kept', async () => {
  const s = site()
  for (const bad of [{ date: '2026-02-30' }, { date: '30/12/2026' }, { date: 5 }, { title: '   ' }, { title: 'x'.repeat(201) }, { category: 'fun' }, { amount: '5' }, { amount: 1e8 }, { amount: null, title: null }, { notes: 'x'.repeat(2001) }, { source: 'api' }]) {
    assert.equal((await s.ask('POST', '/api/calendar', { as: 'pat', body: { ...RENT, ...bad } })).status, 400, JSON.stringify(bad))
  }
  for (const raw of ['', 'nope', '[]', 'null', '"x"']) assert.equal((await s.ask('POST', '/api/calendar', { as: 'pat', raw })).status, 400)
  assert.equal((await s.ask('POST', '/api/calendar', { as: 'pat', raw: JSON.stringify({ ...RENT, x: 'y'.repeat(40_000) }) })).status, 413)
  assert.equal(s.db.calls(), 4, 'only the tables were made')
  const e = await s.add('pat', { date: '2028-02-29', title: '<b>Café</b> ’; DROP TABLE drift_calendar;-- 🥐' })
  assert.deepEqual([e.title, e.category, e.amount, e.notes, e.source], ['<b>Café</b> ’; DROP TABLE drift_calendar;-- 🥐', 'decision', 0, '', 'manual'])
})

test('sending the same waiting entry again after a lost answer never makes two', async () => {
  const s = site(), first = await s.add('pat', { ...RENT, client_id: 'local-0b9c' + '1'.repeat(28) })
  const again = await s.add('pat', { ...RENT, title: 'Rent, new flat', client_id: 'local-0b9c' + '1'.repeat(28) })
  assert.deepEqual(again, first, 'the account’s own copy comes back, and an edit is sent as a change')
  assert.deepEqual((await s.ask('GET', '/api/calendar', { as: 'pat' })).body, [first])
})

test('a plan is kept without the business name, and an older device can’t overwrite a newer one unasked', async () => {
  const s = site(), put = (plan: Json, base: unknown) => s.ask('PUT', '/api/plan', { as: 'pat', body: { plan, base } })
  const v1 = (await put({ ...PLAN, name: 'Secret Beans', extra: 1 }, 0)).body.version
  assert.deepEqual((await s.ask('GET', '/api/plan', { as: 'pat' })).body, { version: v1, plan: PLAN })
  assert.ok(!JSON.stringify(s.db.rows('SELECT * FROM drift_plans')).includes('Secret Beans'))
  const v2 = (await put({ ...PLAN, active: 'A' }, v1)).body.version
  assert.ok(v2 > v1)
  const late = await put(PLAN, v1)
  assert.deepEqual([late.status, late.body.error, late.body.version, late.body.plan], [409, 'newer_plan', v2, { ...PLAN, active: 'A' }])
  assert.equal((await put(PLAN, 0)).status, 409, 'a device that never saw the saved plan')
  assert.deepEqual((await put({ ...PLAN, active: 'A' }, v1)).body, { version: v2 }, 'the same plan again is not a clash')
  assert.ok((await put(PLAN, v2)).body.version > v2, 'after the person chose')
  for (const [plan, base] of [[null, 0], [{ ...PLAN, type: 'bank' }, 3], [{ ...PLAN, active: 'C' }, 3], [{ ...PLAN, plans: { A: PLAN.plans.A } }, 3], [{ ...PLAN, plans: { ...PLAN.plans, A: { ...PLAN.plans.A, avg_price: 1e9 } } }, 3], [PLAN, -1], [PLAN, '3'], [PLAN, undefined]] as const) assert.equal((await put(plan as Json, base)).status, 400)
})

test('two saves at the same moment: one wins, the other is told', async () => {
  const s = site()
  await s.ask('GET', '/api/plan', { as: 'pat' })
  const [a, b] = await Promise.all([PLAN, { ...PLAN, active: 'A' }].map(plan => s.ask('PUT', '/api/plan', { as: 'pat', body: { plan, base: 0 } })))
  assert.deepEqual([a.status, b.status].sort(), [200, 409])
})

test('daily limits hold for one person and for the whole site, and come back the next day', async () => {
  const s = site()
  const e = await s.add('pat')
  s.db.run(`UPDATE drift_saved_changes SET n = ${PERSON_CHANGES - 1} WHERE who <> '*'`)
  assert.equal((await s.ask('PATCH', '/api/calendar/' + e.id, { as: 'pat', body: { title: 'last one' } })).status, 200)
  for (const [m, p, body] of [['PATCH', '/api/calendar/' + e.id, { title: 'no' }], ['POST', '/api/calendar', RENT], ['DELETE', '/api/calendar/' + e.id, undefined], ['PUT', '/api/plan', { plan: PLAN, base: 0 }]] as const) assert.deepEqual([(await s.ask(m, p, { as: 'pat', body })).body.error], ['daily_limit'], m)
  const before = JSON.stringify(s.db.rows('SELECT * FROM drift_saved_changes'))
  for (let i = 0; i < 5; i++) await s.ask('POST', '/api/calendar', { as: 'pat', body: RENT })
  assert.equal(JSON.stringify(s.db.rows('SELECT * FROM drift_saved_changes')), before, 'refused tries stop writing')
  assert.deepEqual((await s.ask('GET', '/api/calendar', { as: 'pat' })).body.map((x: Json) => x.title), ['last one'], 'reading still works')
  assert.ok((await s.add('sam')).id, 'someone else is not held up')
  s.db.run(`UPDATE drift_saved_changes SET n = ${SITE_CHANGES} WHERE who = '*'`)
  assert.equal((await s.ask('POST', '/api/calendar', { as: 'kim', body: RENT })).status, 429)
  s.pass(86_400_000)
  assert.ok((await s.add('pat')).id)
  assert.deepEqual(s.db.rows('SELECT DISTINCT day FROM drift_saved_changes').map(r => r.day), ['2026-12-28'], 'old counts are cleared')
  assert.ok(SITE_CHANGES * 4 <= 40_000, 'leaves most of D1’s 100,000 free daily writes for the AI allowance')
})

test('a full calendar says so, and can still be changed and emptied', async () => {
  const s = site(), e = await s.add('pat', { ...RENT, client_id: 'local-aaaaaaaa' }), who = s.db.rows('SELECT who FROM drift_calendar')[0].who
  s.db.run(`WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ${MAX_ENTRIES - 1}) INSERT INTO drift_calendar SELECT '${who}', 'ev-x' || i, '2027-01-01', 't', 'rent', 0, '', 'manual', '', 0 FROM c`)
  assert.deepEqual([(await s.ask('POST', '/api/calendar', { as: 'pat', body: RENT })).body.error], ['calendar_full'])
  assert.equal((await s.add('pat', { ...RENT, title: 'again', client_id: 'local-aaaaaaaa' })).id, e.id)
  assert.equal((await s.ask('DELETE', '/api/calendar/' + e.id, { as: 'pat' })).status, 204)
  assert.ok((await s.add('pat')).id)
})

test('a database that refuses is an honest 503, with no detail, and works again later', async () => {
  const s = site()
  s.db.breaks(true)
  for (const [m, p, body] of [['GET', '/api/calendar', undefined], ['POST', '/api/calendar', RENT], ['PUT', '/api/plan', { plan: PLAN, base: 0 }]] as const) {
    const r = await s.ask(m, p, { as: 'pat', body })
    assert.deepEqual([r.status, r.body], [503, { ok: false, error: 'saving_unavailable' }])
  }
  s.db.breaks(false)
  assert.ok((await s.add('pat')).id)
})

test('the person is stored as a hash of their own, and answers are never cached', async () => {
  const s = site()
  await s.add('108000000000000000042')
  const stored = JSON.stringify([s.db.rows('SELECT * FROM drift_calendar'), s.db.rows('SELECT * FROM drift_saved_changes')])
  assert.ok(!stored.includes('108000000000000000042') && !stored.includes('pat@example.com'))
  assert.equal((await s.ask('GET', '/api/calendar', { as: 'x' })).headers.get('cache-control'), 'no-store')
})

// ───────── Found in review of the first saving release ─────────

test('a page opened for one account can’t read or save in the account that is signed in now', async () => {
  const s = site()
  for (const account of ['pat', null, 'SAM', 'sam ,pat']) for (const [m, p, body] of [['GET', '/api/calendar', undefined], ['POST', '/api/calendar', RENT], ['DELETE', '/api/calendar/ev-' + 'a'.repeat(32), undefined], ['GET', '/api/plan', undefined], ['PUT', '/api/plan', { plan: PLAN, base: 0 }]] as const) {
    const r = await s.ask(m, p, { as: 'sam', account, body })
    assert.deepEqual([r.status, r.body], [409, { ok: false, error: 'other_account' }], `${m} ${p} ${account}`)
  }
  assert.equal(s.db.calls(), 0)
  // Naming an account never signs anyone in to it.
  assert.equal((await s.ask('GET', '/api/calendar', { account: 'pat' })).status, 401)
})

test('an entry deleted before its add was answered stays deleted, whichever arrives first', async () => {
  const s = site(), list = async () => (await s.ask('GET', '/api/calendar', { as: 'pat' })).body, one = { ...RENT, client_id: 'local-11111111' }, two = { ...RENT, client_id: 'local-22222222' }
  await s.add('pat', one)
  assert.equal((await s.ask('DELETE', '/api/calendar/local-11111111', { as: 'pat' })).status, 204)
  assert.equal((await s.ask('DELETE', '/api/calendar/local-22222222', { as: 'pat' })).status, 204)
  for (const e of [one, two]) { const r = await s.ask('POST', '/api/calendar', { as: 'pat', body: e }); assert.deepEqual([r.status, r.body.error], [404, 'not_found']) }
  assert.deepEqual(await list(), [])
  assert.ok((await s.add('sam', one)).id, 'someone else’s entry with that id is not affected')
  // The entry an old server had numbered is a new one here.
  const old = await s.add('pat', { ...RENT, client_id: 'ev-0123456789ab' })
  assert.match(old.id, /^ev-[0-9a-f]{32}$/)
  assert.equal(old.client_id, 'ev-0123456789ab')
})

test('a refused deletion leaves the entry and no note of a deletion', async () => {
  const s = site(), e = await s.add('pat', { ...RENT, client_id: 'local-33333333' })
  s.db.run(`UPDATE drift_saved_changes SET n = ${PERSON_CHANGES} WHERE who <> '*'`)
  assert.equal((await s.ask('DELETE', '/api/calendar/' + e.id, { as: 'pat' })).status, 429)
  assert.deepEqual([(await s.ask('GET', '/api/calendar', { as: 'pat' })).body.length, s.db.rows('SELECT * FROM drift_calendar_gone').length], [1, 0])
})

test('plan versions are never used twice, and a missing plan can be saved again', async () => {
  const s = site(), put = async (plan: Json, base: number) => { s.pass(5); return s.ask('PUT', '/api/plan', { as: 'pat', body: { plan, base } }) }, priced = (n: number) => ({ ...PLAN, plans: { ...PLAN.plans, A: { ...PLAN.plans.A, avg_price: n } } })
  const v1 = (await put(priced(1), 0)).body.version, before = s.db.rows('SELECT * FROM drift_plans')[0]
  const seen = (await put(priced(3), (await put(priced(2), v1)).body.version)).body.version
  // The owner rewinds the database to the first save. Another device saves from there.
  s.db.run(`UPDATE drift_plans SET plan = '${before.plan}', version = ${before.version}`)
  const other = (await put(priced(9), (await put(priced(8), v1)).body.version)).body.version
  assert.ok(other > seen)
  const r = await put(priced(4), seen)
  assert.deepEqual([r.status, r.body.plan.plans.A.avg_price], [409, 9], 'asks instead of replacing the other device’s plan')
  s.db.run('DELETE FROM drift_plans')
  assert.equal((await put(priced(4), seen)).status, 200)
})

test('one cancelled request during setup doesn’t hold up the next', async () => {
  const s = site(), real = s.db.batch
  let held = true
  s.db.batch = (list: Json[]) => (held ? ((held = false), new Promise<never>(() => {})) : real(list))
  void s.ask('GET', '/api/calendar', { as: 'pat' })
  while (held) await new Promise(ok => setTimeout(ok, 5))
  const next = await Promise.race([s.ask('GET', '/api/calendar', { as: 'pat' }), new Promise<null>(ok => setTimeout(() => ok(null), 1500))])
  assert.equal(next?.status, 200)
})

test('the page and the server agree on what an entry may be, and the owner key never changes', async () => {
  const s = site()
  for (const category of CALENDAR_CATEGORIES) for (const source of CALENDAR_SOURCES) assert.equal((await s.ask('POST', '/api/calendar', { as: 'pat', body: { ...RENT, category, source } })).status, 201)
  // Changing this value would cut everyone off from what they saved.
  assert.equal(await ownerKey('108000000000000000042'), '62dd8d7023a1ceeb110ca5ead595c9391345c7fa938281b812e6af10e8301187')
})

test('past the site’s limit nobody’s tries write anything, and a database without its tables gets them again', async () => {
  const s = site()
  await s.add('pat')
  s.db.run(`UPDATE drift_saved_changes SET n = ${SITE_CHANGES + 1} WHERE who = '*'`)
  const before = JSON.stringify(s.db.rows('SELECT * FROM drift_saved_changes'))
  for (const as of ['pat', 'sam', 'kim']) assert.equal((await s.ask('POST', '/api/calendar', { as, body: RENT })).status, 429)
  assert.equal(JSON.stringify(s.db.rows('SELECT * FROM drift_saved_changes')), before)
  for (const t of ['drift_calendar', 'drift_calendar_gone', 'drift_plans', 'drift_saved_changes']) s.db.run('DROP TABLE ' + t)
  assert.equal((await s.ask('GET', '/api/calendar', { as: 'pat' })).status, 503)
  assert.deepEqual((await s.ask('GET', '/api/calendar', { as: 'pat' })).body, [])
})
