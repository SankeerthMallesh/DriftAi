// Paid plans through Stripe. Off until the owner sets it up: docs/PAYMENTS.md
import { handleBilling } from '../../../server/billing/handler.js'

export const onRequest = context => handleBilling(context.request, context.env, { waitUntil: p => context.waitUntil?.(p) })
