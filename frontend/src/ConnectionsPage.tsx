import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Plus } from 'lucide-react'
import { useAuth } from './auth'
import { BRAND_MARKS } from './brandMarks'
import { connect, disconnect, loadStatus, readItems, arrival, forgetArrival, type Item, type Service, type ServiceId, type Status } from './connections'
import { ACCOUNTS, PROFILE_FIELDS, readProfile, saveProfile, type Profile } from './profile'
import type { AppView } from './types'

const ABOUT: Record<ServiceId, { reads: string; never: string; show: string; empty: string }> = {
  notion: { reads: 'You pick the pages on Notion’s own screen. Drift lists their titles and links.', never: 'Drift has no feature that edits or deletes in Notion.', show: 'Show recent pages', empty: 'No pages were shared with Drift.' },
  'google-calendar': { reads: 'Drift reads events on calendars you own, only when you ask.', never: 'This access can’t add, change or delete events.', show: 'Show the next 30 days', empty: 'Nothing in the next 30 days.' },
}
const FALLBACK: Service[] = [{ id: 'notion', name: 'Notion', available: false, connected: null }, { id: 'google-calendar', name: 'Google Calendar', available: false, connected: null }]
/** Google Calendar's 2026 icon. Its gradient names start with gcal- so they can't clash with another drawing on the page. */
const GOOGLE_CALENDAR = '<g fill="none"><path fill="#bbe2ff" d="M32 36.8C32 20.894 44.894 8 60.8 8h70.4C147.106 8 160 20.894 160 36.8v30.4c0 15.906-12.894 28.8-28.8 28.8H60.8C44.894 96 32 83.106 32 67.2z"/><path fill="#3c90ff" d="M19.867 49.392C17.818 33.82 29.94 20 45.645 20h100.71c15.706 0 27.827 13.82 25.778 29.392L166 96l6.133 46.608C174.182 158.18 162.061 172 146.355 172H45.645c-15.706 0-27.827-13.82-25.778-29.392L26 96z"/><mask id="gcal-a" width="154" height="152" x="19" y="20" maskUnits="userSpaceOnUse" style="mask-type:alpha"><path fill="#3c90ff" d="M19.867 49.392C17.818 33.82 29.94 20 45.645 20h100.71c15.706 0 27.827 13.82 25.778 29.392L166 96l6.133 46.608C174.182 158.18 162.061 172 146.355 172H45.645c-15.706 0-27.827-13.82-25.778-29.392L26 96z"/></mask><g mask="url(#gcal-a)"><path fill="url(#gcal-b)" d="M0 0h166v76H0z" transform="matrix(1 0 0 -1 13 172)"/></g><mask id="gcal-c" width="154" height="152" x="19" y="20" maskUnits="userSpaceOnUse" style="mask-type:alpha"><path fill="#3186ff" d="M19.867 49.392C17.818 33.82 29.94 20 45.645 20h100.71c15.706 0 27.827 13.82 25.778 29.392L166 96l6.133 46.608C174.182 158.18 162.061 172 146.355 172H45.645c-15.706 0-27.827-13.82-25.778-29.392L26 96z"/></mask><g mask="url(#gcal-c)"><path fill="url(#gcal-d)" d="M32 27.2C32 16.596 40.596 8 51.2 8h89.6c10.604 0 19.2 8.596 19.2 19.2V96H32z" filter="url(#gcal-e)"/></g><path fill="#fff" d="M75.353 133.336q-6.282 0-10.777-2.043t-7.61-5.465q-3.065-3.474-4.342-6.793T51.603 115a2.07 2.07 0 0 1 1.021-1.124l5.67-2.247q.714-.357 1.43-.102.714.204 1.685 2.349 1.022 2.145 2.86 4.546a14.3 14.3 0 0 0 4.495 3.728q2.606 1.328 6.435 1.328 6.18 0 9.807-3.575 3.677-3.575 3.677-9.091 0-5.976-3.882-9.194-3.881-3.269-10.266-3.269h-5.362a1.9 1.9 0 0 1-1.328-.51q-.51-.562-.511-1.277v-5.465q0-.767.51-1.277a1.82 1.82 0 0 1 1.329-.562h4.647q5.721 0 9.194-3.116t3.473-8.07q0-4.902-3.116-7.916t-8.58-3.014q-3.065 0-5.312 1.022a11.5 11.5 0 0 0-3.882 2.86 22.7 22.7 0 0 0-2.809 3.78q-1.174 1.941-1.89 2.145-.714.153-1.379-.255l-5.363-2.605q-.664-.358-.868-1.124t1.226-3.575q1.481-2.86 4.494-5.823a21 21 0 0 1 7.049-4.597q4.035-1.635 9.398-1.634 9.96 0 15.782 5.26 5.823 5.21 5.823 13.791 0 5.925-2.86 10.266-2.81 4.34-7.968 6.13v.204q6.231 1.838 9.806 6.741 3.627 4.853 3.626 11.594 0 9.654-6.742 15.834-6.74 6.18-17.57 6.18zm51.25-1.175q-.868 0-1.533-.664a2.25 2.25 0 0 1-.612-1.583V73.118l-11.492 8.274q-.614.46-1.431.307a1.96 1.96 0 0 1-1.225-.766l-3.32-4.7a1.98 1.98 0 0 1-.358-1.43q.153-.816.817-1.276l20.379-14.557q.256-.204.562-.306.307-.153.715-.153h4.291q.868 0 1.379.613.562.56.562 1.43v69.36q0 .92-.664 1.583a2 2 0 0 1-1.533.664z"/><defs><linearGradient id="gcal-b" x1="83" x2="83" y1="76" gradientUnits="userSpaceOnUse"><stop stop-color="#4fa0ff"/><stop offset="1" stop-color="#3186ff"/></linearGradient><linearGradient id="gcal-d" x1="89.06" x2="89.06" y1="21.75" y2="96.39" gradientUnits="userSpaceOnUse"><stop stop-color="#a9a8ff"/><stop offset=".8" stop-color="#3c90ff"/></linearGradient><filter id="gcal-e" width="152" height="112" x="20" y="-4" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse"><feFlood flood-opacity="0" result="BackgroundImageFix"/><feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape"/><feGaussianBlur result="effect1_foregroundBlur_37330_7673" stdDeviation="6"/></filter></defs></g>'
function Mark({ id }: { id: ServiceId }) {
  if (id !== 'notion') return <svg viewBox="0 0 192 192" width="28" height="28" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GOOGLE_CALENDAR }}/>
  const [, box, shape] = BRAND_MARKS.find(b => b[0] === 'Notion')!
  return <svg className="conn-ink" viewBox={box} width="28" height="28" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shape.replaceAll('INK', 'currentColor') }}/>
}
const when = (s: string) => { const d = new Date(s.length === 10 ? s + 'T12:00' : s); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }

