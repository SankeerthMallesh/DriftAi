/**
 * Drift advisors and website builder on Cloudflare Workers AI, free allocation only.
 *
 *   GET   what is available: models, credit prices, and the signed-in person's credits
 *   POST  one answer: check everything → reserve credits and neurons → one model → settle or refund
 *
 * OFF (503) until every setting in docs/intelligence/WORKERS_AI_CREDITS.md is in place. It uses only
 * the AI binding: no key, no gateway, no other provider, and no paid path. When it can't answer it
 * says why. It never swaps in a template or a rule-based reply that looks like AI.
 */
import { builderTurnSchema } from '../../../src/intelligence/site/schema.ts'
import { normalizeTurnShape, parseBuilderTurn, SCHEMA_GUIDE } from '../../../src/intelligence/site/document.ts'
import { SITE_SYSTEM_PROMPT } from '../../../src/intelligence/site/prompt.ts'
import { safeParseJson } from '../../../src/intelligence/json.ts'
import { jpegSides, PHOTO_LIMITS } from '../chat/media.js'
import { json } from '../freeChat.js'
import { googleClientId } from '../../auth/googleIdToken.js'
import { readLimited, sessionVerifier } from '../../auth/session.js'
import { ADVISORS, advisorPrompt, profileOf, TEAM_ASSISTANT } from './advisors.js'
import { creditLedger, creditSettings, nextUtcMidnight, SHORT_REPLY_CREDITS } from './credits.js'
import { allowedModels, classify, canDo, creditPrice, DIFFICULTIES, isModel, MODELS, neuronsFor, outputCap, PHOTO_TOKENS, route, SPEECH, speechCredits, TASKS } from './models.js'
import { chooseAdvisor, isAdvisor, isChoice, TEAM } from './team.js'

export const WORKERS_AI_CONSENT = 'drift-workers-ai-consent-1'
const MAX_BODY_BYTES = 64 * 1024
const MAX_MESSAGES = 12
/** One small photo, only with the business chat. The browser shrinks it to fit first. */
const MAX_PHOTO_BYTES = 300 * 1024
const PHOTO = /^data:image\/jpeg;base64,(\/9j\/[A-Za-z0-9+/]+={0,2})$/
const MAX_BODY_WITH_PHOTO = MAX_BODY_BYTES + Math.ceil(MAX_PHOTO_BYTES / 3) * 4
/** Total message bytes. A website edit carries the current site, so it needs more room. */
const MAX_INPUT_BYTES = { advisor: 16_000, site: 40_000 }
const TIMEOUT_MS = { advisor: 45_000, site: 90_000 }
const enc = new TextEncoder()
const bytes = s => enc.encode(s).length

const NOT_AI_OPTION = 'The calculators and the built-in website templates still work. They are not AI.'

/** Every setting must be exactly right. Returns names of problems only, never values. */
export function workersAiPolicy(env, now = new Date()) {
  const reasons = []
  if (env?.DRIFT_WORKERS_AI_ENABLED !== 'true') reasons.push('switch_off')
  if (env?.DRIFT_CLOUD_FREE_PLAN_VERIFIED !== 'true') reasons.push('free_plan_not_attested')
  const review = typeof env?.DRIFT_CLOUD_POLICY_EXPIRES_AT === 'string' ? Date.parse(env.DRIFT_CLOUD_POLICY_EXPIRES_AT) : NaN
  if (!Number.isFinite(review) || review <= now.getTime()) reasons.push('policy_review_expired_or_unknown')
  if (!(env?.DRIFT_MAX_AI_SPEND === undefined || env.DRIFT_MAX_AI_SPEND === '0')) reasons.push('spend_cap_not_zero')
  if (typeof env?.AI?.run !== 'function') reasons.push('ai_binding_missing')
  if (typeof env?.DRIFT_USAGE_DB?.prepare !== 'function') reasons.push('usage_ledger_missing')
  if (!allowedModels(env?.DRIFT_WORKERS_AI_MODELS)) reasons.push('model_list_invalid')
  if (!creditSettings(env)) reasons.push('credit_settings_invalid')
  // Every answer needs a verified sign-in, and that can't be checked without the site's client ID.
  if (!googleClientId(env)) reasons.push('sign_in_not_configured')
  return { ready: reasons.length === 0, reasons }
}

