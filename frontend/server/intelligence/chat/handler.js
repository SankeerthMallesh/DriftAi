/**
 * The advisor chat on Cloudflare Workers AI, free allocation only.
 *
 *   GET  /api/intelligence/chat         models, prices, and the signed-in person's credits for today
 *   POST /api/intelligence/chat         one answer: check everything, reserve, one model, settle
 *   POST /api/intelligence/transcribe   one voice clip into words
 *
 * It needs the same settings as the four-model AI (server/intelligence/workersAi/credits.js) and no
 * new one. DRIFT_ADVISOR_CHAT=off closes it alone. There is no key, no other company, no paid path
 * and no stand-in: when it can't answer it says why. Messages, photos and sound are never stored or logged.
 */
import { intensityFor } from '../../../src/intelligence/chat/intensity.ts'
import { MAX_CHARS, MAX_INPUT_BYTES, MAX_MESSAGES, MAX_PLUGINS_PER_MESSAGE, MAX_ASKED, MAX_SHARED, MAX_SHARED_CHARS } from '../../../src/intelligence/chat/contract.ts'
import { readSessionToken, sessionVerifier } from '../../auth/session.js'
import { json } from '../freeChat.js'
import { profileOf } from '../workersAi/advisors.js'
import { nextUtcMidnight } from '../workersAi/credits.js'
import { readError, readReply, workersAiPolicy } from '../workersAi/handler.js'
import { chooseAdvisor, isAdvisor, isChoice, TEAM } from '../workersAi/team.js'
import { allowedNumbers, checkNumbers, countSentences, figuresText, validFigure, validTool } from './figures.js'
import { allowanceOf, chatLedger, FREE_FAILURES } from './ledger.js'
import { base64, PHOTO_LIMITS, photoProblem, wavSeconds } from './media.js'
import { CHAT_MODELS, isChatModel, isTier, neurons, PHOTO, PHOTO_PRICE, priceOf, routeChat, SPEECH, TIERS, VOICE_PRICE, VOICE_STOP } from './models.js'
import { readAsk, readPhotoReply, sharedText, spokenBy, systemPrompt, tidy } from './prompt.js'

export const CONSENT = Object.freeze({ chat: 'drift-chat-consent-1', photo: 'drift-chat-photo-1', voice: 'drift-chat-voice-1' })
const COMPANY = Object.freeze({ id: 'workers_ai', name: 'Cloudflare', keeps: 'It says it does not keep what you send or use it to train models.' })
const MAX_TOOLS = MAX_PLUGINS_PER_MESSAGE + MAX_ASKED
const MAX_FIGURES = 12
const TEXT_BODY = 96 * 1024
const PHOTO_BODY = TEXT_BODY + Math.ceil(PHOTO_LIMITS.maxBytes / 3) * 4
const VOICE_BODY = 44 + (SPEECH.maxSeconds + 1) * 32_000
const TIMEOUT_MS = { answer: 60_000, voice: 30_000 }
const enc = new TextEncoder()
const bytes = s => enc.encode(s).length
const plugins = 'Plugins still work.'
const credits = n => `${n} ${n === 1 ? 'credit' : 'credits'}`

export function chatPolicy(env, now) {
  const p = workersAiPolicy(env, now)
  const reasons = [...p.reasons]
  if (env?.DRIFT_ADVISOR_CHAT === 'off') reasons.push('chat_switched_off')
  if (allowanceOf(env) === null) reasons.push('chat_settings_invalid')
  return { ready: reasons.length === 0, reasons }
}

