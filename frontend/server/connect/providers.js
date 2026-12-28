/**
 * The outside services Drift can connect to, each through its own sign-in page.
 *
 * Addresses, fields and rules come from the providers' own pages, read 2026-12-26:
 *   Notion           developers.notion.com/docs/authorization, /reference/create-a-token,
 *                    /reference/refresh-a-token, /reference/revoke-token, /reference/post-search
 *   Google Calendar  developers.google.com/identity/protocols/oauth2/web-server,
 *                    developers.google.com/workspace/calendar/api/auth and .../v3/reference/events/list
 *
 * Each needs an app the site's owner registers with that provider. Until its two settings exist the
 * provider reports "not set up" and nothing here can run. Reading only: no request below creates,
 * changes, sends or deletes anything at the provider except the disconnect itself.
 */
const NOTION_VERSION = '2026-12-01'
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '')
const basic = (id, secret) => 'Basic ' + btoa(`${id}:${secret}`)
const form = fields => ({ headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(fields).toString() })
const notionJson = (app, body) => ({
  headers: { 'content-type': 'application/json', accept: 'application/json', 'notion-version': NOTION_VERSION, authorization: basic(app.id, app.secret) },
  body: JSON.stringify(body),
})
/** Only links to the provider's own pages are ever passed to the browser. */
function link(value, hosts) {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && !u.username && hosts.some(h => u.hostname === h || u.hostname.endsWith('.' + h)) ? u.href.slice(0, 600) : ''
  } catch { return '' }
}

export const PROVIDERS = {
  notion: {
    name: 'Notion',
    settings: ['DRIFT_NOTION_CLIENT_ID', 'DRIFT_NOTION_CLIENT_SECRET'],
    scope: '',
    authorize: 'https://api.notion.com/v1/oauth/authorize',
    params: { owner: 'user' },
    token: { url: 'https://api.notion.com/v1/oauth/token', body: (app, fields) => notionJson(app, fields) },
    revoke: { url: 'https://api.notion.com/v1/oauth/revoke', body: (app, tokens) => notionJson(app, { token: tokens.access }) },
    label: grant => text(grant.workspace_name, 80) || 'Notion workspace',
    read: {
      request: tokens => ['https://api.notion.com/v1/search', {
        method: 'POST',
        headers: { authorization: `Bearer ${tokens.access}`, 'notion-version': NOTION_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify({ filter: { property: 'object', value: 'page' }, sort: { timestamp: 'last_edited_time', direction: 'descending' }, page_size: 10 }),
      }],
      items: data => (Array.isArray(data?.results) ? data.results : []).slice(0, 10).map(page => {
        const title = Object.values(page?.properties ?? {}).find(p => p?.type === 'title')?.title
        return { title: text(Array.isArray(title) ? title.map(t => t?.plain_text ?? '').join('') : '', 120) || 'Untitled page', when: text(page?.last_edited_time, 40), url: link(page?.url, ['notion.so', 'notion.com', 'notion.site']) }
      }),
    },
  },
  'google-calendar': {
    name: 'Google Calendar',
    settings: ['DRIFT_GOOGLE_CALENDAR_CLIENT_ID', 'DRIFT_GOOGLE_CALENDAR_CLIENT_SECRET'],
    // The narrowest listed scope that still reads the person's own events.
    scope: 'https://www.googleapis.com/auth/calendar.events.owned.readonly',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    params: { access_type: 'offline', prompt: 'consent' },
    token: { url: 'https://oauth2.googleapis.com/token', body: (app, fields) => form({ ...fields, client_id: app.id, client_secret: app.secret }) },
    revoke: { url: 'https://oauth2.googleapis.com/revoke', body: (_app, tokens) => form({ token: tokens.refresh || tokens.access }) },
    label: () => 'Your primary calendar',
    read: {
      request: (tokens, now) => {
        const q = new URLSearchParams({ timeMin: new Date(now).toISOString(), timeMax: new Date(now + 30 * 86_400_000).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '10' })
        return [`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { method: 'GET', headers: { authorization: `Bearer ${tokens.access}`, accept: 'application/json' } }]
      },
      items: data => (Array.isArray(data?.items) ? data.items : []).slice(0, 10).map(e => ({
        title: text(e?.summary, 120) || 'Busy', when: text(e?.start?.dateTime ?? e?.start?.date, 40), url: link(e?.htmlLink, ['google.com']),
      })),
    },
  },
}

/** The registered app for a provider, or null while either setting is missing or malformed. */
export function appOf(id, env) {
  const p = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null
  if (!p) return null
  const [appId, secret] = p.settings.map(k => (typeof env?.[k] === 'string' ? env[k].trim() : ''))
  return /^[\w.-]{8,200}$/.test(appId) && /^[\x21-\x7e]{8,400}$/.test(secret) ? { id: appId, secret } : null
}