export function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['body']
  const bad = []
  const known = ['requestId', 'task', 'advisor', 'model', 'difficulty', 'consentVersion', 'messages', 'hasSite', 'repairOf', 'maxCredits', 'photo', 'spoken']
  for (const k of Object.keys(body)) if (!known.includes(k)) bad.push(`unknown field ${k.slice(0, 40)}`)
  const isId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v)
  if (!isId(body.requestId)) bad.push('requestId')
  if (!TASKS.includes(body.task)) bad.push('task')
  if (body.task === 'advisor' ? !isChoice(body.advisor) : body.advisor !== undefined) bad.push('advisor')
  if (body.model !== 'auto' && !isModel(body.model)) bad.push('model')
  if (body.difficulty !== 'auto' && !DIFFICULTIES.includes(body.difficulty)) bad.push('difficulty')
  if (body.task === 'site' ? typeof body.hasSite !== 'boolean' : body.hasSite !== undefined) bad.push('hasSite')
  if (body.repairOf !== undefined && (body.task !== 'site' || !isId(body.repairOf) || body.repairOf === body.requestId)) bad.push('repairOf')
  // A small JPEG, or nothing. `spoken` says the reply will be read aloud, so it stays short.
  if (body.photo !== undefined && (body.task !== 'advisor' || typeof body.photo !== 'string' || body.photo.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 32 || !PHOTO.test(body.photo))) bad.push('photo')
  // A huge picture can hide in a small file and cost far more than was set aside for it.
  else if (body.photo !== undefined) {
    const sides = jpegSides(PHOTO.exec(body.photo)[1])
    if (!sides || Math.max(sides.width, sides.height) > PHOTO_LIMITS.maxSide || Math.min(sides.width, sides.height) < 1) bad.push('photo')
  }
  if (body.spoken !== undefined && (body.task !== 'advisor' || typeof body.spoken !== 'boolean')) bad.push('spoken')
  if (!(Number.isInteger(body.maxCredits) && body.maxCredits >= 0 && body.maxCredits <= 1000)) bad.push('maxCredits')
  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > MAX_MESSAGES) bad.push('messages')
  else {
    body.messages.forEach((m, n) => {
      const ok = m && typeof m === 'object' && Object.keys(m).every(k => k === 'role' || k === 'content' || (k === 'advisor' && body.task === 'advisor')) && (m.advisor === undefined || (m.role === 'assistant' && (m.advisor === TEAM || isAdvisor(m.advisor)))) && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() !== ''
      if (!ok) bad.push(`messages[${n}]`)
    })
    if (body.messages[body.messages.length - 1]?.role !== 'user') bad.push('the last message must be from the user')
  }
  return bad
}

/**
 * Reads the text, token counts and stop reason from a Workers AI reply. Qwen and Llama document
 * { response, usage }. The GPT-OSS output schema is undocumented (just "object"), so the two other
 * shapes that Cloudflare's changelog says it accepts are read too. Private reasoning is never returned.
 */
export function readReply(raw) {
  const r = raw && typeof raw === 'object' && raw.result && typeof raw.result === 'object' ? raw.result : raw
  if (!r || typeof r !== 'object') return { text: '', usage: null, cutOff: false }
  let text = ''
  let cutOff = false
  if (typeof r.response === 'string') text = r.response
  else if (r.response && typeof r.response === 'object') text = JSON.stringify(r.response)
  else if (Array.isArray(r.choices)) {
    const c = r.choices[0]
    text = typeof c?.message?.content === 'string' ? c.message.content : ''
    cutOff = c?.finish_reason === 'length'
  } else if (Array.isArray(r.output)) {
    text = r.output.filter(o => o?.type === 'message' && Array.isArray(o.content)).flatMap(o => o.content).filter(c => c?.type === 'output_text' && typeof c.text === 'string').map(c => c.text).join('')
    cutOff = r.status === 'incomplete'
  }
  const count = (...v) => v.find(n => typeof n === 'number' && Number.isInteger(n) && n > 0)
  const input = count(r.usage?.prompt_tokens, r.usage?.input_tokens)
  const output = count(r.usage?.completion_tokens, r.usage?.output_tokens)
  // Cloudflare's schema defaults these counts to 0, so 0 means "not reported", never "free".
  return { text: text.trim(), usage: input && output ? { input, output } : null, cutOff }
}

/**
 * What a Workers AI error means for the budget. `ran: false` only for errors Cloudflare documents
 * as refusing the request before any model work (/workers-ai/platform/errors/).
 */
