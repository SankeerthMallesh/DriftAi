/**
 * OPTIONAL free-only Workers AI fallback for devices that can't run the local model well.
 * OFF until the owner configures every gate below on the Cloudflare Pages project
 * (owner decision, 2026-12-20; setup in docs/intelligence/FREE_CLOUD_SETUP.md).
 *
 * Every gate runs before the binding is touched. Absent, invalid or unknown configuration means
 * "not configured". There is no paid path, no REST token, no AI Gateway, no external endpoint,
 * no retry, and no advice to upgrade. A flag is never proof of a free plan: the operator must
 * verify the account separately (see DRIFT_INTELLIGENCE.md §7) and the provider's own hard limit
 * is what actually prevents spend.
 *
 * This file lives outside `functions/` so it is not itself a route.
 */

import { SCHEMA_GUIDE } from '../../src/intelligence/site/document.ts'
import { SITE_SYSTEM_PROMPT } from '../../src/intelligence/site/prompt.ts'
import { builderTurnSchema } from '../../src/intelligence/site/schema.ts'

export const CONSENT_VERSION = 'drift-cloud-consent-1'
const MAX_BODY_BYTES = 64 * 1024
const MAX_MESSAGES = 12
const MAX_INPUT_TOKENS_UPPER_BOUND = 12000
/** Output caps per task; the request may ask for less, never more. */
const OUTPUT_CAP = { site: 1536, advisor: 384, general: 384 }
const CALL_TIMEOUT_MS = 30_000
const TASKS = new Set(['site', 'advisor', 'general'])

/**
 * Reviewed alias → Workers AI model. Rates are neurons per million tokens, copied from
 * developers.cloudflare.com/workers-ai/platform/pricing/ (page dated 2026-12-14, read 2026-12-20).
 * None of these needs Workers Paid. `jsonMode`: listed on the Workers AI JSON Mode page
 * (dated 2026-09-14), so the site schema is sent as response_format.
 * Re-check the rates whenever DRIFT_CLOUD_POLICY_EXPIRES_AT is renewed.
 */
export const APPROVED_FREE_MODELS = Object.freeze({
  'gemma-4-26b': Object.freeze({ id: '@cf/google/gemma-4-26b-a4b-it', inPerM: 9091, outPerM: 27273, jsonMode: false }),
  'llama-3.3-70b': Object.freeze({ id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', inPerM: 26668, outPerM: 204805, jsonMode: true }),
})

const modelOf = (entry) => (typeof entry === 'string' ? { id: entry, jsonMode: false } : entry)

/** Pessimistic neuron estimate for a reviewed model entry: rounded up, never zero. */
export function neuronsForModel(entry, inTokens, outTokens) {
  const m = modelOf(entry)
  if (!Number.isFinite(m.inPerM) || !Number.isFinite(m.outPerM) || m.inPerM <= 0 || m.outPerM <= 0) throw new Error('unknown rate')
  return Math.max(1, Math.ceil((inTokens * m.inPerM + outTokens * m.outPerM) / 1e6))
}

export const SYSTEM_BY_TASK = {
  site: `${SITE_SYSTEM_PROMPT}\n\n${SCHEMA_GUIDE}`,
  advisor: 'You are a concise small-business advisor. Use only facts provided. Never invent figures. Respect stated constraints.',
  general: 'Answer briefly and say what you cannot do.',
}

const enc = new TextEncoder()

export function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
  })
}

