// A signed-in person's calendar entries, kept in the site's free database. See server/saved/handler.js
import { handleSaved } from '../../../server/saved/handler.js'

export const onRequest = context => handleSaved(context.request, context.env, { waitUntil: p => context.waitUntil?.(p) })