export function readError(e) {
  if (e?.driftTimeout) return { kind: 'timeout', ran: true }
  const text = typeof e?.message === 'string' ? e.message : ''
  const code = (text.match(/\b(3003|3006|3007|3008|3023|3036|3040|3041|3042|5004|5005|5007|5016|5018|5028|5035)\b/) || [])[1] || ''
  if (code === '3036') return { kind: 'allowance', ran: false }
  if (code === '3040') return { kind: 'busy', ran: false }
  if (['3041', '3042', '5007', '5016', '5018', '5028', '5035'].includes(code)) return { kind: 'model_gone', ran: false }
  if (code === '3006') return { kind: 'too_large', ran: false }
  if (['3003', '3023', '5004', '5005'].includes(code)) return { kind: 'refused', ran: false }
  if (code === '3007') return { kind: 'timeout', ran: true }
  if (/JSON Mode couldn.t be met/i.test(text)) return { kind: 'bad_format', ran: true }
  return { kind: 'unknown', ran: true }
}

/**
 * The worst case for this call: the full output limit, one token per byte of what the person sent (a
 * tokenizer can't do worse), and one per two bytes of Drift's own fixed English text, which really
 * takes about one per four. Plus room for the chat template.
 */
function worstCase(alias, messages, schema, cap, photo) {
  const [system, ...sent] = messages
  const fixed = bytes(system.content) + (MODELS[alias].jsonMode && schema ? bytes(schema) : 0)
  const input = 256 + (photo ? PHOTO_TOKENS : 0) + Math.ceil(fixed / 2) + sent.reduce((n, m) => n + bytes(m.content) + 16, 0)
  return neuronsFor(alias, input, cap)
}

export const REFUSED = {
  duplicate: [409, 'This message was already sent.'],
  busy: [429, 'Your last request is still running. Wait for it to finish.'],
  too_fast: [429, 'That’s a lot of messages at once. Wait a minute and try again.'],
  credits_used_up: [429, `You don’t have enough trial credits for this. ${NOT_AI_OPTION}`],
  credits_expired: [429, `Your trial credits have expired. ${NOT_AI_OPTION}`],
  personal_daily_limit: [429, `You’ve reached today’s fair-use limit. It resets at 00:00 UTC. ${NOT_AI_OPTION}`],
  shared_limit: [429, `Drift’s shared free AI for today is used up. It resets at 00:00 UTC. ${NOT_AI_OPTION}`],
  repair_not_allowed: [409, 'That correction isn’t available any more. Send a new request.'],
  try_again: [429, 'Something changed while sending. Try again.'],
}

export const off = () => json(503, { ok: false, error: 'not_configured', message: `This AI is switched off. ${NOT_AI_OPTION}` })
export const signIn = () => json(401, { ok: false, error: 'sign_in_required', message: 'Sign in to use your trial credits.' })

export async function person(request, deps) {
  try {
    const s = await deps.verifySession(request)
    return { userId: typeof s?.userId === 'string' && s.userId ? s.userId : null, down: false }
  } catch {
    return { userId: null, down: true }
  }
}

export function setup(env, deps) {
  const now = deps.now ?? (() => new Date())
  return {
    now,
    // It throws when the sign-in can't be checked, so an outage never reads as "signed out".
    verifySession: deps.verifySession ?? sessionVerifier(env, deps.fetch, { now: () => now().getTime(), cache: deps.keyCache, waitUntil: deps.waitUntil }),
    timeoutMs: deps.timeoutMs ?? TIMEOUT_MS,
    waitUntil: deps.waitUntil ?? (() => {}),
    ledger: deps.ledger ?? creditLedger(env.DRIFT_USAGE_DB, env, deps.now),
  }
}

