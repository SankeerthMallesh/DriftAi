import { Brain, CalendarDays, ChartColumn, ChartSpline, Check, ChevronRight, CreditCard, Ellipsis, FilePlus2, Folder, FolderOpen, FolderPlus, HelpCircle, Home, LogIn, LogOut, Moon, Pencil, Plug, Puzzle, Search, Sparkles, SquarePen, Sun, Trash2, Users, WandSparkles, X } from 'lucide-react'
import { Fragment, lazy, Suspense, useState, type ReactNode } from 'react'
import { useAuth, UserAvatar } from './auth.tsx'
import BotAvatar from './BotAvatar.tsx'
import { changeChat, deleteAllChats, deleteChat, deleteProject, keeping, matches, setKeeping, when, type ChatLine, type Project } from './chat/history.ts'
import type { History } from './chat/useHistory.ts'
import { PLANS_ON } from './deskAddress'
import DriftLogo from './DriftLogo.tsx'
import Menu from './Menu.tsx'
import { titleOf, type Note } from './notes.ts'
import type { AppView, Bot } from './types.ts'
import './sidebar.css'

// Loaded when needed, so the chat's styles keep coming after the site's own.
const ProjectDialog = lazy(() => import('./chat/ProjectDialog.tsx'))
const AboutDialog = lazy(() => import('./chat/AboutDialog.tsx'))
const INTELLIGENCE_ENABLED = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true'

/** Everything the side panel needs for AI chats. Missing when the AI chat isn't available. */
export interface ChatPanel {
  scope: string
  history: History
  bots: Bot[]
  /** The chat on screen, if a chat is on screen. */
  now: string | null
  project: string | null
  onOpen: (c: ChatLine) => void
  onNew: (project: string | null) => void
  /** Null means all of them. */
  onDeleted: (id: string | null) => void
  onPlugins: () => void
}
interface Props {
  notes: Note[]
  openId: string | null
  onOpen: (id: string | null) => void
  onNew: () => void
  onNavigate: (view: AppView) => void
  light: boolean
  onTheme: () => void
  shown: boolean
  onHide: () => void
  calendarCount: number
  isDashboard: boolean
  /** Who to talk to in the team chat that answers on this device, while that chat is open. */
  team: ReactNode
  chat: ChatPanel | null
  onChat: () => void
  /** Opens the team chat that answers on this device. */
  onTeam: () => void
}

