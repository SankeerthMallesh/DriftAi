// Speech to text for the microphone and call buttons. Its own address, because /transcribe belongs to the advisor chat. Off until the same settings as ./ai.js are in place.
import { json } from '../../../server/intelligence/freeChat.js'
import { transcribe } from '../../../server/intelligence/workersAi/speech.js'

export const onRequestPost = context => transcribe(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
