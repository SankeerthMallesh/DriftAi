/**
 * Saved chats. They live in this browser's own database and are never sent anywhere by being saved.
 * Each account sees only its own.
 */
import type { Speaker } from '../intelligence/workersAi.ts'
import type { BotId } from '../types.ts'

export interface Item {
  id: string
  from: 'you' | 'drift'
  text: string
  /** What the AI was sent, when that is more than the visible words (a file). */
  sent?: string
  photo?: string
  file?: string
  who?: Speaker
  role?: string
  avatar?: BotId
  model?: string
  cut?: boolean
  /** Project files the answer had parts of. */
  used?: string[]
  /** The answer had the owner's Workspace numbers. */
  numbers?: boolean
  /** Lines this one took the place of, after "Try again" or an edit. */
  replaces?: string[]
}
export interface Chat { id: string; scope: string; target: BotId | 'auto'; title: string; items: Item[]; at: number; project?: string }
/** One line in the list, with the words that search looks through. */
export interface ChatLine { id: string; target: BotId | 'auto'; title: string; at: number; words: string; project?: string }
/** A folder for chats, with background the advisors get in every chat inside it. */
export interface Project { id: string; scope: string; name: string; about: string; at: number; files?: ProjectFile[] }
export interface ProjectFile { id: string; name: string; about: string; cut: boolean }
/** A file's words. The file itself isn't kept. */
export interface FileWords { id: string; text: string }
export const MAX_FILES = 20
export const MAX_ABOUT = 1500

export const MAX_CHATS = 100
const MAX_ITEMS = 400
const offKey = (scope: string) => `drift-chat-keep:v1:${scope}`

export const titleOf = (items: Item[]) => {
  const first = items.find(i => i.from === 'you')
  const t = (first?.text ?? '').replace(/\s+/g, ' ').trim() || first?.file || 'Chat'
  return t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t
}

/** Adds what is new. Two tabs can hold the same chat, so nothing already saved is dropped. */
export function merge(old: Chat | undefined, next: Omit<Chat, 'title'>): Chat {
  if (!old || old.scope !== next.scope) return { ...next, title: titleOf(next.items) }
  const have = new Set(old.items.map(i => i.id))
  const all = [...old.items, ...next.items.filter(i => !have.has(i.id))]
  const gone = new Set(all.flatMap(i => i.replaces ?? []))
  return { ...old, target: next.target, at: next.at, items: all.filter(i => !gone.has(i.id)).slice(-MAX_ITEMS) }
}

export const matches = (c: ChatLine, search: string) => {
  const all = `${c.title}\n${c.words}`.toLowerCase()
  return search.toLowerCase().split(/\s+/).every(w => all.includes(w))
}

/** "Today", "Yesterday", "This week", then the month. */
export function when(at: number, now = Date.now()): string {
  const day = (n: number) => { const d = new Date(n); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000 }
  const ago = day(now) - day(at)
  if (ago <= 0) return 'Today'
  if (ago === 1) return 'Yesterday'
  if (ago < 7) return 'Last 7 days'
  const d = new Date(at)
  return d.toLocaleDateString('en-US', { month: 'long', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

export const keeping = (scope: string) => { try { return localStorage.getItem(offKey(scope)) !== 'no' } catch { return true } }
export const setKeeping = (scope: string, on: boolean) => { try { if (on) localStorage.removeItem(offKey(scope)); else localStorage.setItem(offKey(scope), 'no') } catch { /* stays as it was */ } }

let opened: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((yes, no) => {
    const r = indexedDB.open('drift-chats', 3)
    r.onupgradeneeded = () => {
      const has = r.result.objectStoreNames
      if (!has.contains('chats')) r.result.createObjectStore('chats', { keyPath: 'id' }).createIndex('scope', ['scope', 'at'])
      if (!has.contains('files')) r.result.createObjectStore('files', { keyPath: 'id' })
      if (!has.contains('projects')) r.result.createObjectStore('projects', { keyPath: 'id' }).createIndex('scope', ['scope', 'at'])
    }
    r.onsuccess = () => {
      // Browsers can close it by themselves. The next use opens it again.
      r.result.onclose = () => { opened = null }
      r.result.onversionchange = () => { r.result.close(); opened = null }
      yes(r.result)
    }
    r.onerror = () => no(r.error)
  }).catch(e => { opened = null; throw e })
  return opened
}
const listeners = new Set<() => void>()
/** Other tabs hear about changes too, so their lists stay right. */
const tabs = (() => {
  // Some browsers refuse this when site data is blocked. The page must still open.
  try { return typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('drift-chats') : null } catch { return null }
})()
const tell = () => { for (const f of listeners) f() }
if (tabs) tabs.onmessage = tell
const changed = () => { tell(); tabs?.postMessage(1) }
export const watchChats = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

/** Runs one transaction. It is done only when the browser says everything is written. */
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, done: (v: T) => void, projects: IDBObjectStore, files: IDBObjectStore) => void): Promise<T> {
  const tx = (await db()).transaction(['chats', 'projects', 'files'], mode)
  return new Promise<T>((yes, no) => {
    let out: T
    tx.oncomplete = () => { if (mode === 'readwrite') changed(); yes(out) }
    tx.onabort = tx.onerror = () => no(tx.error ?? new Error('Not saved'))
    work(tx.objectStore('chats'), v => { out = v }, tx.objectStore('projects'), tx.objectStore('files'))
  })
}
const mine = (scope: string) => IDBKeyRange.bound([scope, 0], [scope, Infinity])