export default function Sidebar({ notes, openId, onOpen, onNew, onNavigate, light, onTheme, shown, onHide, calendarCount, team, isDashboard, chat, onChat, onTeam }: Props) {
  const { user, signOut } = useAuth()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  const [naming, setNaming] = useState<{ id: string; title: string } | null>(null)
  const [moving, setMoving] = useState(false)
  const [about, setAbout] = useState(false)
  const [, redraw] = useState(0)
  const keep = !chat || keeping(chat.scope)
  const [problem, setProblem] = useState('')
  const q = query.trim()
  const foundNotes = notes.filter(n => !q || `${n.title}\n${n.body}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.created - a.created)
  const chats = chat?.history.chats ?? [], projects = chat?.history.projects ?? []
  const inProject = (id: string) => chats.filter(c => c.project === id)
  const loose = q ? chats.filter(c => matches(c, q)) : chats.filter(c => !projects.some(p => p.id === c.project))
  const notesOpen = expanded.notes ?? (!chat || !!openId)
  const toggle = (id: string, now: boolean) => setExpanded(e => ({ ...e, [id]: !now }))
  const attempt = async (work: Promise<void>, then?: () => void) => { setProblem(''); try { await work; then?.() } catch { setProblem('That didn’t work. Try again.') } }

  const rename = () => {
    if (!naming || !chat) return
    const title = naming.title.trim()
    setNaming(null)
    if (title) void attempt(changeChat(chat.scope, naming.id, { title }))
  }
  const chatRow = (c: ChatLine) => {
    if (!chat) return null
    const bot = chat.bots.find(b => b.bot_id === c.target) ?? chat.bots.find(b => b.bot_id === 'cfo_bot') ?? chat.bots[0]
    if (naming?.id === c.id) return (
      <form key={c.id} className="dside-row" onSubmit={e => { e.preventDefault(); rename() }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }}>
        <input autoFocus aria-label="Chat name" maxLength={80} value={naming.title} onFocus={e => e.target.select()} onChange={e => setNaming({ id: c.id, title: e.target.value })} />
        <button type="submit" className="dside-more" aria-label="Save name"><Check size={17} aria-hidden /></button>
      </form>
    )
    return (
      <div key={c.id} className="dside-row" data-now={chat.now === c.id}>
        <button type="button" className="dside-item" aria-current={chat.now === c.id ? 'page' : undefined} onClick={() => chat.onOpen(c)}><BotAvatar bot={bot} size={22} /><span>{c.title}</span></button>
        <Menu label={`Options for ${c.title}`} className="dside-more" button={<Ellipsis size={17} aria-hidden />}>
          {close => moving ? <>
            {projects.map(p => <button key={p.id} type="button" onClick={() => { void attempt(changeChat(chat.scope, c.id, { project: p.id })); setMoving(false); close() }}><i><Folder size={17} aria-hidden /></i><span>{p.name}</span>{c.project === p.id && <Check size={16} aria-hidden />}</button>)}
            {c.project && <button type="button" onClick={() => { void attempt(changeChat(chat.scope, c.id, { project: undefined })); setMoving(false); close() }}><i><X size={17} aria-hidden /></i><span>Take out of project</span></button>}
            {!projects.length && <button type="button" onClick={() => { setMoving(false); close(); setEditing('new') }}><i><FolderPlus size={17} aria-hidden /></i><span>Make a project first</span></button>}
          </> : <>
            <button type="button" onClick={() => { close(); setNaming({ id: c.id, title: c.title }) }}><i><Pencil size={16} aria-hidden /></i><span>Rename</span></button>
            <button type="button" onClick={() => setMoving(true)}><i><Folder size={17} aria-hidden /></i><span>Move to project</span><ChevronRight size={16} aria-hidden /></button>
            <button type="button" className="dmenu-bad" onClick={() => { close(); if (window.confirm(`Delete “${c.title}”? This can’t be undone.`)) void attempt(deleteChat(chat.scope, c.id), () => chat.onDeleted(c.id)) }}><i><Trash2 size={16} aria-hidden /></i><span>Delete</span></button>
          </>}
        </Menu>
      </div>
    )
  }

  return (
    <>
      {shown && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={onHide} />}
      <aside aria-label="Workspace navigation" className={`dside max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-[min(330px,88vw)] ${shown ? 'dside-in' : 'max-lg:hidden'}`}>
        <div className="dside-head">
          <button type="button" onClick={() => onNavigate('landing')} title="Back to Overview" aria-label="Back to Overview"><DriftLogo size={20} /></button>
          <button type="button" onClick={onHide} aria-label="Close the menu" className="dside-icon lg:hidden"><X size={19} /></button>
        </div>
        <label className="dside-search"><Search size={16} aria-hidden /><span className="sr-only">Search {chat ? 'chats and notes' : 'notes'}</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" autoComplete="off" /></label>

        <div className="dside-scroll" onScroll={() => setMoving(false)}>
          {!q && <div className="dside-links">
            <button type="button" className="dside-item" aria-current={isDashboard && openId === null ? 'page' : undefined} onClick={() => onOpen(null)}><ChartSpline size={18} aria-hidden /><span>Workspace</span></button>
            <button type="button" className="dside-item" onClick={() => onNavigate('calendar')}><CalendarDays size={18} aria-hidden /><span>Calendar</span>{calendarCount > 0 && <small>{calendarCount}</small>}</button>
            <button type="button" className="dside-item" onClick={() => onNavigate('dashboard')}><ChartColumn size={18} aria-hidden /><span>Dashboard</span></button>
            <button type="button" className="dside-item" onClick={() => onNavigate('skills')}><WandSparkles size={18} aria-hidden /><span>Skills</span></button>
            <button type="button" className="dside-item" onClick={() => onNavigate('connections')}><Plug size={18} aria-hidden /><span>Connections</span></button>
            {PLANS_ON && <button type="button" className="dside-item" onClick={() => onNavigate('plans')}><CreditCard size={18} aria-hidden /><span>Pricing</span></button>}
            {INTELLIGENCE_ENABLED && <button type="button" className="dside-item" onClick={() => onNavigate('intelligence')}><Sparkles size={18} aria-hidden /><span>Drift Intelligence</span></button>}
            {chat && <button type="button" className="dside-item" onClick={chat.onPlugins}><Puzzle size={18} aria-hidden /><span>Plugins</span></button>}
            {chat && <button type="button" className="dside-item" aria-current={team ? 'page' : undefined} onClick={onTeam}><Users size={18} aria-hidden /><span>Team chat on this device</span></button>}
          </div>}

          {chat && !q && <section aria-label="Projects">
            <h2>Projects</h2>
            <button type="button" className="dside-item" onClick={() => setEditing('new')}><FolderPlus size={18} aria-hidden /><span>New project</span></button>
            {projects.map(p => {
              const open = expanded[p.id] ?? chat.project === p.id, list = open ? inProject(p.id) : []
              return <Fragment key={p.id}>
                <div className="dside-row">
                  <button type="button" className="dside-item" aria-expanded={open} onClick={() => toggle(p.id, open)}>{open ? <FolderOpen size={18} aria-hidden /> : <Folder size={18} aria-hidden />}<span>{p.name}</span></button>
                  <Menu label={`Options for project ${p.name}`} className="dside-more" button={<Ellipsis size={17} aria-hidden />}>
                    {close => <>
                      <button type="button" onClick={() => { close(); chat.onNew(p.id) }}><i><SquarePen size={16} aria-hidden /></i><span>New chat here</span></button>
                      <button type="button" onClick={() => { close(); setEditing(p) }}><i><Pencil size={16} aria-hidden /></i><span>Edit project and files</span></button>
                      <button type="button" className="dmenu-bad" onClick={() => { close(); if (window.confirm(`Delete the project “${p.name}”? Its chats are kept, outside the project.`)) void attempt(deleteProject(chat.scope, p.id)) }}><i><Trash2 size={16} aria-hidden /></i><span>Delete project</span></button>
                    </>}
                  </Menu>
                </div>
                {open && <div className="dside-in-project">
                  {list.map(chatRow)}
                  <button type="button" className="dside-item dside-quiet" onClick={() => chat.onNew(p.id)}><SquarePen size={16} aria-hidden /><span>New chat in this project</span></button>
                </div>}
              </Fragment>
            })}
          </section>}

          {(!q || foundNotes.length > 0) && <section aria-label="Your notes">
            <div className="dside-title">
              <h2><button type="button" aria-expanded={notesOpen || !!q} onClick={() => toggle('notes', notesOpen)}>Notes{notes.length > 0 && ` (${notes.length})`}<ChevronRight size={14} aria-hidden /></button></h2>
              <button type="button" className="dside-icon" aria-label="New note" title="New note" onClick={onNew}><FilePlus2 size={17} aria-hidden /></button>
            </div>
            {(notesOpen || !!q) && <>
              {foundNotes.map(n => <button key={n.id} type="button" className="dside-item" aria-current={n.id === openId ? 'page' : undefined} onClick={() => onOpen(n.id)}><span>{titleOf(n)}</span></button>)}
              {!notes.length && <p>No notes yet. Jot down a call or idea, and Drift attaches your numbers.</p>}
            </>}
          </section>}

          {team}
          {chat && <section aria-label="Your chats">
            {!loose.length && chat.history.ready && <><h2>Chats</h2><p>{chat.history.blocked ? 'This browser didn’t let Drift open your saved chats. Private windows often block this.' : q ? 'No chats match that.' : keep ? 'Your chats will show up here after Drift answers.' : 'Saving is off, so new chats won’t show up here.'}</p></>}
            {loose.map((c, n) => { const label = q ? 'Chats' : when(c.at); return <Fragment key={c.id}>{(n === 0 || (!q && when(loose[n - 1].at) !== label)) && <h2>{label}</h2>}{chatRow(c)}</Fragment> })}
          </section>}
          {problem && <p role="alert">{problem}</p>}
          {!q && <p className="dside-kept">{user?.provider === 'google' && user.verified ? 'Your plan and calendar save to your account. Notes and chat history are kept in this browser.' : 'Your workspace is stored in this browser.'}</p>}
        </div>

        <div className="dside-foot">
          {user ? <Menu label={`${user.name}: account and settings`} className="dside-me" button={<><UserAvatar user={user} size={38} /><span>{user.name.split(/\s+/)[0]}</span></>}>
            {close => <>
              <p><strong>{user.name}</strong>{user.email || (user.provider === 'guest' ? 'Guest session' : 'Local preview')}</p>
              <button type="button" onClick={() => { onTheme(); close() }}><i>{light ? <Moon size={17} aria-hidden /> : <Sun size={17} aria-hidden />}</i><span>{light ? 'Dark mode' : 'Light mode'}</span></button>
              <button type="button" onClick={() => onNavigate('landing')}><i><Home size={17} aria-hidden /></i><span>Overview</span></button>
              <button type="button" onClick={() => onNavigate('how-it-works')}><i><HelpCircle size={17} aria-hidden /></i><span>How it works</span></button>
              {chat && <>
                <button type="button" onClick={() => { close(); setAbout(true) }}><i><Brain size={17} aria-hidden /></i><span>What Drift remembers</span></button>
                <button type="button" role="switch" aria-checked={keep} onClick={() => { setKeeping(chat.scope, !keep); redraw(n => n + 1) }}><i><Check size={17} aria-hidden style={{ opacity: keep ? 1 : 0 }} /></i><span>Save my chats<small>{keep ? 'Latest 100, in this browser only, even after you sign out' : 'New messages aren’t saved'}</small></span></button>
                {chats.length > 0 && <button type="button" className="dmenu-bad" onClick={() => { close(); if (window.confirm('Delete all your past chats on this device? Projects are kept. This can’t be undone.')) void attempt(deleteAllChats(chat.scope), () => chat.onDeleted(null)) }}><i><Trash2 size={16} aria-hidden /></i><span>Delete all chats</span></button>}
              </>}
              <button type="button" onClick={() => { close(); void signOut() }}><i><LogOut size={16} aria-hidden /></i><span>Sign out</span></button>
            </>}
          </Menu> : <button type="button" className="dside-me" onClick={() => onNavigate('signin')}><LogIn size={18} aria-hidden /><span>Sign in</span></button>}
          {!user && <button type="button" className="dside-icon" onClick={onTheme} aria-label={light ? 'Use dark mode' : 'Use light mode'}>{light ? <Moon size={17} /> : <Sun size={17} />}</button>}
          <button type="button" className="dside-new" onClick={() => chat ? chat.onNew(null) : onChat()}><SquarePen size={17} aria-hidden />New chat</button>
        </div>
      </aside>
      {about && chat && <Suspense fallback={null}><AboutDialog scope={chat.scope} onClose={() => setAbout(false)} /></Suspense>}
      {editing && chat && <Suspense fallback={null}><ProjectDialog scope={chat.scope} project={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={p => { const isNew = editing === 'new'; setEditing(null); setExpanded(e => ({ ...e, [p.id]: true })); if (isNew) chat.onNew(p.id) }} /></Suspense>}
    </>
  )
}
