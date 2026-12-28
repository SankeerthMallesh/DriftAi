/** Connections, end to end against pretend providers. No request leaves this machine and no real account is used. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
// @ts-expect-error plain JS module without types
import { keyCache } from '../../server/auth/googleIdToken.js'
// @ts-expect-error plain JS module without types
import { FLOW_COOKIE, handleConnect } from '../../server/connect/handler.js'
import { claimsAt, CLIENT_ID, fakeGoogle, makeKey, signToken } from './signinHelpers.ts'

type Json = Record<string, any>
const SITE = 'https://driftai.example', NOW = Date.UTC(2026, 11, 26, 12), CAL = 'https://www.googleapis.com/auth/calendar.events.owned.readonly'
const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256)).toString('base64')
const signer = await makeKey()

function database(): Json {
  const db = new DatabaseSync(':memory:')
  const stmt = (sql: string, args: unknown[] = []): Json => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => (db.prepare(sql).get(...(args as never[])) as Json | undefined) ?? null,
    run: async () => { db.prepare(sql).run(...(args as never[])); return {} },
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
  })
  return { prepare: (sql: string) => stmt(sql), rows: () => { try { return db.prepare('SELECT * FROM drift_connections').all() as Json[] } catch { return [] } } }
}

/** A site with every setting present, one signed-in person per name, and a scripted provider. */
function site(change: Json = {}) {
  const db = database(), google = fakeGoogle([signer]), sent: { url: string; init: Json }[] = []
  let clock = NOW, answer: (url: string, init: Json) => Response | Promise<Response> = () => Response.json({}, { status: 500 })
  const env: Json = {
    GOOGLE_CLIENT_ID: CLIENT_ID, DRIFT_CONNECT_ENABLED: 'true', DRIFT_CONNECT_ORIGIN: SITE, DRIFT_CONNECT_KEY: KEY, DRIFT_CONNECT_DB: db,
    DRIFT_NOTION_CLIENT_ID: 'notion-app-id', DRIFT_NOTION_CLIENT_SECRET: 'notion-app-secret',
    DRIFT_GOOGLE_CALENDAR_CLIENT_ID: 'calendar-app-id', DRIFT_GOOGLE_CALENDAR_CLIENT_SECRET: 'calendar-app-secret', ...change,
  }
  const deps = {
    now: () => clock, cache: keyCache(), keysFetch: google.fetch,
    fetch: async (url: string, init: Json) => { sent.push({ url, init }); return answer(url, init) },
  }
  const session = async (sub: string) => '__Host-drift-session=' + await signToken(signer, claimsAt(clock, { sub }))
  const ask = async (method: string, path: string, { as, cookie = '', origin = SITE, host = SITE }: { as?: string; cookie?: string; origin?: string | null; host?: string } = {}) => {
    const headers: Record<string, string> = { cookie: [as && await session(as), cookie].filter(Boolean).join('; ') }
    if (origin && method !== 'GET') headers.origin = origin
    const res: Response = await handleConnect(new Request(host + '/api/connect' + path, { method, headers }), env, deps)
    return { status: res.status, headers: res.headers, text: await res.clone().text(), body: res.headers.get('content-type')?.includes('json') ? await res.json() as Json : {} as Json }
  }
  const begin = async (as: string, id = 'notion') => {
    const r = await ask('POST', '/' + id, { as }), set = r.headers.get('set-cookie') ?? ''
    return { r, set, cookie: set.split(';')[0], url: new URL(r.body.url), state: new URL(r.body.url).searchParams.get('state')! }
  }
  const come = (cookie: string, query: string) => ask('GET', '/callback?' + query, { cookie })
  const where = (r: { headers: Headers }) => r.headers.get('location')
  const connect = async (as: string, id = 'notion', grant: Json = {}) => {
    answer = () => Response.json(id === 'notion' ? { access_token: 'notion-access-1', refresh_token: 'notion-refresh-1', token_type: 'bearer', workspace_name: 'Pat Bakery', ...grant }
      : { access_token: 'calendar-access-1', refresh_token: 'calendar-refresh-1', token_type: 'Bearer', expires_in: 3600, scope: CAL, ...grant })
    const b = await begin(as, id)
    return where(await come(b.cookie, `code=good-code&state=${b.state}`))
  }
  return { env, db, sent, ask, begin, come, where, connect, script: (f: typeof answer) => { answer = f }, pass: (ms: number) => { clock += ms } }
}