function setup(env, deps) {
  const now = deps.now ?? (() => new Date())
  return {
    now, env,
    verifySession: deps.verifySession ?? sessionVerifier(env, deps.fetch, { now: () => now().getTime(), cache: deps.keyCache, waitUntil: deps.waitUntil }),
    timeoutMs: deps.timeoutMs ?? TIMEOUT_MS,
    waitUntil: deps.waitUntil ?? (() => {}),
    ledger: deps.ledger ?? chatLedger(env.DRIFT_USAGE_DB, env, deps.now),
  }
}
const problem = (status, error, message, extra = {}) => json(status, { ok: false, error, message, ...extra })
/** People see Drift's own level names. Which model stood behind one stays in the records. */
const closed = (photo, tier) => photo ? 'Photo answers aren’t' : `The ${TIERS[tier].label} level isn’t`
const off = () => problem(503, 'not_configured', `The AI advisors are not available right now. ${plugins}`)
const ledgerDown = () => problem(503, 'ledger_unavailable', `Today’s allowance can’t be checked right now, so the AI is paused. ${plugins}`)

/** GET: safe to show anyone. Credits appear only for a verified sign-in. */
export async function chatStatus(request, env, deps = {}) {
  if (!chatPolicy(env, deps.now?.()).ready) return json(200, { ok: true, ready: false, signedIn: false })
  try {
    const d = setup(env, deps)
    const who = await d.verifySession(request).catch(() => null)
    const today = await d.ledger.today()
    const reset = nextUtcMidnight(d.now())
    const room = share => !today.stopped && today.total < d.ledger.siteStop(share)
    const signedIn = typeof who?.userId === 'string'
    const ability = (open, more) => ({ open: signedIn && open, why: !signedIn ? 'sign_in' : open ? null : 'paused', company: COMPANY.name, retryAt: open ? null : reset, ...more })
    return json(200, {
      ok: true, ready: true, signedIn, consent: CONSENT, companies: [COMPANY],
      credits: signedIn ? await d.ledger.balance(who.userId) : null,
      prices: { photo: PHOTO_PRICE, voicePer30s: VOICE_PRICE },
      intensities: Object.entries(TIERS).map(([id, t]) => {
        const next = routeChat({ tier: id, down: today.down })[0], open = room(t.stop) && !!next
        return { id, label: t.label, blurb: t.blurb, price: priceOf(next ?? routeChat({ tier: id })[0], id), open, retryAt: open ? null : reset, next: next ? { model: next, label: CHAT_MODELS[next].label, company: COMPANY.name } : null }
      }),
      models: [
        ...Object.entries(CHAT_MODELS).map(([alias, m]) => {
          const open = signedIn && room(TIERS[m.tier].stop) && !today.down.has(alias)
          return { alias, label: m.label, company: COMPANY.name, tier: m.tier, price: priceOf(alias, m.tier), sees: m.sees, pickable: true, open, why: open ? null : signedIn ? 'paused' : 'sign_in', note: m.note }
        }),
        { alias: SPEECH.alias, label: SPEECH.label, company: COMPANY.name, tier: 'voice', price: VOICE_PRICE, hears: true, pickable: false, open: signedIn && room(VOICE_STOP), note: 'Turns your voice into words.' },
      ],
      abilities: { photos: ability(room(PHOTO.stop) && !today.down.has('gemma-4-26b'), PHOTO_LIMITS), voice: ability(room(VOICE_STOP) && !today.down.has(SPEECH.alias), { maxSeconds: SPEECH.maxSeconds }) },
    })
  } catch {
    return ledgerDown()
  }
}

const plain = v => v && typeof v === 'object' && !Array.isArray(v)
const isId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v)
const FIELDS = ['requestId', 'consent', 'providers', 'advisor', 'intensity', 'model', 'input', 'messages', 'photos', 'figures', 'tools', 'allowToolRequests', 'continues', 'previous', 'maxCredits', 'shared']
const isSpeaker = v => v === TEAM || isAdvisor(v)
const SHARED = ['fact', 'goal', 'limit', 'decision']
const validShared = n => plain(n) && Object.keys(n).every(k => k === 'kind' || k === 'text') && SHARED.includes(n.kind) && typeof n.text === 'string' && n.text.trim() !== '' && n.text.length <= MAX_SHARED_CHARS