/** GET: safe to show anyone. Credits appear only for a verified sign-in. */
export async function workersAiStatus(request, env, deps = {}) {
  const policy = workersAiPolicy(env, deps.now?.())
  if (!policy.ready) return json(200, { ok: true, ready: false, reasons: policy.reasons, advisors: [], models: [], signedIn: false, credits: null })
  const d = setup(env, deps)
  try {
    const today = await d.ledger.today()
    const who = await person(request, d)
    const allowed = allowedModels(env.DRIFT_WORKERS_AI_MODELS)
    const models = allowed.map(alias => ({
      id: alias, label: MODELS[alias].label, note: MODELS[alias].note, available: !today.down.has(alias),
      photos: MODELS[alias].vision === true, tasks: TASKS.filter(t => canDo(alias, t)),
      credits: Object.fromEntries(TASKS.map(t => [t, canDo(alias, t) ? Object.fromEntries(DIFFICULTIES.map(x => [x, creditPrice(alias, t, x)])) : {}])),
    }))
    // What "auto" costs for each kind of work: `usual` is its first choice of model, `most` the
    // dearest of the models it may fall back to. null: no model is usable for that work right now.
    const autoCredits = Object.fromEntries(TASKS.map(t => [t, Object.fromEntries(DIFFICULTIES.map(x => {
      const prices = route({ model: 'auto', task: t, difficulty: x, allowed, down: today.down }).map(m => creditPrice(m, t, x))
      return [x, prices.length ? { usual: prices[0], most: Math.max(...prices) } : null]
    }))]))
    const [photoModel] = route({ model: 'auto', task: 'advisor', difficulty: 'easy', allowed, down: today.down, photo: true })
    return json(200, {
      ok: true, ready: true, reasons: [], consentVersion: WORKERS_AI_CONSENT, models, autoCredits, shortReply: SHORT_REPLY_CREDITS,
      photoCredits: photoModel ? Object.fromEntries(DIFFICULTIES.map(x => [x, creditPrice(photoModel, 'advisor', x, true)])) : null,
      voice: today.down.has('whisper') ? null : { maxSeconds: SPEECH.maxSeconds, secondsPerCredit: 30, credits: speechCredits(SPEECH.maxSeconds) },
      advisors: [
        { id: TEAM, role: TEAM_ASSISTANT.role, covers: TEAM_ASSISTANT.covers, avatar: TEAM_ASSISTANT.avatar },
        ...Object.entries(ADVISORS).map(([id, a]) => ({ id, role: a.role, covers: a.covers, avatar: id })),
      ],
      shared: { state: today.state, resetsAt: nextUtcMidnight(d.now()) },
      trial: d.ledger.settings,
      signedIn: who.userId !== null, signInCheckFailed: who.down,
      credits: who.userId ? await d.ledger.balance(who.userId) : null,
    })
  } catch {
    return json(503, { ok: false, error: 'ledger_unavailable', message: 'Credits can’t be checked right now, so the AI is paused.' })
  }
}

/** POST. `deps` lets tests replace the session check, the clock and the time limits. */
export async function workersAiAnswer(request, env, deps = {}) {
  if (!workersAiPolicy(env, deps.now?.()).ready) return off()
  if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('x-drift-request') !== 'intelligence') return json(403, { ok: false, error: 'forbidden' })
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return json(422, { ok: false, error: 'invalid', fields: ['content-type'] })
  const raw = await readLimited(request, MAX_BODY_WITH_PHOTO)
  if (raw === null) return json(413, { ok: false, error: 'too_large' })
  let body
  try {
    body = JSON.parse(raw, (k, v) => {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new Error('bad key')
      return v
    })
  } catch {
    return json(422, { ok: false, error: 'invalid', fields: ['body'] })
  }
  // Only a photo may use the extra room.
  if (bytes(raw) - (typeof body?.photo === 'string' ? body.photo.length : 0) > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' })
  const bad = validate(body)
  if (bad.length) return json(422, { ok: false, error: 'invalid', fields: bad.slice(0, 10) })
  if (body.consentVersion !== WORKERS_AI_CONSENT) return json(403, { ok: false, error: 'consent_required', message: 'Agree to send this message to Cloudflare’s AI first.' })
  if (body.messages.reduce((n, m) => n + bytes(m.content), 0) > MAX_INPUT_BYTES[body.task]) return json(413, { ok: false, error: 'too_large', message: 'That’s too long. Shorten it and try again.' })

  const d = setup(env, deps)
  const who = await person(request, d)
  if (who.down) return json(503, { ok: false, error: 'sign_in_check_failed', message: 'Your sign-in can’t be checked right now. No credits were used.' })
  if (!who.userId) return signIn()

  // Finish and settle even if the person closes the page, so credits and the budget stay right.
  const work = answer(body, who.userId, env, d)
  d.waitUntil(work.catch(() => undefined))
  return work.catch(() => json(503, { ok: false, error: 'ledger_unavailable', message: 'Credits can’t be checked right now, so the AI is paused.' }))
}