function Row({ s, status, refresh, say, onSignIn }: { s: Service; status: Status; refresh: () => Promise<void>; say: (t: string, good?: boolean) => void; onSignIn: () => void }) {
  const [busy, setBusy] = useState(''), [items, setItems] = useState<Item[] | null>(null), about = ABOUT[s.id], signedIn = status.state === 'ready' && status.signedIn
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); try { await f() } finally { setBusy('') } }
  return <li className="conn-row"><Mark id={s.id}/><div><h3>{s.name}</h3>
    {s.connected ? <p><Check size={15} aria-hidden/> Connected: {s.connected.label}</p> : <p>{about.reads} {about.never}</p>}
    {items && (items.length ? <ul className="conn-items">{items.map((x, n) => <li key={n}>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}{when(x.when) && <small>{when(x.when)}</small>}</li>)}</ul> : <p>{about.empty}</p>)}</div>
    <div className="conn-act">
      {status.state === 'loading' ? <span>Checking…</span> : s.connected ? <>
        <button type="button" className="desk-main" disabled={!!busy} onClick={() => void run('read', async () => { const r = await readItems(s.id); if (r.items) setItems(r.items); else say(r.error) })}>{busy === 'read' ? 'Loading…' : about.show}</button>
        <button type="button" disabled={!!busy} onClick={() => void run('off', async () => { const r = await disconnect(s.id); say(r.text, r.ok); setItems(null); await refresh() })}>{busy === 'off' ? 'Disconnecting…' : 'Disconnect'}</button></>
        : status.state === 'offline' ? <span className="conn-wait">Can’t connect now</span> : !s.available ? <span className="conn-wait">Not set up yet</span>
        : signedIn ? <button type="button" className="desk-main" disabled={!!busy} onClick={() => void run('on', async () => { const p = await connect(s.id); if (p) say(p) })}><Plus size={17} aria-hidden/>{busy === 'on' ? 'Opening…' : 'Connect'}</button>
        : <button type="button" className="desk-main" onClick={onSignIn}>Sign in to connect</button>}
    </div></li>
}