/** Names of the fields that are wrong. Empty means the body is exactly what this route expects. */
export function validateChat(b) {
  if (!plain(b)) return ['body']
  const bad = Object.keys(b).filter(k => !FIELDS.includes(k)).map(k => `unknown field ${k.slice(0, 40)}`)
  const need = (ok, name) => { if (!ok) bad.push(name) }
  need(isId(b.requestId), 'requestId')
  need(plain(b.consent), 'consent')
  need(Array.isArray(b.providers) && b.providers.length <= 8 && b.providers.every(p => typeof p === 'string'), 'providers')
  need(typeof b.advisor === 'string' && isChoice(b.advisor), 'advisor')
  need(b.shared === undefined || (Array.isArray(b.shared) && b.shared.length <= MAX_SHARED && b.shared.every(validShared)), 'shared')
  need(b.intensity === 'auto' || isTier(b.intensity), 'intensity')
  need(b.model === null || isChatModel(b.model), 'model')
  need(b.input === 'typed' || b.input === 'voice', 'input')
  need(typeof b.allowToolRequests === 'boolean', 'allowToolRequests')
  need(b.continues === null || (isId(b.continues) && b.continues !== b.requestId), 'continues')
  need(b.previous === null || (plain(b.previous) && isSpeaker(b.previous.advisor) && isTier(b.previous.intensity)), 'previous')
  need(Number.isInteger(b.maxCredits) && b.maxCredits >= 0 && b.maxCredits <= 1000, 'maxCredits')
  need(Array.isArray(b.photos) && b.photos.length <= PHOTO_LIMITS.maxPhotos && !(b.continues && b.photos.length), 'photos')
  need(Array.isArray(b.tools) && b.tools.length <= MAX_TOOLS && b.tools.every(validTool), 'tools')
  need(Array.isArray(b.figures) && b.figures.length <= MAX_FIGURES && b.figures.every(validFigure), 'figures')
  const said = b.messages
  need(Array.isArray(said) && said.length >= 1 && said.length <= MAX_MESSAGES && said[said.length - 1]?.role === 'user'
    && said.every(m => plain(m) && Object.keys(m).every(k => k === 'role' || k === 'content' || k === 'by') && (m.by === undefined || (m.role === 'assistant' && isSpeaker(m.by))) && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() !== '' && m.content.length <= MAX_CHARS), 'messages')
  return bad
}

/** Shared by both routes: where the request came from, then who sent it. A Response means stop. */
const fromHere = request => request.headers.get('origin') === new URL(request.url).origin && request.headers.get('x-drift-request') === 'intelligence'
async function personOf(request, d) {
  let who
  try { who = await d.verifySession(request) } catch { return problem(503, 'sign_in_check_failed', 'Your sign-in can’t be checked right now. Nothing was sent or used.') }
  if (typeof who?.userId === 'string' && who.userId) return who.userId
  return readSessionToken(request) ? problem(401, 'session_expired', 'Your sign-in has ended. Sign in again to keep going. Nothing was sent or used.') : problem(401, 'sign_in_required', `Sign in to ask the advisors. ${plugins}`)
}
function refused(held, { price, what, resetsAt }) {
  const left = held.balance.remaining
  const [status, message] = {
    duplicate: [409, 'This message was already sent.'],
    busy: [429, 'Your last two messages are still being answered. Wait a moment.'],
    too_fast: [429, 'That’s a lot at once. Wait a minute and try again.'],
    allowance_used_up: [429, left > 0 ? `${what} needs ${credits(price)} and you have ${left} left today. Pick a lighter intensity, or wait for the reset. ${plugins}` : `You have used today’s free allowance. ${plugins}`],
    shared_limit: [429, `${what} is paused for everyone until the daily reset, because the free AI Drift shares is nearly used up. ${plugins}`],
    personal_limit: [429, `You have reached today’s fair-use limit. ${plugins}`],
    follow_up_not_allowed: [409, 'That question can’t be continued any more. Send it again.'],
    try_again: [429, 'Something changed while sending. Try again.'],
  }[held.reason]
  return problem(status, held.reason, message, { credits: { ...held.balance, price, charged: 0 }, ...(['shared_limit', 'personal_limit', 'allowance_used_up'].includes(held.reason) ? { retryAt: resetsAt } : {}) })
}
async function within(ms, promise) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timeout'), { driftTimeout: true })), ms) })])
  } finally { clearTimeout(timer) }
}
/** Closes the reservation and adds what was really charged. A failed write leaves the reservation, which errs high. */
async function close(d, userId, job, out, price) {
  const charged = await d.ledger.settle(job, { credits: out.price ?? price, done: out.done, ran: out.ran, neurons: out.used, asked: out.asked, model: out.model }).catch(() => null)
  const balance = charged === null ? null : await d.ledger.balance(userId).catch(() => null)
  const body = { ...out.reply }
  if (!out.done && charged !== null) body.message += charged > 0 ? ` This one still counted, because ${FREE_FAILURES} answers today already failed after running.` : price > 0 ? ' No credits were used.' : ''
  return json(out.status, { ...body, credits: balance ? { ...balance, price, charged } : { price, ...(charged === null ? {} : { charged }) } })
}