test('off by default: every missing setting reads as not available, and nothing can start', async () => {
  for (const missing of ['DRIFT_CONNECT_ENABLED', 'DRIFT_CONNECT_ORIGIN', 'DRIFT_CONNECT_KEY', 'DRIFT_CONNECT_DB']) {
    const s = site({ [missing]: undefined }), list = await s.ask('GET', '', { as: 'pat' })
    assert.equal(list.status, 200)
    assert.ok(list.body.services.every((x: Json) => x.available === false && x.connected === null), missing)
    assert.equal((await s.ask('POST', '/notion', { as: 'pat' })).status, 503, missing)
    assert.equal(s.sent.length, 0)
  }
  const one = site({ DRIFT_NOTION_CLIENT_SECRET: '' }), body = (await one.ask('GET', '', { as: 'pat' })).body
  assert.deepEqual(body.services.map((x: Json) => [x.id, x.available]), [['notion', false], ['google-calendar', true]])
  assert.equal((await one.ask('POST', '/notion', { as: 'pat' })).body.error, 'not_set_up')
  for (const weak of ['short', Buffer.alloc(32).toString('base64'), 'not base64 !!']) assert.equal((await site({ DRIFT_CONNECT_KEY: weak }).ask('POST', '/notion', { as: 'pat' })).status, 503)
})

test('starting needs a real sign-in and this exact site', async () => {
  const s = site()
  assert.equal((await s.ask('POST', '/notion')).status, 401)
  assert.equal((await s.ask('POST', '/notion', { as: 'pat', origin: 'https://evil.example' })).status, 403)
  assert.equal((await s.ask('POST', '/notion', { as: 'pat', origin: null })).status, 403)
  assert.equal((await s.ask('DELETE', '/notion', { as: 'pat', origin: 'https://evil.example' })).status, 403)
  assert.equal((await s.ask('POST', '/notion', { as: 'pat', host: 'https://copy.example', origin: 'https://copy.example' })).status, 503)
  assert.equal((await s.ask('POST', '/dropbox', { as: 'pat' })).status, 404)
  assert.equal((await s.ask('POST', '/constructor', { as: 'pat' })).status, 404)
  assert.equal((await s.ask('PUT', '/notion', { as: 'pat' })).status, 405)
  assert.equal(s.sent.length, 0)
})

test('the provider page gets only its documented fields, and the in-progress cookie is sealed', async () => {
  const s = site(), n = await s.begin('pat'), g = await s.begin('pat', 'google-calendar')
  assert.equal(n.url.origin + n.url.pathname, 'https://api.notion.com/v1/oauth/authorize')
  assert.deepEqual([...n.url.searchParams.keys()].sort(), ['client_id', 'owner', 'redirect_uri', 'response_type', 'state'])
  assert.equal(n.url.searchParams.get('redirect_uri'), SITE + '/api/connect/callback')
  assert.equal(g.url.origin + g.url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(g.url.searchParams.get('scope'), CAL)
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=600']) assert.ok(n.set.includes(flag), flag)
  assert.ok(n.set.startsWith(FLOW_COOKIE + '='))
  assert.ok(n.state.length >= 40 && n.state !== g.state)
  assert.ok(!/secret/.test(n.r.text + n.set + g.r.text), 'no app secret reaches the browser')
})

test('connecting stores sealed keys, shows only a name, and tells the browser nothing else', async () => {
  const s = site()
  assert.equal(await s.connect('pat'), SITE + '/#connections=connected:notion')
  const sent = s.sent[0], [row] = s.db.rows()
  assert.equal(sent.url, 'https://api.notion.com/v1/oauth/token')
  assert.equal(sent.init.redirect, 'manual')
  assert.equal(sent.init.headers.authorization, 'Basic ' + btoa('notion-app-id:notion-app-secret'))
  assert.deepEqual(JSON.parse(sent.init.body), { grant_type: 'authorization_code', code: 'good-code', redirect_uri: SITE + '/api/connect/callback' })
  assert.ok(!/notion-access|notion-refresh/.test(JSON.stringify(row)), 'keys are never stored readable')
  assert.ok(!JSON.stringify(row).includes('"pat"'), 'the account id is stored only as a hash')
  const list = await s.ask('GET', '', { as: 'pat' })
  assert.deepEqual(list.body.services[0].connected, { label: 'Pat Bakery', since: NOW })
  assert.ok(!/access|refresh|secret/.test(list.text))
  assert.equal((await s.ask('GET', '', { as: 'sam' })).body.services[0].connected, null)
})

test('a return without the matching sealed cookie, or used late or by another service, connects nothing', async () => {
  const s = site(), a = await s.begin('pat'), b = await s.begin('sam')
  const expired = SITE + '/#connections=expired'
  assert.equal(s.where(await s.come('', `code=x&state=${a.state}`)), expired)
  assert.equal(s.where(await s.come(a.cookie, `code=x&state=${b.state}`)), expired, 'someone else’s link')
  assert.equal(s.where(await s.come(a.cookie, 'code=x')), expired)
  assert.equal(s.where(await s.come(a.cookie, `code=x&state=${a.state}&state=${a.state}`)), expired)
  assert.equal(s.where(await s.come(a.cookie.slice(0, -3) + 'AAA', `code=x&state=${a.state}`)), expired, 'altered cookie')
  assert.equal(s.where(await s.come(a.cookie + '; ' + b.cookie, `code=x&state=${a.state}`)), expired, 'two cookies')
  s.pass(601_000)
  const late = await s.come(a.cookie, `code=x&state=${a.state}`)
  assert.equal(s.where(late), expired)
  assert.match(late.headers.get('set-cookie')!, /Max-Age=0/)
  assert.equal(s.sent.length, 0)
  assert.equal(s.db.rows().length, 0)
})

test('declining, bad codes and odd answers say so and save nothing', async () => {
  const s = site(), go = async (query: string, id = 'notion') => { const b = await s.begin('pat', id); return s.where(await s.come(b.cookie, query + '&state=' + b.state)) }
  assert.equal(await go('error=access_denied'), SITE + '/#connections=declined:notion')
  assert.equal(await go('error=<script>'), SITE + '/#connections=failed:notion')
  assert.equal(await go('code=a&code=b'), SITE + '/#connections=failed:notion')
  assert.equal(s.sent.length, 0)
  for (const bad of [() => Response.json({ error: 'invalid_grant' }, { status: 400 }), () => new Response('<html>'), () => Response.json({ access_token: 'has a space' }), () => Response.json({ access_token: 'long-enough-1', token_type: 'mac' }),
    () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }), () => { throw new Error('network') }]) {
    s.script(bad)
    assert.equal(await go('code=good'), SITE + '/#connections=failed:notion')
  }
  assert.equal(s.db.rows().length, 0)
})

