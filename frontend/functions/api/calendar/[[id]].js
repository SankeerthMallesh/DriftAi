// The signed-in person's calendar: /api/calendar and /api/calendar/<event id>.
// Saved in Cloudflare D1 (server/calendar/calendar.js). No other server is involved.
import { handleCalendar } from '../../../server/calendar/calendar.js'

export const onRequest = context =>
  handleCalendar(context.request, context.env, { id: context.params?.id?.[0], waitUntil: p => context.waitUntil?.(p) })
