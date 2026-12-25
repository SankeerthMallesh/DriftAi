// Advisors and website builder on Workers AI's free allocation, with trial credits.
// OFF until DRIFT_WORKERS_AI_ENABLED and the other gates are set: docs/intelligence/WORKERS_AI_CREDITS.md
// The existing /free-chat route is separate and unchanged.
import { json } from '../../../server/intelligence/freeChat.js'
import { workersAiAnswer, workersAiStatus } from '../../../server/intelligence/workersAi/handler.js'

export const onRequestGet = context => workersAiStatus(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequestPost = context => workersAiAnswer(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
