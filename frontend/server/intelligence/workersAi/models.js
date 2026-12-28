/**
 * Free Workers AI models Drift may use, what each costs, and which one answers what.
 *
 * Sources (developers.cloudflare.com, read 2026-12-23):
 *   rates, and which models need a paid plan   /workers-ai/platform/pricing/
 *   context windows, input and output fields   /workers-ai/models/<model>/
 *   models with documented JSON Mode           /workers-ai/features/json-mode/
 * None of these four is on the pricing page's "requires a paid billing method" list. Check again
 * whenever DRIFT_CLOUD_POLICY_EXPIRES_AT is renewed: models are retired and prices change.
 */

/** Rates are neurons per million tokens. `reasoning`: the model thinks before it answers, and
 *  Cloudflare counts that hidden thinking as output.
 *  `label` is what people see in the picker, receipts and errors: the level, never the model's own name. */
export const MODELS = Object.freeze({
  'gpt-oss-20b': Object.freeze({
    id: '@cf/openai/gpt-oss-20b', label: 'Deep', inPerM: 18182, outPerM: 27273, context: 128000, jsonMode: false, reasoning: true,
    note: 'Quick, and uses the fewest credits. Good for short questions and small edits.',
  }),
  'gpt-oss-120b': Object.freeze({
    id: '@cf/openai/gpt-oss-120b', label: 'Spark', inPerM: 31818, outPerM: 68182, context: 128000, jsonMode: false, reasoning: true,
    note: 'Best all-rounder for advice and whole websites.',
  }),
  'qwen2.5-coder-32b': Object.freeze({
    id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Flow', inPerM: 60000, outPerM: 90909, context: 32768, jsonMode: false, reasoning: false,
    note: 'Made for code and page structure. Good for websites.',
  }),
  'llama-3.3-70b': Object.freeze({
    id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Alternative', inPerM: 26668, outPerM: 204805, context: 24000, jsonMode: true, reasoning: false,
    note: 'Different writing style, but uses the most credits.',
  }),
})

export const TASKS = Object.freeze(['advisor', 'site'])
export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard'])

/**
 * Per task and difficulty: `in`/`out` are the typical tokens used to set the credit price, `cap`
 * is the hard output limit sent to the model and reserved in full before the call. `think` is extra
 * room for models that reason first, so hidden thinking doesn't cut the answer short. The input
 * schema has no documented field for turning reasoning down, so none is sent.
 */
const PROFILE = Object.freeze({
  advisor: { easy: { in: 900, out: 300, cap: 600, think: 600 }, medium: { in: 1200, out: 600, cap: 1000, think: 800 }, hard: { in: 1600, out: 1200, cap: 1800, think: 1500 } },
  site: { easy: { in: 5000, out: 600, cap: 2000, think: 1000 }, medium: { in: 5000, out: 2500, cap: 4000, think: 1500 }, hard: { in: 5500, out: 3500, cap: 5000, think: 2500 } },
})

/** One credit stands for about this many neurons of typical use. */
export const NEURONS_PER_CREDIT = 40

/**
 * The model "auto" picks, then the one other free model it may use if Cloudflare says the first is
 * busy or gone. A model the person picked by hand is never swapped for another.
 */
const AUTO = Object.freeze({
  advisor: { easy: ['gpt-oss-20b', 'gpt-oss-120b'], medium: ['gpt-oss-120b', 'gpt-oss-20b'], hard: ['gpt-oss-120b', 'gpt-oss-20b'] },
  site: { easy: ['gpt-oss-20b', 'gpt-oss-120b'], medium: ['gpt-oss-120b', 'gpt-oss-20b'], hard: ['gpt-oss-120b', 'gpt-oss-20b'] },
})

const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k)
export const isModel = alias => own(MODELS, alias)

export function neuronsFor(alias, inTokens, outTokens) {
  if (!isModel(alias)) throw new Error('unknown model')
  if (!Number.isFinite(inTokens) || !Number.isFinite(outTokens) || inTokens < 0 || outTokens < 0) throw new Error('unknown usage')
  const m = MODELS[alias]
  return Math.max(1, Math.ceil((inTokens * m.inPerM + outTokens * m.outPerM) / 1e6))
}

/** The fixed price shown before sending. It does not change with the length of the answer. */
export function creditPrice(alias, task, difficulty) {
  const p = PROFILE[task][difficulty]
  return Math.max(1, Math.ceil(neuronsFor(alias, p.in, p.out + (MODELS[alias].reasoning ? p.think / 2 : 0)) / NEURONS_PER_CREDIT))
}

export const outputCap = (alias, task, difficulty) => PROFILE[task][difficulty].cap + (MODELS[alias].reasoning ? PROFILE[task][difficulty].think : 0)

const HARD_WORDS = /\b(compare|trade-?offs?|scenario|forecast|projection|strateg\w+|prioriti[sz]e|negotiat\w+|business plan|pros and cons|step[- ]by[- ]step|what if|worst case|lease|loan|expand\w*|second (?:shop|store|location))\b/gi
const HARD_SITE = /\b(rebuild|start over|from scratch|redesign|restructure|calculator|pricing table)\b/i

/** Rule-based difficulty, so choosing a model never costs a model call. */
export function classify(task, text, { hasSite = false, advisor = null } = {}) {
  const t = typeof text === 'string' ? text.trim() : ''
  if (task === 'site') {
    if (!hasSite) return t.length > 900 || HARD_SITE.test(t) ? 'hard' : 'medium'
    if (HARD_SITE.test(t)) return 'hard'
    return t.length > 240 || (t.match(/\b(and|also|then)\b/gi) ?? []).length >= 3 ? 'medium' : 'easy'
  }
  const signals = new Set((t.match(HARD_WORDS) ?? []).map(w => w.toLowerCase())).size
  const numbers = (t.match(/\d[\d,.]*/g) ?? []).length
  const questions = (t.match(/\?/g) ?? []).length
  if (signals >= 2 || t.length > 700 || questions >= 3 || (signals >= 1 && numbers >= 3)) return 'hard'
  // The Virtual CFO weighs several areas at once, so it never gets the short treatment.
  if (signals || t.length > 160 || numbers >= 3 || questions === 2 || advisor === 'cfo_bot') return 'medium'
  return 'easy'
}

/**
 * Models to try, in order. `allowed` are the models the owner left on; `down` are the ones
 * Cloudflare refused today. Empty means nothing suitable is available.
 */
export function route({ model, task, difficulty, allowed, down = new Set() }) {
  const usable = alias => allowed.includes(alias) && !down.has(alias)
  if (model !== 'auto') return usable(model) ? [model] : []
  return AUTO[task][difficulty].filter(usable)
}

/** Owner's list of models, from DRIFT_WORKERS_AI_MODELS. null means the setting has a mistake. */
export function allowedModels(setting) {
  if (setting === undefined || setting === null || setting === '') return Object.keys(MODELS)
  if (typeof setting !== 'string') return null
  const list = [...new Set(setting.split(',').map(s => s.trim()).filter(Boolean))]
  return list.length && list.every(isModel) ? list : null
}
