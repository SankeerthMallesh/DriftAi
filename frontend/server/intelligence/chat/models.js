/**
 * The free models behind the advisor chat, what each costs, and which intensity uses which.
 * All run on Cloudflare Workers AI's free daily allocation, through the AI binding. No other company.
 *
 * Sources (developers.cloudflare.com, read 2026-12-26): /workers-ai/platform/pricing/ for the rates
 * and the list of models that need a paid plan (none of these is on it), and each model's own page.
 * Photo size: Google's Gemma 4 page caps one picture at 1,120 tokens (ai.google.dev/gemma/docs/capabilities/vision).
 */
export const CHAT_MODELS = Object.freeze({
  'gemma-4-26b': Object.freeze({ id: '@cf/google/gemma-4-26b-a4b-it', label: 'Gemma 4 26B', inPerM: 9091, outPerM: 27273, tier: 'quick', sees: true, thinkSwitch: true, note: 'Fast answers to simple questions. It can also read photos.' }),
  'glm-4.7-flash': Object.freeze({ id: '@cf/zai-org/glm-4.7-flash', label: 'GLM 4.7 Flash', inPerM: 5500, outPerM: 36400, tier: 'balanced', sees: false, thinkSwitch: true, note: 'Good in many languages.' }),
  'gpt-oss-20b': Object.freeze({ id: '@cf/openai/gpt-oss-20b', label: 'GPT-OSS 20B', inPerM: 18182, outPerM: 27273, tier: 'balanced', sees: false, thinkSwitch: false, note: 'Good for most business questions.' }),
  'gpt-oss-120b': Object.freeze({ id: '@cf/openai/gpt-oss-120b', label: 'GPT-OSS 120B', inPerM: 31818, outPerM: 68182, tier: 'deep', sees: false, thinkSwitch: false, note: 'The strongest here. For big decisions with trade-offs.' }),
})
/** Speech to text. Priced by the minute; every started minute is counted whole. */
export const SPEECH = Object.freeze({ alias: 'whisper', id: '@cf/openai/whisper-large-v3-turbo', label: 'Whisper', neuronsPerMinute: 46.63, maxSeconds: 30 })

/**
 * `in`/`out` are typical tokens and set the price. `cap` is the hard limit on the answer, `think` the
 * extra room for models that reason first. `stop` is the share of the site's day after which this
 * kind closes: the dear ones close first, so quick answers last longest for everybody.
 */
export const TIERS = Object.freeze({
  quick: Object.freeze({ label: 'Deep', blurb: 'A short answer in a few seconds.', in: 900, out: 300, cap: 500, think: 0, stop: 0.97 }),
  balanced: Object.freeze({ label: 'Flow', blurb: 'A recommendation, the reason and a next step.', in: 1200, out: 600, cap: 1000, think: 800, stop: 0.85 }),
  deep: Object.freeze({ label: 'Spark', blurb: 'Options, trade-offs and risks. Slower.', in: 1600, out: 1200, cap: 1800, think: 1500, stop: 0.65 }),
})
export const PHOTO = Object.freeze({ tokens: 1120, in: 900, out: 450, cap: 700, stop: 0.8 })
export const VOICE_STOP = 0.8
export const isTier = v => typeof v === 'string' && Object.hasOwn(TIERS, v)
export const isChatModel = v => typeof v === 'string' && Object.hasOwn(CHAT_MODELS, v)

/** First choice, then the one free backup used only when Cloudflare says the first is busy or gone. */
const AUTO = Object.freeze({ quick: ['gemma-4-26b', 'glm-4.7-flash'], balanced: ['gpt-oss-20b', 'glm-4.7-flash'], deep: ['gpt-oss-120b', 'gpt-oss-20b'] })

/** One credit stands for about this many neurons of typical use. */
export const NEURONS_PER_CREDIT = 25

export function neurons(alias, inTokens, outTokens) {
  if (!isChatModel(alias) || !Number.isFinite(inTokens) || !Number.isFinite(outTokens) || inTokens < 0 || outTokens < 0) throw new Error('unknown usage')
  const m = CHAT_MODELS[alias]
  return Math.max(1, Math.ceil((inTokens * m.inPerM + outTokens * m.outPerM) / 1e6))
}
const credits = n => Math.max(1, Math.round(n / NEURONS_PER_CREDIT))
/** The exact price shown before sending. It does not change with the length of the answer. */
export const priceOf = (alias, tier) => credits(neurons(alias, TIERS[tier].in, TIERS[tier].out + TIERS[tier].think / 2))
export const PHOTO_PRICE = credits(neurons('gemma-4-26b', PHOTO.in + PHOTO.tokens, PHOTO.out))
export const VOICE_PRICE = credits(SPEECH.neuronsPerMinute)

/** Models to try, in order. A model picked by hand is the only one: it is never swapped. */
export function routeChat({ tier, model = null, photo = false, down = new Set() }) {
  const list = photo ? ['gemma-4-26b'] : model ? [model] : AUTO[tier]
  return list.filter(a => !down.has(a))
}
