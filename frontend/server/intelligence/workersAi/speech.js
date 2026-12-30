/**
 * POST /api/intelligence/dictate: one short recording to text, for the microphone and call buttons.
 *
 * The browser sends a plain WAV (16 kHz, one channel, 16-bit). Its length in seconds can be worked
 * out exactly from its size, so the price and the shared budget are known before the model runs.
 * The same rules as answers apply: verified sign-in, consent, trial credits and the free daily cap.
 * The recording is passed to Cloudflare and dropped. Neither it nor its text is stored or logged.
 */
import { base64 } from '../chat/media.js'
import { json } from '../freeChat.js'
import { nextUtcMidnight, VOICE } from './credits.js'
import { off, person, readError, REFUSED, setup, signIn, WORKERS_AI_CONSENT, workersAiPolicy } from './handler.js'
import { SPEECH, speechCredits, speechNeurons } from './models.js'

const RATE = 16_000
const HEADER = 44
export const MAX_WAV_BYTES = HEADER + RATE * 2 * SPEECH.maxSeconds
const TIMEOUT_MS = 30_000

/** Seconds of sound (a fifth of a second at least), or null when it isn't exactly the kind of WAV Drift's recorder makes. */
export function wavSeconds(b) {
  if (b.length < HEADER + RATE * 2 / 5 || b.length > MAX_WAV_BYTES) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const tag = at => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
  const ok = tag(0) === 'RIFF' && tag(8) === 'WAVE' && tag(12) === 'fmt ' && tag(36) === 'data'
    && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === RATE && v.getUint16(34, true) === 16
    && v.getUint32(40, true) === b.length - HEADER
  return ok ? (b.length - HEADER) / (RATE * 2) : null
}

async function readBytes(request, max) {
  if (Number(request.headers.get('content-length') || 0) > max) return null
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.byteLength
  }
  return all
}

export async function transcribe(request, env, deps = {}) {
  if (!workersAiPolicy(env, deps.now?.()).ready) return off()
  const h = name => request.headers.get(name) || ''
  if (h('origin') !== new URL(request.url).origin || h('x-drift-request') !== 'intelligence') return json(403, { ok: false, error: 'forbidden' })
  if (h('content-type') !== 'audio/wav' || !/^[A-Za-z0-9_-]{8,64}$/.test(h('x-drift-request-id'))) return json(422, { ok: false, error: 'invalid' })
  if (h('x-drift-consent') !== WORKERS_AI_CONSENT) return json(403, { ok: false, error: 'consent_required', message: 'Agree to send recordings to Cloudflare’s AI first.' })
  const d = setup(env, deps)
  const who = await person(request, d)
  if (who.down) return json(503, { ok: false, error: 'sign_in_check_failed', message: 'Your sign-in can’t be checked right now. No credits were used.' })
  if (!who.userId) return signIn()
  const audio = await readBytes(request, MAX_WAV_BYTES)
  if (!audio) return json(413, { ok: false, error: 'too_large', message: `Keep recordings under ${SPEECH.maxSeconds} seconds.` })
  const seconds = wavSeconds(audio)
  if (seconds === null) return json(422, { ok: false, error: 'invalid', message: 'That recording couldn’t be read. Try again.' })
  const work = run(audio, seconds, who.userId, h('x-drift-request-id'), env, d)
  d.waitUntil(work.catch(() => undefined))
  return work.catch(() => json(503, { ok: false, error: 'ledger_unavailable', message: 'Credits can’t be checked right now, so voice is paused.' }))
}

async function run(audio, seconds, userId, requestId, env, d) {
  const price = speechCredits(seconds)
  const neurons = speechNeurons(seconds)
  // Before anything is set aside: if the server stops here, no credits are left hanging.
  const sound = base64(audio)
  const held = await d.ledger.reserve({ userId, requestId, task: VOICE, model: 'whisper', credits: price, neurons })
  if (!held.ok) {
    const [status, message] = REFUSED[held.reason]
    return json(status, { ok: false, error: held.reason, message, credits: { price, ...held.balance } })
  }
  let text = null
  let problem = null
  let timer
  try {
    const limit = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timeout'), { driftTimeout: true })), d.timeoutMs.voice ?? TIMEOUT_MS) })
    const raw = await Promise.race([env.AI.run(SPEECH.id, { audio: sound, task: 'transcribe', vad_filter: true, condition_on_previous_text: false }), limit])
    if (typeof raw?.text === 'string') text = raw.text.trim().slice(0, 4000)
    else problem = { kind: 'unknown', ran: true }
  } catch (e) {
    problem = readError(e)
  } finally {
    clearTimeout(timer)
  }
  if (problem?.kind === 'allowance') await d.ledger.flag('stop').catch(() => {})
  if (problem?.kind === 'model_gone') await d.ledger.flag('model:whisper').catch(() => {})
  // Silence isn't an answer, so it costs the person nothing. The minutes were still used.
  const charged = text ? price : 0
  const settled = await d.ledger.settle(held.job, { credits: charged, done: !!text, neurons: problem && !problem.ran ? 0 : neurons }).then(() => true, () => false)
  const balance = settled ? await d.ledger.balance(userId).catch(() => null) : null
  const credits = { price, charged, ...(balance ?? {}) }
  if (text) return json(200, { ok: true, text, seconds, credits })
  if (text === '') return json(200, { ok: true, text: '', seconds, credits })
  if (problem.kind === 'allowance') return json(429, { ok: false, error: 'shared_limit', message: REFUSED.shared_limit[1], credits, resetsAt: nextUtcMidnight(d.now()) })
  if (problem.kind === 'timeout') return json(504, { ok: false, error: 'timeout', message: 'Listening took too long. Your credits were not used.', credits })
  return json(problem.kind === 'busy' ? 503 : 502, { ok: false, error: problem.kind === 'busy' ? 'busy_provider' : 'failed', message: 'That couldn’t be turned into text. Your credits were not used.', credits })
}
