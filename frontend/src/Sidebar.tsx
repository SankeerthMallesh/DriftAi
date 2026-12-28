import { CalendarDays, ChartColumn, ChartSpline, HelpCircle, Home, LogIn, LogOut, Moon, Plug, Search, Sparkles, SquarePen, Sun, WandSparkles, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useAuth, UserAvatar } from './auth.tsx'
import DriftLogo from './DriftLogo.tsx'
import { titleOf, type Note } from './notes.ts'
import type { AppView } from './types.ts'

const INTELLIGENCE_ENABLED = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true'

const day = (t: number) => new Date(t).toDateString()
function groupOf(t: number) {
  const now = new Date(), before = new Date(now)
  before.setDate(now.getDate() - 1)
  if (day(t) === now.toDateString()) return 'Today'
  if (day(t) === before.toDateString()) return 'Yesterday'
  return new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(new Date(t).getFullYear() !== now.getFullYear() && { year: 'numeric' }) })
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
  team: ReactNode
}

export default function Sidebar({ notes, openId, onOpen, onNew, onNavigate, light, onTheme, shown, onHide, calendarCount, team, isDashboard }: Props) {
  const { user, signOut } = useAuth()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const found = notes.filter(n => !q || `${n.title}\n${n.body}`.toLowerCase().includes(q)).sort((a, b) => b.created - a.created)
  const groups = new Map<string, Note[]>()
  for (const n of found) groups.set(groupOf(n.created), [...(groups.get(groupOf(n.created)) ?? []), n])
  const row = (on: boolean) => `flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors pointer-coarse:min-h-11 ${on ? 'bg-surface-2 text-ink border border-line' : 'border border-transparent text-soft hover:bg-surface-2 hover:text-ink'}`
  return (
    <>
      {shown && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={onHide} />}
      <aside aria-label="Workspace navigation" className={`scroll-thin flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-line bg-bg p-3 max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-[min(340px,100vw)] ${shown ? 'pop' : 'max-lg:hidden'}`}>
        <div className="flex h-11 shrink-0 items-center justify-between pl-1.5">
          <button type="button" onClick={() => onNavigate('landing')} title="Back to Overview" className="focus-visible:outline-none">
            <DriftLogo size={20} />
          </button>
          <div className="flex">
            <button type="button" onClick={onTheme} aria-label={light ? 'Use dark mode' : 'Use light mode'} className="grid size-9 place-items-center rounded-lg text-soft hover:bg-surface-2 hover:text-ink">{light ? <Moon size={16} /> : <Sun size={16} />}</button>
            <button type="button" onClick={onHide} aria-label="Close the menu" className="grid size-9 place-items-center rounded-lg text-soft hover:bg-surface-2 hover:text-ink lg:hidden"><X size={17} /></button>
          </div>
        </div>

        <div className="side-links mt-1 grid shrink-0 grid-cols-2 gap-0.5">
          <button type="button" onClick={() => onNavigate('landing')} className={row(false)}><Home size={15} aria-hidden /> Overview</button>
          <button type="button" aria-current={isDashboard && openId === null ? 'page' : undefined} onClick={() => onOpen(null)} className={row(isDashboard && openId === null)}><ChartSpline size={15} aria-hidden /> Workspace</button>
          <button type="button" onClick={() => onNavigate('calendar')} className={row(false)}>
            <CalendarDays size={15} aria-hidden />
            <span className="flex-1">Calendar</span>
            {calendarCount > 0 && <span className="num border border-line bg-surface-1 px-1.5 py-0.5 text-[12px] text-faint">{calendarCount}</span>}
          </button>
          <button type="button" onClick={() => onNavigate('dashboard')} className={row(false)}><ChartColumn size={15} aria-hidden /> Dashboard</button>
          <button type="button" onClick={() => onNavigate('skills')} className={row(false)}><WandSparkles size={15} aria-hidden /> Skills</button>
          <button type="button" onClick={() => onNavigate('connections')} className={row(false)}><Plug size={15} aria-hidden /> Connections</button>
          {INTELLIGENCE_ENABLED && <button type="button" onClick={() => onNavigate('intelligence')} className={row(false)}><Sparkles size={15} aria-hidden /> Drift Intelligence</button>}
          <button type="button" onClick={() => onNavigate('how-it-works')} className={row(false)}><HelpCircle size={15} aria-hidden /> How it works</button>
        </div>

        <div className="shrink-0 bg-bg ">{team}</div>
        <div className="my-2 border-t border-line" />
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="font-mono text-[12px] uppercase tracking-[0.09em] text-faint">Notes</span>
          <button type="button" onClick={onNew} className="inline-flex items-center gap-1 text-[12px] text-soft hover:text-ink"><SquarePen size={13} aria-hidden /> New</button>
        </div>
        <label className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface-1 px-2.5 text-faint focus-within:border-rail pointer-coarse:h-11">
          <Search size={14} aria-hidden /><span className="sr-only">Search notes</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search notes" className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint" />
        </label>
        <nav aria-label="Your notes" className="scroll-thin mt-2 min-h-[100px] flex-1 overflow-y-auto">
          {found.length === 0 && <p className="px-2 py-2 text-[12px] leading-relaxed text-faint">{q ? 'No notes match that.' : 'No notes yet. Jot down a call or idea, and Drift attaches your numbers.'}</p>}
          {[...groups].map(([name, list]) => (
            <div key={name} className="mb-3">
              <h2 className="px-2 pb-1 pt-1.5 font-mono text-[12px] uppercase tracking-[0.07em] text-faint">{name}</h2>
              {list.map(n => <button key={n.id} type="button" aria-current={n.id === openId ? 'page' : undefined} onClick={() => onOpen(n.id)} className={row(n.id === openId)}><span className="truncate">{titleOf(n)}</span></button>)}
            </div>
          ))}
        </nav>
        <div className="mt-1 shrink-0 border-t border-line pt-2.5">
          {user ? (
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
              <div className="flex min-w-0 items-center gap-2">
                <UserAvatar user={user} size={26} />
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium text-ink">{user.name}</p>
                  <p className="truncate text-[11.5px] text-faint">
                    {user.email || (user.provider === 'guest' ? 'Guest session' : 'Local preview')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={signOut}
                title="Sign out"
                aria-label="Sign out"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-soft transition-colors hover:bg-bad-bg hover:text-bad"
              >
                <LogOut size={14} aria-hidden />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('signin')}
              className={row(false)}
            >
              <LogIn size={15} aria-hidden /> Sign in
            </button>
          )}
          <p className="mt-1.5 px-2 text-[11.5px] leading-relaxed text-faint">{user?.provider === 'google' && user.verified ? 'Your plan and calendar save to your account. Notes and chat history are kept in this browser.' : 'Your workspace is stored in this browser.'}</p>
        </div>
      </aside>
    </>
  )
}
