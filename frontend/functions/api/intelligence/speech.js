// The workspace chat's microphone and voice call. The recording is never kept: server/intelligence/workersAi/speech.js
// The homepage chat has its own address, /api/intelligence/transcribe, with its own daily credits.
import { json } from '../../../server/intelligence/freeChat.js'
import { transcribe } from '../../../server/intelligence/workersAi/speech.js'

export const onRequestPost = context => transcribe(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