export const saveChat = (next: Omit<Chat, 'title'>) => run<void>('readwrite', s => {
  const r = s.get(next.id)
  r.onsuccess = () => {
    s.put(merge(r.result as Chat | undefined, next))
    let n = 0
    const old = s.index('scope').openKeyCursor(mine(next.scope), 'prev')
    old.onsuccess = () => { const c = old.result; if (!c) return; if (++n > MAX_CHATS) s.delete(c.primaryKey); c.continue() }
  }
})
export const readChat = (scope: string, id: string) => run<Chat | null>('readonly', (s, done) => {
  const r = s.get(id)
  r.onsuccess = () => done(r.result && (r.result as Chat).scope === scope ? r.result as Chat : null)
})
export const listChats = (scope: string) => run<{ chats: ChatLine[]; projects: Project[] }>('readonly', (s, done, p) => {
  const out: ChatLine[] = [], projects: Project[] = []
  done({ chats: out, projects })
  const q = p.index('scope').getAll(mine(scope))
  q.onsuccess = () => { projects.push(...(q.result as Project[]).reverse()) }
  const r = s.index('scope').openCursor(mine(scope), 'prev')
  r.onsuccess = () => {
    if (!r.result) return
    const c = r.result.value as Chat
    out.push({ id: c.id, target: c.target, title: c.title, at: c.at, project: c.project, words: c.items.map(i => `${i.file ?? ''} ${i.text}`).join('\n') })
    r.result.continue()
  }
})
/** Renames a chat, or moves it in or out of a project. */
export const changeChat = (scope: string, id: string, change: { title?: string; project?: string }) => run<void>('readwrite', s => {
  const r = s.get(id)
  r.onsuccess = () => { const c = r.result as Chat | undefined; if (c?.scope === scope) s.put({ ...c, ...change }) }
})
export const deleteChat = (scope: string, id: string) => run<void>('readwrite', s => {
  const r = s.get(id)
  r.onsuccess = () => { if ((r.result as Chat | undefined)?.scope === scope) s.delete(id) }
})
export const deleteAllChats = (scope: string) => run<void>('readwrite', s => {
  const r = s.index('scope').openKeyCursor(mine(scope))
  r.onsuccess = () => { if (r.result) { s.delete(r.result.primaryKey); r.result.continue() } }
})
/** Saves a project with the words of its new files, and drops files that were taken out. All or nothing. */
export const saveProject = (p: Project, added: FileWords[] = []) => run<void>('readwrite', (_s, _d, projects, files) => {
  const r = projects.get(p.id)
  r.onsuccess = () => {
    const keep = new Set(p.files?.map(f => f.id))
    for (const f of (r.result as Project | undefined)?.files ?? []) if (!keep.has(f.id)) files.delete(f.id)
    for (const f of added) if (keep.has(f.id)) files.put(f)
    projects.put(p)
  }
})
/** The words of a project's files, as they are now. */
export const readFiles = (id: string) => run<{ name: string; text: string; cut: boolean }[]>('readonly', (_s, done, projects, files) => {
  const out: { name: string; text: string; cut: boolean }[] = []
  done(out)
  const r = projects.get(id)
  r.onsuccess = () => {
    for (const f of (r.result as Project | undefined)?.files ?? []) {
      const w = files.get(f.id)
      w.onsuccess = () => { if (w.result) out.push({ name: f.name, text: (w.result as FileWords).text, cut: f.cut }) }
    }
  }
})
/** The chats inside stay, outside any project. Its files go. */
export const deleteProject = (scope: string, id: string) => run<void>('readwrite', (s, _d, projects, files) => {
  const p = projects.get(id)
  p.onsuccess = () => { for (const f of (p.result as Project | undefined)?.files ?? []) files.delete(f.id); projects.delete(id) }
  const r = s.index('scope').openCursor(mine(scope))
  r.onsuccess = () => {
    if (!r.result) return
    const c = r.result.value as Chat
    if (c.project === id) r.result.update({ ...c, project: undefined })
    r.result.continue()
  }
})