async function answer(body, userId, env, d) {
  const { task } = body
  const lastUser = body.messages[body.messages.length - 1].content
  // Drift's own client wraps a website request in instructions; judge only the person's words.
  const wording = task === 'site' ? lastUser.split('New request (data):\n').pop().split('\n\nReply with the JSON object only.')[0] : lastUser.split('\nQuestion:\n').pop()
  const previous = body.messages.findLast(m => m.role === 'assistant')?.advisor ?? null
  const chosen = task === 'advisor' ? chooseAdvisor(body.advisor, wording, previous) : null
  const difficulty = body.difficulty === 'auto' ? classify(task, wording, { hasSite: body.hasSite, advisor: chosen?.advisor }) : body.difficulty
  const photo = body.photo !== undefined
  const today = await d.ledger.today()
  const models = route({ model: body.model, task, difficulty, allowed: allowedModels(env.DRIFT_WORKERS_AI_MODELS), down: today.down, photo })
  if (!models.length && photo && body.model !== 'auto' && !MODELS[body.model].vision) return json(409, { ok: false, error: 'photo_not_supported', message: `${MODELS[body.model].label} can’t look at photos. Pick “Auto” to send one. Nothing was sent or used.` })
  if (!models.length) return json(503, { ok: false, error: 'model_unavailable', message: body.model === 'auto' ? `No free model is available right now. ${NOT_AI_OPTION}` : `${MODELS[body.model].label} isn’t available today. Pick another model or “Auto”.` })

  const system = task === 'site' ? `${SITE_SYSTEM_PROMPT}\n\n${SCHEMA_GUIDE}` : advisorPrompt(chosen.advisor, difficulty, { spoken: body.spoken === true, photo, today: dayInWords(d.now()) })
  const messages = [{ role: 'system', content: system }, ...body.messages.map(m => ({ role: m.role, content: m.advisor ? `[${profileOf(m.advisor).role}] ${m.content}` : m.content }))]
  const schema = task === 'site' ? builderTurnSchema(body.hasSite) : null
  // About three bytes per token, to keep the prompt and answer inside the model's window.
  const fits = models.filter(m => messages.reduce((n, x) => n + bytes(x.content), 0) / 3 + outputCap(m, task, difficulty) < MODELS[m].context)
  // Reserve enough for the costliest model that might be used, so a swap can't exceed it.
  const neurons = fits.length ? Math.max(...fits.map(m => worstCase(m, messages, schema, outputCap(m, task, difficulty), photo))) : Infinity
  if (neurons > d.ledger.userCap) return json(413, { ok: false, error: 'too_large', message: 'That’s too much for this model. Shorten it, or pick a lighter model.' })

  const price = body.repairOf ? 0 : creditPrice(fits[0], task, difficulty, photo)
  if (price > body.maxCredits) return json(409, { ok: false, error: 'price_changed', credits: { price }, difficulty, model: fits[0], message: `This needs ${price} credit${price === 1 ? '' : 's'}. Nothing was sent or used.` })

  const held = await d.ledger.reserve({ userId, requestId: body.requestId, task, model: fits[0], credits: price, neurons, repairOf: body.repairOf ?? null })
  if (!held.ok) {
    const [status, message] = REFUSED[held.reason]
    const wait = held.reason === 'shared_limit' || held.reason === 'personal_daily_limit' ? { resetsAt: nextUtcMidnight(d.now()) } : {}
    return json(status, { ok: false, error: held.reason, message, credits: { price, ...held.balance }, ...wait })
  }

  let out
  try {
    out = await call(fits, { env, d, task, difficulty, messages: photo ? withPhoto(messages, body.photo) : messages, schema })
  } catch {
    // Unexpected: keep the full neuron estimate, because the model may have run.
    out = { done: false, used: null, status: 502, reply: { ok: false, error: 'failed', message: 'The AI didn’t answer. Your credits were not used.' } }
  }
  // A failed free correction used nothing itself, but the draft it was correcting stays charged.
  if (body.repairOf && !out.done && typeof out.reply?.message === 'string') {
    out.reply.message = out.reply.message.replace('Your credits were not used.', 'The correction was free. The first draft still counts.')
  }
  // If this write fails the reservation stays: the budget errs high, and the credits come back
  // by themselves after ten minutes.
  const charged = !out.done ? 0 : out.short ? Math.min(price, SHORT_REPLY_CREDITS) : price
  const settled = await d.ledger.settle(held.job, { credits: charged, done: out.done, neurons: out.used }).then(() => true, () => false)
  const balance = settled ? await d.ledger.balance(userId).catch(() => null) : null
  const speaker = chosen && out.done ? { advisor: chosen.advisor, advisorRole: profileOf(chosen.advisor).role, avatar: chosen.advisor === TEAM ? TEAM_ASSISTANT.avatar : chosen.advisor, chosenBy: chosen.why } : {}
  return json(out.status, { ...out.reply, ...speaker, requestId: body.requestId, difficulty, credits: { price, charged, ...(balance ?? {}) } })
}

