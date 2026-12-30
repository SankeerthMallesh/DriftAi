/** Stands in for Drift's server in the private demo. See README.md. */
import { ADVISORS, advisorPrompt, profileOf, TEAM_ASSISTANT } from '../server/intelligence/workersAi/advisors.js'
import { classify } from '../server/intelligence/workersAi/models.js'
import { chooseAdvisor } from '../server/intelligence/workersAi/team.js'
import { PLANS } from '../src/billing/plans.ts'
import { TEMPLATES } from '../src/fallbackEngine.ts'
import { checkMic, micProblem } from './recorder.ts'

interface Turn { role: 'user' | 'assistant'; content: string }
type Sample = (input: Turn[], o: { cache: false; signal?: AbortSignal; modelTier: 'default' | 'complex'; effort?: 'low'; images?: Blob[] }) => Promise<{ text: string; truncated: boolean }>
interface Body { advisor: string; model: string; difficulty: string; photo?: string; spoken?: boolean; messages: (Turn & { advisor?: string })[] }
const claude = () => (window as unknown as { claude?: { use(name: 'sample'): Promise<Sample | null> } }).claude

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const no = (error: string, message: string) => json(503, { ok: false, error, message })
const each = { easy: 1, medium: 1, hard: 1 }
const auto = { usual: 1, most: 1 }
const STATUS = {
  ok: true, ready: true, signedIn: true, shortReply: 1, trial: null, credits: null, shared: { state: 'ok', resetsAt: '' }, voice: { maxSeconds: 60, secondsPerCredit: 60, credits: 1 }, photoCredits: each,
  advisors: [['team', TEAM_ASSISTANT] as const, ...Object.entries(ADVISORS)].map(([id, a]) => ({ id, role: a.role, covers: a.covers, avatar: id === 'team' ? TEAM_ASSISTANT.avatar : id })),
  models: [{ id: 'qwen3.8-27b', label: 'Think longer', note: '', available: true, credits: { advisor: each, site: {} } }],
  autoCredits: { advisor: { easy: auto, medium: auto, hard: auto }, site: { easy: null, medium: null, hard: null } },
}

const WHY: Record<string, string> = {
  not_granted: 'The demo needs your OK to use Claude. Refresh the page, send again and choose Allow.',
  sampling_disabled: 'Claude isn’t available for this account, so the demo can’t answer.',
  session_expired: 'Your Claude sign-in ended. Sign in to Claude again, then refresh this page.',
  refused: 'Claude couldn’t answer that one. Try asking it another way.',
  image_rejected: 'That photo couldn’t be used. Try a different one.',
  images_unavailable: 'Photos can’t be sent from here. Your words still work.',
  prompt_too_large: 'That’s too much for one message. Try a shorter one.',
}

async function answer(b: Body, signal?: AbortSignal | null) {
  const wording = b.messages.at(-1)!.content.split('\nQuestion:\n').pop()!
  const previous = b.messages.findLast(m => m.role === 'assistant')?.advisor ?? null
  const chosen = chooseAdvisor(b.advisor, wording, previous)
  const difficulty = b.difficulty === 'auto' ? classify('advisor', wording, { advisor: chosen.advisor }) : b.difficulty
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const rules = advisorPrompt(chosen.advisor, difficulty, { photo: b.photo !== undefined, spoken: b.spoken === true, today })
  const sample = await claude()?.use('sample')
  if (!sample) return no('not_configured', 'The demo can only answer when it’s open inside Claude. Open its link while signed in to Claude.')
  try {
    const images = b.photo ? [new Blob([Uint8Array.from(atob(b.photo.split(',')[1]), c => c.charCodeAt(0))], { type: /^data:([\w/]+)/.exec(b.photo)?.[1] })] : undefined
    const r = await sample([
      { role: 'user', content: `${rules}\n\nThe owner’s chat with you starts below. Reply only to their newest message, as this advisor.` },
      ...b.messages.map(m => ({ role: m.role, content: m.advisor ? `[${profileOf(m.advisor).role}] ${m.content}` : m.content })),
    ], { cache: false, modelTier: b.model === 'auto' ? 'default' : 'complex', ...(b.spoken ? { effort: 'low' as const } : {}), ...(signal ? { signal } : {}), ...(images ? { images } : {}) })
    const role = profileOf(chosen.advisor).role
    return json(200, { ok: true, text: r.text.replace(`[${role}] `, ''), finishReason: r.truncated ? 'length' : 'stop', modelLabel: 'Claude (demo)', switchedFrom: null, advisor: chosen.advisor, advisorRole: role, avatar: chosen.advisor === 'team' ? TEAM_ASSISTANT.avatar : chosen.advisor, chosenBy: chosen.why, credits: {} })
  } catch (e) {
    const { code = '', reason } = e as { code?: string; reason?: string }
    if (code === 'cancelled') throw new DOMException('Stopped', 'AbortError')
    if (code === 'rate_limited') return no('busy', reason === 'usage_limit' ? 'You’ve reached your Claude usage limit. The demo works again when it resets.' : 'That was a lot at once. Wait a minute and try again.')
    return no(code || 'failed', WHY[code] ?? 'Claude didn’t answer. Try again.')
  }
}

