import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, FileUp } from 'lucide-react'
import { useAuth, UserAvatar } from './auth'
import Connections from './ConnectionsPage'
import Dashboard from './dashboard/Dashboard'
import { PLANS_ON, type DeskPage } from './deskAddress'
import DriftLogo from './DriftLogo'
import SettingsMenu from './SettingsMenu'
import SkillsPage from './skills/SkillsPage'
import type { AppView, CalendarEvent } from './types'
import './desk.css'

const Plans = lazy(() => import('./billing/Plans'))
export type DeskView = DeskPage
export const DESK: DeskView[] = ['dashboard', 'skills', 'connections', ...(PLANS_ON ? ['plans' as const] : [])]
const TAB = { dashboard: 'Dashboard', skills: 'Skills', connections: 'Connections', plans: 'Pricing' }

/** Dashboard, Skills and Connections share one page and one bar at the top. */
export default function Desk({ view, onNavigate, onBack, events, now, light, onToggleTheme }: { view: DeskView; light: boolean; onToggleTheme: () => void; onNavigate: (v: AppView) => void; onBack: () => void; events?: CalendarEvent[]; now?: Date }) {
  const { user } = useAuth(), page = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null), [file, setFile] = useState<File | null>(null)
  const inside = !!events, me = user?.verified ? user : null
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); page.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }) }, [view])
  useEffect(() => { const before = document.title; document.title = `${TAB[view]} | DriftAI`; return () => { document.title = before } }, [view])
  return <div className="desk-page" data-view={view} ref={page}>
    <header>
      <button type="button" className="desk-home" onClick={onBack} aria-label={inside ? 'Back to the workspace' : 'Back to Drift'}><ArrowLeft size={17} aria-hidden/><DriftLogo size={24} showWordmark={false}/><span>Drift</span></button>
      <nav aria-label="Dashboard, skills and connections">{DESK.map(v => <button type="button" key={v} aria-current={v === view ? 'page' : undefined} onClick={() => onNavigate(v)}>{TAB[v]}</button>)}<button type="button" onClick={() => onNavigate('simulator')}>{inside ? 'Workspace' : 'Website'}</button></nav>
      <div className="desk-right">
        {view === 'dashboard' && <button type="button" className="desk-round" aria-label="Read an HTML file" title="Read an HTML file" onClick={() => pick.current?.click()}><FileUp size={18} aria-hidden/></button>}
        <input ref={pick} type="file" accept=".html,.htm,text/html" className="sr-only" tabIndex={-1} aria-label="Read an HTML file" onChange={e => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }}/>
        <SettingsMenu light={light} onToggleTheme={onToggleTheme}/>
        {me ? <button type="button" className="desk-me" onClick={() => onNavigate('simulator')} aria-label={`${me.name}, open your workspace`}><UserAvatar user={me} size={38}/><span><strong>{me.name}</strong><small>{me.email}</small></span></button>
          : <button type="button" className="desk-me" onClick={() => onNavigate('signin')}><i aria-hidden="true">G</i><span><strong>Guest</strong><small>Sign in</small></span></button>}
      </div>
    </header>
    {view === 'dashboard' ? <main id="desk-main"><Dashboard subject={me?.sub ?? null} events={events} now={now} onNavigate={onNavigate} file={file} onFile={setFile}/></main>
      : view === 'skills' ? <SkillsPage onNavigate={onNavigate}/>
      : view === 'plans' ? <main id="desk-main"><Suspense fallback={<p role="status">Loading the prices…</p>}><Plans onNavigate={onNavigate}/></Suspense></main>
      : <main id="desk-main"><div className="desk-title"><h1 tabIndex={-1}>Connections</h1><p>Link a service, and set up your business once.</p></div><Connections onNavigate={onNavigate}/></main>}
  </div>
}