const dayInWords = t => t.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Puts the photo on the last message, in the shape both photo models document. */
function withPhoto(messages, url) {
  const last = messages[messages.length - 1]
  return [...messages.slice(0, -1), { role: 'user', content: [{ type: 'text', text: last.content }, { type: 'image_url', image_url: { url } }] }]
}

/** Runs the model. One attempt, plus one other free model only if Cloudflare refused the first. */
async function call(models, { env, d, task, difficulty, messages, schema }) {
  const fail = (status, error, message, used, extra = {}) => ({ done: false, used, status, reply: { ok: false, error, message: `${message} Your credits were not used.`, ...extra } })
  let problem = null
  for (const [n, alias] of models.entries()) {
    const m = MODELS[alias]
    const cap = outputCap(alias, task, difficulty)
    const input = { messages, max_tokens: cap, temperature: task === 'site' ? 0.6 : 0.5, ...(m.settings ?? {}) }
    if (schema && m.jsonMode) input.response_format = { type: 'json_schema', json_schema: JSON.parse(schema) }
    let raw
    let timer
    try {
      const limit = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timeout'), { driftTimeout: true })), d.timeoutMs[task]) })
      raw = await Promise.race([env.AI.run(m.id, input), limit])
    } catch (e) {
      problem = readError(e)
      if (problem.kind === 'model_gone') await d.ledger.flag(`model:${alias}`).catch(() => {})
      if ((problem.kind === 'busy' || problem.kind === 'model_gone') && n + 1 < models.length) continue
      const used = problem.ran ? null : 0
      if (problem.kind === 'allowance') {
        // Cloudflare's own count is the real one. Stop everyone until it resets.
        await d.ledger.flag('stop').catch(() => {})
        return fail(429, 'shared_limit', `Drift’s shared free AI for today is used up. It resets at 00:00 UTC. ${NOT_AI_OPTION}`, used, { resetsAt: nextUtcMidnight(d.now()) })
      }
      if (problem.kind === 'busy') return fail(503, 'busy_provider', 'Cloudflare’s free AI is busy. Try again in a minute.', used)
      if (problem.kind === 'model_gone') return fail(503, 'model_unavailable', `${m.label} isn’t available today. Pick another model or “Auto”.`, used)
      if (problem.kind === 'too_large') return fail(413, 'too_large', 'That’s too long for this model.', used)
      if (problem.kind === 'timeout') return fail(504, 'timeout', 'The AI took too long.', used)
      if (problem.kind === 'bad_format') return fail(502, 'invalid_output', 'The AI’s draft wasn’t in a usable format.', used)
      return fail(502, 'failed', 'The AI didn’t answer.', used)
    } finally {
      clearTimeout(timer)
    }

    const reply = readReply(raw)
    const used = reply.usage ? neuronsFor(alias, reply.usage.input, reply.usage.output) : null
    const cutOff = reply.cutOff || (reply.usage !== null && reply.usage.output >= cap)
    if (!reply.text) return fail(502, 'invalid_output', 'The AI sent an empty answer.', used)
    let short = false
    if (task === 'site') {
      if (cutOff) return fail(502, 'invalid_output', 'The draft was cut off before it was finished. Ask for fewer sections.', used)
      const parsed = safeParseJson(reply.text)
      if (parsed.ok) normalizeTurnShape(parsed.value)
      const turn = parsed.ok ? parseBuilderTurn(parsed.value) : null
      if (!turn?.ok) return fail(502, 'invalid_output', 'The AI’s draft wasn’t in a usable format.', used)
      // A question back, or an answer about the site, isn't a website draft, so it costs less.
      short = turn.turn.kind !== 'create' && turn.turn.kind !== 'edit'
    }
    return {
      done: true, short, used, status: 200,
      reply: { ok: true, origin: 'free_cloud_ai', engine: 'workers_ai', model: alias, modelLabel: m.label, switchedFrom: n > 0 ? models[0] : null, switchedFromLabel: n > 0 ? MODELS[models[0]].label : null, finishReason: cutOff ? 'length' : 'stop', text: reply.text.slice(0, 64 * 1024) },
    }
  }
  return fail(503, 'model_unavailable', 'No free model is available right now.', problem?.ran ? null : 0)
}
