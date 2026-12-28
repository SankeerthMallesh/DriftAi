/** The advisor chat's server calls and voice clips: nothing is retried, invented or shown as an answer when it is not one. */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { getStatus, NOT_READY, readReply, readStatus, sendClip, sendMessage, UNREACHABLE, UNREADABLE } from '../../src/intelligence/chat/chatApi.ts'
import type { ChatRequest } from '../../src/intelligence/chat/contract.ts'
import { encodeWav, isSilent, RATE } from '../../src/intelligence/chat/recorder.ts'

const credits = { allowance: 20, used: 6, remaining: 14, resetsAt: '2026-12-27T00:00:00.000Z' }
const status = { ok: true, ready: true, signedIn: true, consent: { chat: 'c1', photo: 'p1', voice: 'v1' }, companies: [{ id: 'workers_ai', name: 'Cloudflare', keeps: 'x' }], credits, prices: { photo: 4, voicePer30s: 1 }, intensities: [{ id: 'quick', label: 'Quick', blurb: 'b', price: 1, open: true }], models: [], abilities: {} }
const answer = { ok: true, kind: 'answer', advisor: 'cfo_bot', advisorRole: 'Virtual CFO', modelLabel: 'M', company: 'C', intensity: 'quick', text: 'Yes.', finishReason: 'stop', credits: { ...credits, price: 1, charged: 1 } }
const request: ChatRequest = { consent: { chat: 'c1' }, providers: ['workers_ai'], advisor: 'auto', intensity: 'auto', model: null, input: 'typed', messages: [{ role: 'user', content: 'hi' }], photos: [], figures: [], allowPluginRequests: true, continues: null, previous: null, maxCredits: 5, plugins: [{ id: 'c1', plugin: 'compare', origin: 'picked', inputs: { a: 1, b: 2 }, figures: [{ key: 'difference', label: 'Difference', value: 1, unit: 'ratio' }] }] }
const says = (code: number, body: unknown) => (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: code })) as typeof fetch
const quiet = () => new AbortController().signal

describe('chat server calls', () => {
  test('anything but a sound status means the AI is not available', async () => {
    assert.equal((await getStatus(says(200, status))).ready, true)
    for (const f of [says(404, '<html>'), says(200, '<html>'), says(500, status), says(200, { ...status, intensities: [] }), says(200, { ...status, consent: {} }), (async () => { throw new TypeError('offline') }) as typeof fetch]) assert.equal((await getStatus(f)).ready, false)
    assert.equal(readStatus({ ok: true, ready: false, signedIn: true }).signedIn, true)
    assert.equal(readStatus({ ...status, credits: { allowance: 0 } }).credits, null, 'no made-up balance')
    assert.equal(NOT_READY.photos.open, false)
  })
  test('an answer is shown only when the server sent a whole one', () => {
    const good = readReply(200, answer)
    assert.ok(good.kind === 'answer' && good.meta.price === 1 && good.credits?.remaining === 14)
    for (const bad of [null, {}, { ...answer, text: '' }, { ...answer, advisor: 'stranger' }, { ...answer, kind: 'other' }]) {
      const r = readReply(200, bad)
      assert.ok(r.kind === 'problem' && r.message === UNREADABLE)
    }
  })
  test('a missing model name is no reason to hide an answer, because customers never see one', () => {
    const r = readReply(200, { ...answer, modelLabel: undefined })
    assert.ok(r.kind === 'answer' && r.text === 'Yes.' && r.meta.modelLabel === '')
  })
  test('the server\'s own sentence is what the person reads', () => {
    const r = readReply(429, { ok: false, error: 'tier_paused', message: 'Deep is paused until 4:40 pm.' })
    assert.ok(r.kind === 'problem' && r.code === 'tier_paused' && r.message === 'Deep is paused until 4:40 pm.')
  })
  test('a request for plugins keeps only ones Drift has, at most three', () => {
    const r = readReply(200, { ...answer, kind: 'tool_request', requestId: 'r1', toolRequests: ['compare', 'run_shell', 'add_up', 'what_if', 'best_price'].map(tool => ({ tool, args: {} })) })
    assert.ok(r.kind === 'plugin_request')
    assert.deepEqual(r.asked.map(a => a.plugin), ['compare', 'add_up', 'what_if'])
  })
  test('one press is one call, with the marker header and figures as plain numbers', async () => {
    const calls: Array<[string, RequestInit]> = []
    const f = (async (u: string, i: RequestInit) => { calls.push([u, i]); return new Response(JSON.stringify({ ok: false, error: 'busy_provider', message: 'Busy.' }), { status: 503 }) }) as unknown as typeof fetch
    const r = await sendMessage(request, quiet(), f)
    assert.ok(r?.kind === 'problem' && r.message === 'Busy.')
    assert.equal(calls.length, 1, 'no hidden retry')
    assert.equal((calls[0][1].headers as Record<string, string>)['x-drift-request'], 'intelligence')
    const body = JSON.parse(calls[0][1].body as string)
    assert.deepEqual(body.tools, [{ id: 'c1', tool: 'compare', origin: 'picked', inputs: { a: 1, b: 2 }, figures: { difference: 1 } }])
    assert.equal(body.plugins, undefined)
    assert.match(body.requestId, /^[0-9a-f-]{36}$/)
  })
  test('stop is not an error, and no connection says so', async () => {
    const stop = new AbortController()
    const waits = ((_: string, i: RequestInit) => new Promise((_, no) => i.signal!.addEventListener('abort', () => no(new DOMException('', 'AbortError'))))) as unknown as typeof fetch
    const going = sendMessage(request, stop.signal, waits)
    stop.abort()
    assert.equal(await going, null)
    const off = await sendMessage(request, quiet(), (async () => { throw new TypeError() }) as typeof fetch)
    assert.ok(off?.kind === 'problem' && off.message === UNREACHABLE)
  })
  test('voice sends one sound clip and returns words or the reason', async () => {
    const wav = encodeWav(new Float32Array(RATE)), opts = { consent: 'v1', providers: ['workers_ai'], maxCredits: 1, signal: quiet() }
    assert.deepEqual(await sendClip(wav, opts, says(200, { ok: true, text: 'hello', credits })), { ok: true, text: 'hello', credits })
    const none = await sendClip(wav, opts, says(422, { ok: false, error: 'no_speech', message: 'No words were found.' }))
    assert.ok(none && !none.ok && none.message === 'No words were found.')
  })
})

describe('voice clips', () => {
  test('the clip is plain 16 kHz mono 16-bit sound with an honest header', () => {
    const wav = encodeWav(Float32Array.from([0, 1, -1, 2])), v = new DataView(wav.buffer)
    assert.equal(wav.length, 52)
    assert.equal(Buffer.from(wav.slice(0, 4)).toString(), 'RIFF')
    assert.deepEqual([v.getUint32(4, true), v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint32(28, true), v.getUint16(34, true), v.getUint32(40, true)], [44, 1, 1, 16000, 32000, 16, 8])
    assert.deepEqual([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)], [0, 32767, -32768, 32767])
  })
  test('silence is recognised, and a short word is not silence', () => {
    assert.equal(isSilent(new Float32Array(RATE * 3)), true)
    const word = new Float32Array(RATE * 3)
    for (let i = RATE; i < RATE * 1.3; i++) word[i] = 0.05 * Math.sin(i / 8)
    assert.equal(isSilent(word), false)
  })
})