test('access the person unticked is handed back, not kept', async () => {
  const s = site()
  assert.equal(await s.connect('pat', 'google-calendar', { scope: 'openid' }), SITE + '/#connections=missing_access:google-calendar')
  assert.equal(s.sent.at(-1)!.url, 'https://oauth2.googleapis.com/revoke')
  assert.equal(s.db.rows().length, 0)
})

test('keys that could not be saved are handed back to the provider', async () => {
  const s = site(), b = await s.begin('pat')
  s.script(() => Response.json({ access_token: 'notion-access-9', refresh_token: 'notion-refresh-9', token_type: 'bearer' }))
  s.env.DRIFT_CONNECT_DB = { prepare: () => ({ bind() { return this }, run: async () => { throw new Error('storage down') }, first: async () => { throw new Error('storage down') } }) }
  assert.equal(s.where(await s.come(b.cookie, `code=good&state=${b.state}`)), SITE + '/#connections=failed:notion')
  assert.equal(s.sent.at(-1)!.url, 'https://api.notion.com/v1/oauth/revoke')
})

test('reading returns short, cleaned lists with provider links only', async () => {
  const s = site()
  await s.connect('pat')
  s.script(() => Response.json({ results: [
    { url: 'https://www.notion.so/page-1', last_edited_time: '2026-12-25T10:00:00.000Z', properties: { Name: { type: 'title', title: [{ plain_text: 'Menu\u0000 ideas' }] } }, secret_body: 'private text' },
    { url: 'https://notion.so.evil.example/x', properties: {} }, { url: 'javascript:alert(1)', properties: {} }] }))
  const n = await s.ask('GET', '/notion', { as: 'pat' })
  assert.deepEqual(n.body.items, [{ title: 'Menu  ideas', when: '2026-12-25T10:00:00.000Z', url: 'https://www.notion.so/page-1' }, { title: 'Untitled page', when: '', url: '' }, { title: 'Untitled page', when: '', url: '' }])
  assert.ok(!n.text.includes('private text'))
  assert.equal(s.sent.at(-1)!.init.headers.authorization, 'Bearer notion-access-1')
  assert.equal((await s.ask('GET', '/notion', { as: 'sam' })).body.error, 'not_connected')
  await s.connect('pat', 'google-calendar')
  s.script(() => Response.json({ items: [{ summary: 'Rent due', start: { date: '2027-01-01' }, htmlLink: 'https://www.google.com/calendar/event?eid=1' }] }))
  assert.deepEqual((await s.ask('GET', '/google-calendar', { as: 'pat' })).body.items, [{ title: 'Rent due', when: '2027-01-01', url: 'https://www.google.com/calendar/event?eid=1' }])
  const q = new URL(s.sent.at(-1)!.url)
  assert.equal(q.origin + q.pathname, 'https://www.googleapis.com/calendar/v3/calendars/primary/events')
  assert.equal(s.sent.at(-1)!.init.method, 'GET')
})