// The guest's calendar stays in this browser, so the demo's calendar works like the real one.
const DAYS = 'drift-demo-calendar'
const entries = (): Record<string, unknown>[] => { try { return JSON.parse(localStorage.getItem(DAYS) ?? '[]') } catch { return [] } }
const keep = (list: Record<string, unknown>[]) => { try { localStorage.setItem(DAYS, JSON.stringify(list)) } catch { /* lasts until a refresh */ } }
function calendar(path: string, method: string, body: Record<string, unknown>): Response {
  const list = entries(), id = decodeURIComponent(path.split('/')[3] ?? '')
  if (method === 'GET') return json(200, list)
  if (method === 'DELETE') { keep(list.filter(e => e.id !== id && e.client_id !== id)); return new Response(null, { status: 204 }) }
  const old = list.find(e => method === 'PATCH' ? e.id === id : e.client_id === body.client_id)
  if (method === 'PATCH' && !old) return json(404, { error: 'not_found' })
  const made = method === 'PATCH' ? { ...old, ...body } : old ?? { ...body, id: 'ev-' + crypto.randomUUID().replaceAll('-', '') }
  keep([...list.filter(e => e !== old), made])
  return json(method === 'PATCH' ? 200 : 201, made)
}

const real = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (!path.startsWith('/api/')) return real(input, init)
  const method = init?.method ?? 'GET'
  if (path === '/api/auth-session') {
    // There is nothing to sign out of here, so it starts again.
    if (method === 'DELETE') setTimeout(() => location.reload(), 50)
    return json(200, { verified: true, user: { id: 'demo', name: 'Guest', email: 'Private demo' } })
  }
  // Nothing is kept between visits, so there is never a newer plan and saving one always works.
  if (path === '/api/plan') return json(200, method === 'GET' ? { version: 0, plan: null } : { version: 1 })
  if (path.startsWith('/api/calendar')) return calendar(path, method, init?.body ? JSON.parse(String(init.body)) : {})
  if (path === '/api/intelligence/ai') return method === 'GET' ? json(200, STATUS) : answer(JSON.parse(String(init?.body)) as Body, init?.signal)
  // Plans can be looked at here. Paying needs the real site.
  if (path === '/api/billing') return json(200, { mode: 'test', plans: PLANS.map(p => p.id), mine: null })
  if (path === '/api/billing/checkout') return say('On the real site, Stripe’s payment page opens now. This demo can’t take payments.'), json(503, { ok: false, error: 'payments_off' })
  // The demo's recorder already has the words. See recorder.ts.
  if (path === '/api/intelligence/dictate') return json(200, JSON.parse(await (init!.body as Blob).text()))
  return json(503, { ok: false, error: 'not_configured' })
}

function say(text: string) {
  document.getElementById('demo-say')?.remove()
  const el = Object.assign(document.createElement('div'), { id: 'demo-say', textContent: text })
  el.setAttribute('role', 'alert')
  el.setAttribute('popover', 'manual')
  el.onclick = () => el.remove()
  document.body.append(el)
  // Above an open dialog too.
  el.showPopover?.()
  setTimeout(() => el.remove(), 4000 + text.length * 50)
}

// Claude's page frame ignores confirm(), so a second tap confirms instead.
let asked = '', until = 0
window.confirm = message => {
  if (asked === message && Date.now() < until) { asked = ''; return true }
  asked = message ?? ''; until = Date.now() + 8000
  say(`${asked.replace(/ This can’t be undone\.$/, '')} Do it again to confirm.`)
  return false
}

// The first tap on the microphone or on a call asks to use it. Claude may reload the page after "Allow".
const ASKED = 'demo-mic-asked'
let mic: 'new' | 'asking' | 'ready' = 'new'
addEventListener('click', e => {
  const button = (e.target as Element).closest?.<HTMLButtonElement>('button[aria-label="Speak instead of typing"], button[aria-label="Start a voice call"]')
  if (!button || button.disabled || mic === 'ready') return
  e.stopPropagation(); e.preventDefault()
  if (mic === 'asking') return
  mic = 'asking'
  const from = Date.now()
  try { sessionStorage.setItem(ASKED, String(from)); sessionStorage.setItem('drift-demo-in', String(Date.now())) } catch { /* only the hint after a reload is lost */ }
  checkMic().then(() => {
    mic = 'ready'
    // A phone only speaks soon after a tap, so after a long question it needs a new one.
    if (Date.now() - from < 1500 && button.isConnected) button.click()
    else say('The microphone is ready. Tap again to start.')
  }, why => { mic = 'new'; say(micProblem(why)) })
}, true)
try {
  if (Date.now() - Number(sessionStorage.getItem(ASKED)) < 60_000) setTimeout(() => say('If you allowed the microphone, tap it again to start.'), 1200)
  sessionStorage.removeItem(ASKED)
} catch { /* no hint */ }

// Without this the Camera button opens a live preview the frame refuses. The phone's own camera works.
try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }) } catch { /* the app says it can't */ }

// An example plan, so "what if" questions have numbers to work with from the first message.
try {
  if (!localStorage.getItem('drift-plans:google:demo')) {
    const t = TEMPLATES[0].inputs
    localStorage.setItem('drift-plans:google:demo', JSON.stringify({ name: 'Example bakery', type: 'cafe', plans: { A: t, B: t }, comparing: false, active: 'A' }))
  }
} catch { /* starts empty */ }

// The demo opens on the homepage. After a tap on the microphone or a call, a reload goes back to the chat.
if (Date.now() - Number(sessionStorage.getItem('drift-demo-in')) > 60_000) sessionStorage.removeItem('drift-demo-in')
// Privacy and Terms are pages of the real site.
document.addEventListener('click', e => {
  const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="/"]')
  if (link) { e.preventDefault(); say(`${link.textContent} is a page on the real site. It isn’t part of this demo.`) }
})
