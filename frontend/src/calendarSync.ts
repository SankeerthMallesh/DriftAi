import type { CalendarEvent } from './types.ts'

const MAX_FAILURES = 3

/** IDs handed out by the calendar on Cloudflare. Anything else was never saved there. */
const onServer = (id: string) => id.startsWith('cal_')

/**
 * True for an event whose latest version may exist only in this browser: a change the server never
 * confirmed, or an event confirmed by the earlier server, which is gone. Events made while signed
 * out ("device") and old examples stay in the browser.
 */
export function needsUpload(e: CalendarEvent): boolean {
  if (e.id.startsWith('seed-') || e.syncState === 'device') return false
  return e.syncState !== 'confirmed' || !onServer(e.id)
}

/**
 * Uploads what only this browser has, then reads the server's list. An event leaves the browser's
 * copy only when the server had confirmed it and no longer lists it (deleted on another device).
 *
 * `upload` answers null when it fails; that event waits for the next visit. Several failures in a
 * row look like an outage, so the rest wait too.
 * `list` answers null when the server can't be read.
 */
export async function syncCalendar(
  local: CalendarEvent[],
  upload: (e: CalendarEvent) => Promise<CalendarEvent | null>,
  list: () => Promise<CalendarEvent[] | null>,
): Promise<{ events: CalendarEvent[]; read: boolean }> {
  // Read first, so an outage costs one failed request and not one for each waiting event.
  let remote = await list()
  if (!remote) return { events: local, read: false }
  const waiting = local.filter(needsUpload)
  const saved = new Map<string, CalendarEvent>()
  let failures = 0
  for (const e of waiting) {
    const done = await upload(e)
    if (!done) {
      if (++failures === MAX_FAILURES) break
      continue
    }
    failures = 0
    saved.set(e.id, done)
  }
  if (saved.size) remote = (await list()) ?? [...new Map([...remote, ...saved.values()].map(e => [e.id, e])).values()]
  const byId = new Map(remote.map(e => [e.id, { ...e, syncState: 'confirmed' as const } as CalendarEvent]))
  for (const e of local) {
    if (saved.has(e.id) || (!needsUpload(e) && e.syncState === 'confirmed' && onServer(e.id))) continue
    byId.set(e.id, { ...e, syncState: needsUpload(e) ? 'unconfirmed' : 'device' })
  }
  return { events: [...byId.values()], read: true }
}
