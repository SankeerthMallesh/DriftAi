// Connect a person's own Notion or Google Calendar. Off until the owner sets it up: docs/CONNECTIONS.md
import { handleConnect } from '../../../server/connect/handler.js'

export const onRequest = context => handleConnect(context.request, context.env, { waitUntil: p => context.waitUntil?.(p) })