/** POST. `deps` lets tests replace the session check, the clock and the time limits. */
export async function chatAnswer(request, env, deps = {}) {
  if (!chatPolicy(env, deps.now?.()).ready) return off()
  if (!fromHere(request)) return json(403, { ok: false, error: 'forbidden' })
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return json(422, { ok: false, error: 'invalid', fields: ['content-type'] })
  const tooLong = () => problem(413, 'too_large', 'That’s too long. Shorten it and try again. Nothing was sent or used.')
  if (Number(request.headers.get('content-length') || 0) > PHOTO_BODY) return tooLong()
  const raw = await request.text()
  if (raw.length > PHOTO_BODY) return tooLong()
  let b
  try { b = JSON.parse(raw) } catch { return json(422, { ok: false, error: 'invalid', fields: ['body'] }) }
  const bad = validateChat(b)
  if (bad.length) return problem(422, 'invalid', 'Drift’s page sent something its server did not expect. Reload the page and try again. Nothing was used.', { fields: bad.slice(0, 10) })
  if (!b.photos.length && raw.length > TEXT_BODY) return tooLong()
  b.shared ??= []
  if (b.messages.reduce((n, m) => n + bytes(m.content), 0) > Math.max(MAX_INPUT_BYTES, MAX_CHARS * 3)) return tooLong()
  if (b.consent.chat !== CONSENT.chat || !b.providers.includes(COMPANY.id) || (b.photos.length && b.consent.photo !== CONSENT.photo)) return problem(403, 'consent_required', 'Agree to send this to Cloudflare’s AI first.')
  if (b.photos.some(p => photoProblem(p))) return problem(422, 'bad_photo', 'That photo can’t be used. Add it again. Nothing was sent or used.')

  const d = setup(env, deps)
  const who = await personOf(request, d)
  if (who instanceof Response) return who
  // Finish and settle even if the person closes the page, so credits and the shared budget stay right.
  const work = answer(b, who, d)
  d.waitUntil(work.catch(() => undefined))
  return work.catch(ledgerDown)
}

