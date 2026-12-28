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
function Mark({ id }: { id: ServiceId }) {
  if (id !== 'notion') return <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path fill="#fff" d="M5 5h14v14H5z"/><path fill="#4285f4" d="M4 1.5h13V6H6v12H1.5V4A2.5 2.5 0 0 1 4 1.500z"/><path fill="#1967d2" d="M17 1.500h3A2.500 2.500 0 0 1 22.500 4v3H17z"/><path fill="#fbbc04" d="M17.500 7h5v11h-5z"/><path fill="#34a853" d="M6 17.500h12v5H6z"/><path fill="#188038" d="M1.500 17.500H6v5H4A2.500 2.500 0 0 1 1.500 20z"/><path fill="#ea4335" d="M18 17.500h4.500L18 22.500z"/><text x="12" y="15.400" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1a73e8">31</text></svg>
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
