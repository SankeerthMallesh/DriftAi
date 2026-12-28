// The advisor chat, on Workers AI's free allocation. Settings and limits: server/intelligence/chat/handler.js
import { json } from '../../../server/intelligence/freeChat.js'
import { chatAnswer, chatStatus } from '../../../server/intelligence/chat/handler.js'

export const onRequestGet = context => chatStatus(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequestPost = context => chatAnswer(context.request, context.env, { waitUntil: p => context.waitUntil(p) })
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