/** Pure policy evaluation. Returns { ready, reasons[] }. Never returns or logs secret values. */
export function evaluatePolicy(env, deps = {}, now = new Date()) {
  const reasons = []
  const allowed = deps.allowedModels ?? APPROVED_FREE_MODELS
  if (!env || env.DRIFT_FREE_CLOUD_ENABLED !== 'true') reasons.push('kill_switch_off')
  if (!env || env.DRIFT_CLOUD_FREE_PLAN_VERIFIED !== 'true') reasons.push('free_plan_not_attested')
  const expires = env && typeof env.DRIFT_CLOUD_POLICY_EXPIRES_AT === 'string' ? Date.parse(env.DRIFT_CLOUD_POLICY_EXPIRES_AT) : NaN
  if (!Number.isFinite(expires) || expires <= now.getTime()) reasons.push('policy_review_expired_or_unknown')
  const alias = env && env.DRIFT_APPROVED_FREE_MODEL
  if (typeof alias !== 'string' || !Object.prototype.hasOwnProperty.call(allowed, alias)) reasons.push('model_not_approved')
  const spend = env ? env.DRIFT_MAX_AI_SPEND : undefined
  if (!(spend === undefined || spend === '0')) reasons.push('spend_cap_not_zero')
  if (!env || !env.AI || typeof env.AI.run !== 'function') reasons.push('binding_missing')
  if (!deps.limiter || typeof deps.limiter.reserve !== 'function') reasons.push('no_verified_atomic_limiter')
  if (typeof deps.neuronsFor !== 'function') reasons.push('unknown_neuron_conversion')
  if (typeof deps.verifySession !== 'function') reasons.push('no_verified_session')
  const model = reasons.length === 0 ? modelOf(allowed[alias]) : null
  return { ready: reasons.length === 0, reasons, alias: model ? alias : null, modelId: model ? model.id : null, model }
}

export function capabilities(env, deps = {}, now = new Date()) {
  const p = evaluatePolicy(env, deps, now)
  return { localInference: 'determined-in-browser', freeCloud: { ready: p.ready, reasons: p.reasons, consentVersion: CONSENT_VERSION, modelAlias: p.alias } }
}

function nextUtcMidnight(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString()
}

function upperBoundTokens(messages) {
  return 16 + messages.reduce((n, m) => n + enc.encode(m.content).length + 8, 0)
}

export function validateBody(body) {
  const issues = []
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['body must be an object']
  const allowed = ['requestId', 'task', 'modelAlias', 'consentVersion', 'messages', 'hasSite', 'maxOutputTokens', 'afterFormatRefusal']
  for (const k of Object.keys(body)) if (!allowed.includes(k)) issues.push(`unknown field ${k}`)
  if (typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(body.requestId)) issues.push('requestId')
  if (!TASKS.has(body.task)) issues.push('task')
  if (typeof body.modelAlias !== 'string') issues.push('modelAlias')
  if (body.hasSite !== undefined && typeof body.hasSite !== 'boolean') issues.push('hasSite')
  if (body.afterFormatRefusal !== undefined && typeof body.afterFormatRefusal !== 'boolean') issues.push('afterFormatRefusal')
  if (body.maxOutputTokens !== undefined && !(Number.isInteger(body.maxOutputTokens) && body.maxOutputTokens >= 16)) issues.push('maxOutputTokens')
  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > MAX_MESSAGES) issues.push('messages')
  else
    body.messages.forEach((m, n) => {
      if (!m || typeof m !== 'object') return issues.push(`messages[${n}]`)
      for (const k of Object.keys(m)) if (k !== 'role' && k !== 'content') issues.push(`messages[${n}].${k}`)
      if (m.role !== 'user' && m.role !== 'assistant') issues.push(`messages[${n}].role`)
      if (typeof m.content !== 'string' || m.content.length > 16000) issues.push(`messages[${n}].content`)
    })
  return issues
}

/**
 * deps (all required for the route to work; absent → 503):
 *   verifySession(request) → Promise<{ userId } | null>   existing verified session only
 *   limiter.reserve({ userId, neurons }) → Promise<{ ok, reason?, release() }>  atomic, free
 *   neuronsFor(model, inTokens, outTokens) → pessimistic integer, documented conversion
 *   allowedModels (tests only)
 */
