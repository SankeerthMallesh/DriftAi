// Voice clips for the advisor chat, turned into words. The clip is never kept: server/intelligence/chat/handler.js
import { json } from '../../../server/intelligence/freeChat.js'
import { chatTranscribe } from '../../../server/intelligence/chat/handler.js'

export const onRequestPost = context => chatTranscribe(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