export default function Connections({ onNavigate }: { onNavigate: (v: AppView) => void }) {
  const { user } = useAuth(), scope = user?.verified ? user.sub : 'guest'
  const [status, setStatus] = useState<Status>({ state: 'loading' }), [note, setNote] = useState<{ good: boolean; text: string } | null>(() => arrival(location.hash))
  const [profile, setProfile] = useState<Profile>(() => readProfile(scope)), [saved, setSaved] = useState(true), [copied, setCopied] = useState('')
  const [tries, setTries] = useState(0), [checking, setChecking] = useState(false)
  const refresh = useCallback(async () => setStatus(await loadStatus()), [])
  const again = async () => { setChecking(true); await refresh(); setTries(n => n + 1); setChecking(false) }
  useEffect(() => { void refresh(); if (/^#connections=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#connections') }, [refresh, scope])
  useEffect(() => setProfile(readProfile(scope)), [scope])
  const edit = (next: Profile) => { setProfile(next); setSaved(saveProfile(scope, next)) }
  const services = status.state === 'ready' && status.services.length ? status.services : FALLBACK, waiting = services.some(s => !s.available)
  const copy = (id: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(id), () => setCopied('x' + id))
  return <div className="conn">
    {note && <p className="conn-note" data-good={note.good} role="status">{note.text}</p>}
    <section className="dash-card" aria-labelledby="conn-services"><h2 id="conn-services">Connect a service</h2>
      <p>You sign in on the service’s own page. Drift never sees that password, and you never paste a key.</p>
      <ul className="conn-list">{services.map(s => <Row key={s.id} s={s} status={status} refresh={refresh} say={(text, good = false) => { forgetArrival(); setNote({ good, text }) }} onSignIn={() => onNavigate('signin')}/>)}</ul>
      {status.state === 'offline' && <p role="status">{checking ? 'Checking again…' : `${tries ? `Checked ${tries === 1 ? 'again' : `${tries} more times`}. ` : ''}${status.why === 'missing' ? 'The part of Drift that handles connections isn’t running here, so nothing can be connected. The profile below still works.' : 'Drift can’t reach its server. Check your internet connection.'}`} <button type="button" className="desk-link" disabled={checking} onClick={() => void again()}>Try again</button></p>}
      {status.state === 'ready' && waiting && <p>“Not set up yet” means Drift’s owner still has to register Drift with that service. Nothing is connected until then.</p>}
      <p>Instagram, Facebook, TikTok, YouTube, email, banks and payments can’t be connected. They will appear here only when they really work.</p>
    </section>

    <section className="dash-card" aria-labelledby="conn-profile"><h2 id="conn-profile">Your business profile</h2>
      <p>Fill this in once and reuse it below. It stays in this browser and is not sent to Drift, Google or anyone else.</p>
      {user?.verified && (!profile.email && user.email) && <p className="conn-fill">Google already shared <strong>{user.email}</strong> with Drift when you signed in. <button type="button" className="desk-link" onClick={() => edit({ ...profile, email: user.email })}>Use it as the business email</button></p>}
      <div className="conn-form">{PROFILE_FIELDS.map(f => <div className="desk-field" key={f.key} data-wide={f.key === 'about' || undefined}><label htmlFor={'p-' + f.key}>{f.label}</label>{f.key === 'about' ? <textarea id="p-about" rows={2} maxLength={f.max} placeholder={f.hint} value={profile.about} onChange={e => edit({ ...profile, about: e.target.value })}/> : <input id={'p-' + f.key} type={f.type ?? 'text'} autoComplete={f.auto} maxLength={f.max} placeholder={f.hint} value={profile[f.key]} onChange={e => edit({ ...profile, [f.key]: e.target.value })}/>}</div>)}</div>
      {!saved && <p role="alert">This browser won’t save it. Keep a copy before you leave.</p>}
      {Object.values(profile).some(Boolean) && <button type="button" className="desk-link" onClick={() => edit(Object.fromEntries(PROFILE_FIELDS.map(f => [f.key, ''])) as unknown as Profile)}>Clear the profile</button>}
    </section>

    <section className="dash-card" aria-labelledby="conn-accounts"><h2 id="conn-accounts">Get your other accounts ready</h2>
      <p>Drift writes the text to fit each one. You open the account yourself on their site, and choose your own password and terms there.</p>
      {!profile.business.trim() ? <p className="desk-sample">Add your business name above to see the text.</p> : <ul className="conn-accounts">{ACCOUNTS.map(a => { const rows = a.make(profile).filter(([, v]) => v); return <li key={a.id}><h3>{a.name}</h3><p>{a.does}</p>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd><button type="button" aria-label={`Copy ${k} for ${a.name}`} onClick={() => void copy(a.id + k, v)}>{copied === a.id + k ? <Check size={15} aria-hidden/> : <Copy size={15} aria-hidden/>}</button></div>)}</dl>
        <a href={a.url} target="_blank" rel="noopener noreferrer">Open {a.name}<span className="sr-only">, opens in a new tab</span> <ExternalLink size={14} aria-hidden/></a></li> })}</ul>}
      <p className="sr-only" role="status">{copied.startsWith('x') ? 'Copying is blocked in this browser.' : copied ? 'Copied' : ''}</p>
    </section>
  </div>
}