test('an expired key is refreshed once and the replacement is kept; a refused refresh asks to reconnect', async () => {
  const s = site()
  await s.connect('pat', 'google-calendar')
  s.pass(3_600_000 - 30_000)
  s.script(url => url.includes('/token') ? Response.json({ access_token: 'calendar-access-2', expires_in: 3600, token_type: 'Bearer' }) : Response.json({ items: [] }))
  assert.equal((await s.ask('GET', '/google-calendar', { as: 'pat' })).status, 200)
  assert.equal(s.sent.at(-1)!.init.headers.authorization, 'Bearer calendar-access-2')
  assert.equal((await s.ask('GET', '/google-calendar', { as: 'pat' })).status, 200)
  assert.equal(s.sent.filter(x => x.init.body?.includes('grant_type=refresh_token')).length, 1)
  await s.connect('pat')
  s.script(url => url.includes('/token') ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({}, { status: 401 }))
  const r = await s.ask('GET', '/notion', { as: 'pat' })
  assert.deepEqual([r.status, r.body.error], [409, 'reconnect'])
})

test('one read at a time, and a disconnect during a read stays disconnected', async () => {
  const s = site()
  await s.connect('pat')
  let open!: () => void
  const gate = new Promise<void>(ok => { open = ok })
  s.script(async url => {
    if (url.endsWith('/search')) { await gate; return Response.json({}, { status: 401 }) }
    return url.endsWith('/token') ? Response.json({ access_token: 'notion-access-2', refresh_token: 'notion-refresh-2', token_type: 'bearer' }) : Response.json({})
  })
  const first = s.ask('GET', '/notion', { as: 'pat' })
  while (!s.sent.some(x => x.url.endsWith('/search'))) await new Promise(ok => setTimeout(ok, 5))
  assert.equal((await s.ask('GET', '/notion', { as: 'pat' })).body.error, 'one_at_a_time')
  assert.deepEqual((await s.ask('DELETE', '/notion', { as: 'pat' })).body, { ok: true, revoked: true })
  open()
  assert.equal((await first).body.error, 'reconnect')
  assert.equal(s.db.rows().length, 0)
  assert.equal(JSON.parse(s.sent.at(-1)!.init.body).token, 'notion-access-2', 'the replacement keys are handed back too')
})

test('disconnect forgets the keys even if the provider does not answer, and says so', async () => {
  const s = site()
  await s.connect('pat')
  await s.connect('sam')
  s.script(() => { throw new Error('network') })
  assert.deepEqual((await s.ask('DELETE', '/notion', { as: 'pat' })).body, { ok: true, revoked: false })
  assert.equal(s.db.rows().length, 1, 'only that person’s connection')
  assert.equal((await s.ask('GET', '/notion', { as: 'pat' })).status, 404)
})

test('a stored record moved to another person or opened with another key is useless', async () => {
  const s = site()
  await s.connect('pat')
  await s.connect('sam')
  const [a, b] = s.db.rows()
  await s.db.prepare('UPDATE drift_connections SET sealed = ?1 WHERE user_hash = ?2').bind(a.sealed, b.user_hash).run()
  const before = s.sent.length
  const results = [await s.ask('GET', '/notion', { as: 'pat' }), await s.ask('GET', '/notion', { as: 'sam' })].map(r => r.body.error)
  assert.ok(results.includes('reconnect'))
  assert.ok(s.sent.length - before <= 1, 'the swapped record never reaches the provider')
})

test('the site route answers, and is off with no settings', async () => {
  // @ts-expect-error plain JS module without types
  const { onRequest } = await import('../../functions/api/connect/[[path]].js')
  const res: Response = await onRequest({ request: new Request(SITE + '/api/connect'), env: {}, waitUntil() {} })
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true, ready: false, signedIn: false, services: [{ id: 'notion', name: 'Notion', available: false, connected: null }, { id: 'google-calendar', name: 'Google Calendar', available: false, connected: null }] })
})
