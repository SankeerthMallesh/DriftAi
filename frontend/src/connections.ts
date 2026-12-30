/** The browser's side of Connections. It only ever sees what is available, a connection's name, and short lists. */
export type ServiceId = 'notion' | 'google-calendar'
export interface Service { id: ServiceId; name: string; available: boolean; connected: { label: string; since: number } | null }
export interface Item { title: string; when: string; url: string }
export type Status = { state: 'loading' } | { state: 'offline'; why: 'missing' | 'unreachable' } | { state: 'ready'; signedIn: boolean; services: Service[] }

const IDS: ServiceId[] = ['notion', 'google-calendar']
/** Where each service's own sign-in page lives. Anything else the server might answer is refused. */
const SIGN_IN: Record<ServiceId, string> = { notion: 'https://api.notion.com/v1/oauth/authorize', 'google-calendar': 'https://accounts.google.com/o/oauth2/v2/auth' }

const PROBLEMS: Record<string, string> = {
  sign_in_first: 'Your sign-in ended. Sign in again, then retry.',
  sign_in_unavailable: 'Drift could not check your sign-in. Try again in a moment.',
  not_set_up: 'This connection is not set up on Drift yet.',
  reconnect: 'Access ended. Disconnect, then connect again.',
  not_connected: 'This is no longer connected.',
  one_at_a_time: 'Already loading. Try again in a moment.',
  service_busy: 'The service is getting too many requests. Wait a minute, then try again.',
  service_error: 'The service sent back an answer Drift could not read. Try again in a few minutes.',
}
async function ask(method: string, path = ''): Promise<{ ok: boolean; data: Record<string, unknown>; error: string; answered: boolean }> {
  let answered = false
  try {
    const res = await fetch('/api/connect' + path, { method, signal: AbortSignal.timeout(25_000) })
    answered = true
    const data = await res.json() as Record<string, unknown>
    const code = typeof data?.error === 'string' ? data.error : ''
    return { ok: res.ok && data?.ok === true, data, error: PROBLEMS[code] ?? 'That did not work. Try again in a moment.', answered }
  } catch { return { ok: false, data: {}, error: 'Drift could not be reached. Check your connection and try again.', answered } }
}

export async function loadStatus(): Promise<Status> {
  const { ok, data, answered } = await ask('GET')
  if (!ok || !Array.isArray(data.services)) return { state: 'offline', why: answered ? 'missing' : 'unreachable' }
  return { state: 'ready', signedIn: data.signedIn === true, services: (data.services as Service[]).filter(s => IDS.includes(s?.id)) }
}
/** Goes to the service's own sign-in page, or answers what went wrong. */
export async function connect(id: ServiceId, go: (url: string) => void = url => location.assign(url)): Promise<string | null> {
  const { ok, data, error } = await ask('POST', '/' + id)
  if (!ok) return error
  if (typeof data.url !== 'string' || !data.url.startsWith(SIGN_IN[id] + '?')) return 'Drift got an unexpected address and stopped.'
  go(data.url)
  return null
}
export async function disconnect(id: ServiceId): Promise<{ ok: boolean; text: string }> {
  const { ok, data, error } = await ask('DELETE', '/' + id)
  if (!ok) return { ok, text: error }
  return { ok, text: data.revoked === true ? 'Disconnected. Drift’s access is removed.' : 'Drift forgot its key, but the service did not confirm. Remove Drift in that service’s own settings too.' }
}
export async function readItems(id: ServiceId): Promise<{ items: Item[] | null; error: string }> {
  const { ok, data, error } = await ask('GET', '/' + id)
  return ok && Array.isArray(data.items) ? { items: data.items as Item[], error: '' } : { items: null, error }
}

let arrived: { at: number; note: ReturnType<typeof resultFrom> } | null = null
/** The page is rebuilt once sign-in is confirmed, a moment after it opens. The result has to survive that, and only that. */
export function arrival(hash: string, now = Date.now()) {
  const note = resultFrom(hash)
  if (note) arrived = { at: now, note }
  return note ?? (arrived && now - arrived.at < 20_000 ? arrived.note : null)
}
export const forgetArrival = () => { arrived = null }

/** What the address says after coming back from a service. Only known words are accepted. */
export function resultFrom(hash: string): { good: boolean; text: string } | null {
  const [, word = '', id = ''] = /^#connections=([a-z_]+)(?::([a-z-]+))?$/.exec(hash) ?? []
  const name = id === 'notion' ? 'Notion' : id === 'google-calendar' ? 'Google Calendar' : 'The service'
  const text: Record<string, string> = {
    connected: `${name} is connected.`, declined: `${name} was not connected. You chose not to allow it.`, expired: 'That took too long or the link was already used. Nothing was connected.',
    missing_access: `${name} was not connected, because reading was left unticked.`, failed: `${name} did not finish connecting. Nothing was saved.`, unavailable: 'Connections are not set up on Drift yet.',
  }
  return Object.hasOwn(text, word) ? { good: word === 'connected', text: text[word] } : null
}