async function answer(b, userId, d) {
  const photo = b.photos.length > 0, resetsAt = nextUtcMidnight(d.now())
  const words = b.messages[b.messages.length - 1].content
  let speaker, routedBy, tier, models, price, by = 'person'
  const today = await d.ledger.today()
  if (b.continues) {
    const parent = await d.ledger.parentOf(userId, b.continues)
    if (!parent || !isTier(parent.tier) || !isChatModel(parent.model) || !isSpeaker(parent.advisor)) return problem(409, 'follow_up_not_allowed', 'That question can’t be continued any more. Send it again.')
    tier = parent.tier
    speaker = parent.advisor
    routedBy = 'follow_up'
    models = [parent.model].filter(m => !today.down.has(m))
    price = 0
  } else {
    ;({ advisor: speaker, why: routedBy } = chooseAdvisor(b.advisor, words, b.previous?.advisor ?? null))
    tier = b.model ? CHAT_MODELS[b.model].tier : b.intensity !== 'auto' ? b.intensity : intensityFor(words, b.previous?.intensity ?? null)
    if (photo) tier = 'quick'
    if (!photo && !b.model && b.intensity === 'auto') by = 'auto'
    models = routeChat({ tier, model: photo ? null : b.model, photo, down: today.down })
    price = photo ? PHOTO_PRICE : priceOf(models[0] ?? b.model ?? routeChat({ tier })[0], tier)
  }
  const what = photo ? 'A photo question' : `A ${TIERS[tier].label} answer`
  if (!models.length) return problem(503, 'model_unavailable', `${closed(photo, tier)} available today. Pick another level. Nothing was used.`)
  if (price > b.maxCredits) return problem(409, 'price_changed', `${what} now needs ${credits(price)}. Nothing was sent or used. Press send again to agree.`, { credits: { price, charged: 0 } })

  const canAsk = !photo && !b.continues && b.allowToolRequests && tier !== 'quick'
  const shown = b.tools.some(t => t.tool === 'break_even' && t.figures.break_even_units !== undefined)
  const system = systemPrompt({ advisor: speaker, tier, photo, canAsk, shown })
  const shared = sharedText(b.shared)
  const figures = figuresText(b.tools, b.figures)
  const parts = [shared && `About this business (confirmed by the owner, the same for every advisor):\n${shared}`, figures && `Figures (from Drift's calculators and the owner, exact):\n${figures}`].filter(Boolean)
  const last = parts.length ? `${parts.join('\n\n')}\n\nQuestion:\n${words}` : words
  const earlier = b.messages.slice(0, -1).map(m => ({ role: m.role, content: spokenBy(m) }))
  const cap = m => photo ? PHOTO.cap : TIERS[tier].cap + (thinks(m, tier, photo) ? TIERS[tier].think : 0)
  // One token per byte of what the person sent, one per two of Drift's own English, plus the photo and the template.
  const input = 256 + Math.ceil(bytes(system) / 2) + bytes(last) + earlier.reduce((n, m) => n + bytes(m.content) + 16, 0) + (photo ? PHOTO.tokens + 80 : 0)
  const worst = Math.max(...models.map(m => neurons(m, input, cap(m))))
  if (worst > d.ledger.personCap) return problem(413, 'too_large', 'That’s too long to answer in one go. Shorten it, or start a new conversation. Nothing was used.')

  const stop = d.ledger.siteStop(photo ? PHOTO.stop : TIERS[tier].stop)
  const held = await d.ledger.reserve({ userId, requestId: b.requestId, kind: photo ? 'photo' : 'answer', tier, model: models[0], advisor: speaker, credits: price, neurons: worst, stop, parent: b.continues })
  if (!held.ok) return refused(held, { price, what, resetsAt })

  const messages = [{ role: 'system', content: system }, ...earlier,
    { role: 'user', content: photo ? [{ type: 'text', text: last }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b.photos[0].data}` } }] : last }]
  let out
  try {
    out = await run(models, { d, tier, photo, canAsk, messages, cap, resetsAt })
  } catch {
    out = { done: false, ran: true, used: null, status: 502, reply: { ok: false, error: 'failed', message: 'The AI didn’t answer.' } }
  }
  if (out.done) {
    const said = out.reply
    if (said.kind === 'answer') {
      const read = photo ? readPhotoReply(said.text) : { photo: null, text: said.text }
      const allowed = allowedNumbers([...b.messages.filter(m => m.role === 'user').map(m => m.content), ...b.shared.map(n => n.text)], b.tools, b.figures)
      const checked = checkNumbers(tidy(read.text), allowed)
      // A photo that only gave readable numbers is still a useful answer.
      const text = checked.text || (read.photo?.figures.length ? 'Please check the numbers above. Then ask me what you want to know about them.' : '')
      // When more went than stayed, what is left would mislead.
      const gutted = checked.removed > countSentences(checked.text) && !read.photo?.figures.length
      if (!text || gutted) out = { done: false, ran: true, used: out.used, status: 502, reply: { ok: false, error: 'unverified_answer', message: checked.removed ? 'Most of this answer used numbers Drift could not trace to you or a calculation, so none of it is shown.' : 'The AI sent an empty answer.' } }
      else Object.assign(said, { text: text.slice(0, 12_000), numbers: { checked: true, removed: checked.removed }, ...(photo ? { photo: read.photo } : {}) })
    }
    if (out.done) {
      Object.assign(out.reply, { requestId: b.requestId, advisor: speaker === TEAM ? 'cfo_bot' : speaker, speaker, advisorRole: profileOf(speaker).role, routedBy, intensity: photo ? null : tier, intensityChosenBy: by })
      if (!b.continues && !photo) out.price = Math.min(price, priceOf(out.model, tier))
    }
  }
  return close(d, userId, held.job, out, price)
}

const thinks = (alias, tier, photo) => !photo && tier !== 'quick' || !CHAT_MODELS[alias].thinkSwitch
function inputFor(alias, { messages, cap, tier, photo }) {
  const m = CHAT_MODELS[alias]
  // Each model's own schema: the newer two name the limit differently and can turn thinking off.
  return m.thinkSwitch ? { messages, max_completion_tokens: cap(alias), temperature: 0.4, chat_template_kwargs: { enable_thinking: thinks(alias, tier, photo) } } : { messages, max_tokens: cap(alias), temperature: 0.4 }
}

/** Runs the model. One attempt, plus the one backup only if Cloudflare says the first is busy or gone. */
async function run(models, ctx) {
  const { d, tier, photo, canAsk, cap, resetsAt } = ctx
  const fail = (status, error, message, ran, used, extra = {}) => ({ done: false, ran, used, status, reply: { ok: false, error, message, ...extra } })
  for (const [n, alias] of models.entries()) {
    const m = CHAT_MODELS[alias]
    let raw
    try {
      raw = await within(d.timeoutMs.answer, d.env.AI.run(m.id, inputFor(alias, ctx)))
    } catch (e) {
      const p = readError(e), used = p.ran ? null : 0
      if (p.kind === 'model_gone') await d.ledger.flag(`model:${alias}`).catch(() => {})
      if ((p.kind === 'busy' || p.kind === 'model_gone') && n + 1 < models.length) continue
      if (p.kind === 'allowance') {
        await d.ledger.flag('stop').catch(() => {})
        return fail(429, 'shared_limit', `The free AI Drift shares is used up for today. ${plugins}`, p.ran, used, { retryAt: resetsAt })
      }
      if (p.kind === 'busy') return fail(503, 'busy_provider', 'Cloudflare’s free AI is busy. Try again in a minute.', p.ran, used)
      if (p.kind === 'model_gone') return fail(503, 'model_unavailable', `${closed(photo, tier)} available today. Pick another level.`, p.ran, used)
      if (p.kind === 'too_large') return fail(413, 'too_large', 'That’s too long to answer in one go.', p.ran, used)
      if (p.kind === 'timeout') return fail(504, 'timeout', 'The AI took too long.', p.ran, used)
      return fail(502, 'failed', photo ? 'The AI could not read this photo.' : 'The AI didn’t answer.', p.ran, used)
    }
    const reply = readReply(raw)
    const used = reply.usage ? neurons(alias, reply.usage.input, reply.usage.output) : null
    if (!reply.text) return fail(502, 'empty_answer', 'The AI sent an empty answer.', true, used)
    const who = { ok: true, model: alias, modelLabel: m.label, company: COMPANY.name, switchedFromLabel: n > 0 ? CHAT_MODELS[models[0]].label : null }
    const asked = canAsk ? readAsk(reply.text) : null
    if (asked) return { done: true, ran: true, asked: true, used, model: alias, status: 200, reply: { ...who, kind: 'tool_request', toolRequests: asked } }
    const cut = reply.cutOff || (reply.usage !== null && reply.usage.output >= cap(alias))
    return { done: true, ran: true, used, model: alias, status: 200, reply: { ...who, kind: 'answer', text: reply.text, finishReason: cut ? 'length' : 'stop' } }
  }
  return fail(503, 'model_unavailable', 'No free model is available right now.', false, 0)
}

/** POST a voice clip (the page's own 16 kHz WAV) and get the words back. The clip is never kept. */
export async function chatTranscribe(request, env, deps = {}) {
  if (!chatPolicy(env, deps.now?.()).ready) return problem(503, 'not_configured', 'Voice is not available right now. You can type instead.')
  if (!fromHere(request)) return json(403, { ok: false, error: 'forbidden' })
  const head = n => request.headers.get(n) || ''
  const requestId = head('x-drift-request-id'), max = Number(head('x-drift-max-credits') || NaN)
  if (head('content-type') !== 'audio/wav' || !isId(requestId) || !Number.isInteger(max)) return json(422, { ok: false, error: 'invalid', fields: ['headers'] })
  if (head('x-drift-consent-voice') !== CONSENT.voice || !head('x-drift-providers').split(',').includes(COMPANY.id)) return problem(403, 'consent_required', 'Agree to send your voice to Cloudflare’s AI first.')
  const tooLong = () => problem(413, 'too_large', `Voice clips can be up to ${SPEECH.maxSeconds} seconds. Nothing was sent or used.`)
  if (Number(head('content-length') || 0) > VOICE_BODY) return tooLong()
  const d = setup(env, deps)
  const userId = await personOf(request, d)
  if (userId instanceof Response) return userId
  const clip = new Uint8Array(await request.arrayBuffer())
  if (clip.byteLength > VOICE_BODY) return tooLong()
  const seconds = wavSeconds(clip)
  if (!seconds) return problem(422, 'bad_clip', 'That recording can’t be used. Try again. Nothing was sent or used.')
  if (VOICE_PRICE > max) return problem(409, 'price_changed', `A voice message now needs ${credits(VOICE_PRICE)}. Nothing was sent or used.`)
  const work = transcribe({ clip, seconds, requestId, userId }, d)
  d.waitUntil(work.catch(() => undefined))
  return work.catch(ledgerDown)
}
async function transcribe({ clip, seconds, requestId, userId }, d) {
  const cost = Math.ceil(Math.ceil(seconds / 60) * SPEECH.neuronsPerMinute)
  const held = await d.ledger.reserve({ userId, requestId, kind: 'voice', model: SPEECH.alias, credits: VOICE_PRICE, neurons: cost, stop: d.ledger.siteStop(VOICE_STOP) })
  if (!held.ok) return refused(held, { price: VOICE_PRICE, what: 'A voice message', resetsAt: nextUtcMidnight(d.now()) })
  const fail = (status, error, message, ran) => ({ done: false, ran, used: ran ? null : 0, status, reply: { ok: false, error, message } })
  let out
  try {
    const r = await within(d.timeoutMs.voice, d.env.AI.run(SPEECH.id, { audio: base64(clip), vad_filter: true }))
    const text = (typeof r?.text === 'string' ? r.text : '').replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS)
    out = text ? { done: true, ran: true, used: null, status: 200, reply: { ok: true, text } } : fail(422, 'no_speech', 'The AI could not hear any words. Try again, or type instead.', true)
  } catch (e) {
    const p = readError(e)
    if (p.kind === 'model_gone') await d.ledger.flag(`model:${SPEECH.alias}`).catch(() => {})
    if (p.kind === 'allowance') await d.ledger.flag('stop').catch(() => {})
    out = p.kind === 'allowance' ? fail(429, 'shared_limit', 'The free AI Drift shares is used up for today. You can type instead.', false)
      : p.kind === 'busy' ? fail(503, 'busy_provider', 'Cloudflare’s free AI is busy. Try again in a minute, or type instead.', false)
        : fail(502, 'failed', 'Your recording could not be turned into words. You can type instead.', p.ran)
  }
  return close(d, userId, held.job, out, VOICE_PRICE)
}