export async function handleFreeChat(request, env, deps = {}, now = new Date()) {
  const policy = evaluatePolicy(env, deps, now)
  if (!policy.ready) return json(503, { ok: false, error: 'not_configured', message: 'Free cloud AI is off. Use the local model on this device.' })
  if (request.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' })

  const url = new URL(request.url)
  const origin = request.headers.get('origin')
  if (!origin || origin !== url.origin) return json(403, { ok: false, error: 'forbidden', message: 'Cross-origin requests are not allowed.' })
  if (request.headers.get('x-drift-request') !== 'intelligence') return json(403, { ok: false, error: 'forbidden', message: 'Missing request header.' })
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return json(422, { ok: false, error: 'invalid', message: 'JSON required.' })

  let session
  try {
    session = await deps.verifySession(request)
  } catch {
    // The check itself couldn't be done. That is not "signed out", and never "signed in".
    return json(503, { ok: false, error: 'sign_in_check_failed', message: 'Your sign-in can’t be checked right now. Try again in a moment.' })
  }
  if (!session || typeof session.userId !== 'string') return json(403, { ok: false, error: 'forbidden', message: 'Sign in first.' })

  const declared = Number(request.headers.get('content-length') || '0')
  if (declared > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' })
  const raw = await request.text()
  if (enc.encode(raw).length > MAX_BODY_BYTES) return json(413, { ok: false, error: 'too_large' })
  let body
  try {
    body = JSON.parse(raw, (k, v) => {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw new Error('bad key')
      return v
    })
  } catch {
    return json(422, { ok: false, error: 'invalid', message: 'Malformed JSON.' })
  }
  const issues = validateBody(body)
  if (issues.length) return json(422, { ok: false, error: 'invalid', fields: issues.slice(0, 10) })
  if (body.consentVersion !== CONSENT_VERSION) return json(403, { ok: false, error: 'consent_required' })
  if (body.modelAlias !== policy.alias) return json(422, { ok: false, error: 'invalid', fields: ['modelAlias'] })

  const messages = [{ role: 'system', content: SYSTEM_BY_TASK[body.task] }, ...body.messages.map(m => ({ role: m.role, content: m.content }))]
  const inTokens = upperBoundTokens(messages)
  if (inTokens > MAX_INPUT_TOKENS_UPPER_BOUND) return json(413, { ok: false, error: 'too_large', message: 'Shorten the request.' })

  const outTokens = Math.min(OUTPUT_CAP[body.task], body.maxOutputTokens ?? OUTPUT_CAP[body.task])
  let neurons
  try {
    neurons = deps.neuronsFor(policy.model, inTokens, outTokens)
  } catch {
    neurons = NaN
  }
  if (!Number.isInteger(neurons) || neurons <= 0) return json(503, { ok: false, error: 'not_configured', message: 'Usage cannot be estimated, so no call was made.' })
  const reservation = await deps.limiter.reserve({ userId: session.userId, neurons }).catch(() => ({ ok: false, reason: 'limiter_error' }))
  if (!reservation || !reservation.ok) return json(429, { ok: false, error: 'quota', reason: reservation?.reason ?? 'limit', resetAt: nextUtcMidnight(now), message: 'Today’s free allowance is used up. The local model still works.' })

  let invoked = false
  try {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { driftTimeout: true })), CALL_TIMEOUT_MS))
    invoked = true
    const input = { messages, max_tokens: outTokens }
    // JSON Mode only on models the Workers AI docs list for it, and only for a known site turn.
    if (body.task === 'site' && typeof body.hasSite === 'boolean' && policy.model.jsonMode) input.response_format = { type: 'json_schema', json_schema: JSON.parse(builderTurnSchema(body.hasSite)) }
    const result = await Promise.race([env.AI.run(policy.modelId, input), timeout])
    const response = result ? result.response : undefined
    // In JSON Mode Workers AI may hand back the parsed object rather than a string.
    const text = typeof response === 'string' ? response : response && typeof response === 'object' ? JSON.stringify(response) : ''
    if (!text) return json(502, { ok: false, error: 'invalid_output' })
    return json(200, { ok: true, origin: 'free_cloud_ai', model: policy.alias, text: text.slice(0, 64 * 1024) })
  } catch (e) {
    if (e && e.driftTimeout) return json(504, { ok: false, error: 'deadline' })
    const msg = e && typeof e.message === 'string' ? e.message : ''
    if (/\b3036\b/.test(msg)) return json(429, { ok: false, error: 'quota', reason: 'provider_daily_allocation', resetAt: nextUtcMidnight(now), message: 'The free daily allowance is used up. The local model still works.' })
    if (/\b3040\b/.test(msg)) return json(503, { ok: false, error: 'capacity', message: 'The free service is busy right now. The local model still works.' })
    return json(502, { ok: false, error: 'upstream', message: 'The free cloud model failed. Nothing was retried.' })
  } finally {
    // Capacity is released only when we can prove the binding was never invoked.
    if (!invoked && reservation && typeof reservation.release === 'function') reservation.release()
  }
}
