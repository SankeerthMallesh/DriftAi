/**
 * Drift Cloud AI: Groq first, Google's free tier as the backup.
 *
 * Groq (gpt-oss-120b, free plan) answers when it is set up. Google's free model is tried once,
 * only when Groq's free allowance is used up, Groq doesn't answer, or Groq isn't set up; never
 * after the visitor's own daily limit, a bad request, or an answer that didn't fit the format.
 * That last rule covers the whole message: when Groq refuses a draft for its format and the website
 * builder sends its one correction request, that request stays with Groq too (groqFree.js marks
 * anything that goes wrong with it as noBackup).
 * Both are free-plan only (see groqFree.js and geminiFree.js), so a fallback can't cost money.
 */
import { CONSENT_VERSION } from './freeChat.js'
import { geminiPolicy, handleGeminiChat, GEMINI_MODEL_ALIAS } from './geminiFree.js'
import { groqPolicy, handleGroqChat, GROQ_MODEL_ALIAS } from './groqFree.js'

/** True when this deployment uses the Groq/Google cloud route rather than Workers AI. */
export function cloudChainSelected(env) {
  return !!env && (env.DRIFT_CLOUD_PROVIDER === 'groq' || geminiPolicy(env).ready)
}

export function cloudChainCapabilities(env) {
  const g = groqPolicy(env)
  const m = geminiPolicy(env)
  const base = { localInference: 'determined-in-browser' }
  if (g.ready) return { ...base, freeCloud: { ready: true, reasons: [], provider: 'groq', fallback: m.ready ? 'google' : null, modelAlias: GROQ_MODEL_ALIAS, consentVersion: CONSENT_VERSION } }
  if (m.ready) return { ...base, freeCloud: { ready: true, reasons: [], provider: 'google', fallback: null, modelAlias: GEMINI_MODEL_ALIAS, consentVersion: CONSENT_VERSION } }
  return { ...base, freeCloud: { ready: false, reasons: [...new Set([...g.reasons, ...m.reasons])], provider: null, fallback: null, modelAlias: null, consentVersion: CONSENT_VERSION } }
}

async function errorOf(res) {
  try {
    return await res.clone().json()
  } catch {
    return null
  }
}

/** Whether a Groq answer should be handed to the backup instead of returned. */
async function groqShouldFallBack(res) {
  if (res.ok) return false
  const said = await errorOf(res)
  if (said?.noBackup === true) return false
  if (res.status === 429) return said?.reason === 'provider_free_limit'
  if (res.status === 503) return said?.error === 'not_configured'
  if (res.status === 502 || res.status === 504) return said?.error !== 'invalid_output'
  return false
}

/** deps: { groq, google } — passed to each handler (tests inject fetch, counter and now). */
export async function handleCloudChat(request, env, deps = {}) {
  const groqOn = groqPolicy(env).ready
  const backupOn = geminiPolicy(env).ready
  if (!groqOn) return backupOn ? handleGeminiChat(request, env, deps.google) : handleGroqChat(request, env, deps.groq)
  if (!backupOn) return handleGroqChat(request, env, deps.groq)
  const res = await handleGroqChat(request.clone(), env, deps.groq)
  if (!(await groqShouldFallBack(res))) return res
  // Groq already counted this request against the visitor's day.
  return handleGeminiChat(request, env, { ...deps.google, skipVisitorCount: true })
}
