import { isObj, onlyKeys, safeParseJson } from '../json.ts'
import { LIMITS } from '../contracts.ts'
import { randomId, scopeForUser } from '../storage.ts'
import { parseDocument, type SiteDocument } from './document.ts'
import { renderChecked } from './blankPage.ts'

// The landing editor is separate from IntelligenceStudio's AI database. One slot per
// browser profile and scope. Never persist the chat, model state, HTML or preview URLs.
export type Page = { id: number; doc: SiteDocument; project?: number; aiDraft: boolean }
export type History = { pages: Page[]; index: number }
type Snapshot = { pages: { id: number; doc: SiteDocument }[]; index: number }
const LIMIT = 512 * 1024
/** A save holds each page three levels down: project, list of versions, version. */
const WRAPPING = 3
const STORE = 'drafts'
const DATABASE = 'drift-manual-site'
export const projectScope = (subject: string | null) => subject ? scopeForUser('google', subject) : Promise.resolve('guest')

class Stale extends Error {}
class Incompatible extends Error {}
export type Slot = { read: () => Promise<string | null>; replace: (expected: string | null, next: string | null) => Promise<void> }

// A transaction owns the compare AND the mutation. A failed put (including a quota
// abort AFTER request success) preserves the previous record. Never delete to retry.
export function browserSlot(scope: string, factory = indexedDB): Slot {
  function transaction(write?: { expected: string | null; next: string | null }) {
    return new Promise<string | null>((resolve, reject) => {
      let blocked = false
      const request = factory.open(DATABASE, 1)
      request.onblocked = () => { blocked = true; reject(new Error('Blocked')) }
      request.onerror = () => reject(request.error)
      request.onupgradeneeded = event => {
        if (blocked || event.oldVersion !== 0) request.transaction?.abort()
        else request.result.createObjectStore(STORE)
      }
      request.onsuccess = () => {
        const db = request.result
        if (blocked) { db.close(); return }
        try {
          const tx = db.transaction(STORE, write ? 'readwrite' : 'readonly')
          const store = tx.objectStore(STORE)
          let raw: string | null = null
          let problem: unknown
          tx.onabort = () => reject(problem ?? tx.error ?? new Error('Aborted'))
          tx.oncomplete = () => resolve(raw)
          const get = store.get(scope)
          get.onsuccess = () => {
            try {
              if (get.result !== undefined && typeof get.result !== 'string') throw new Incompatible()
              raw = get.result ?? null
              if (!write) return
              if (raw !== write.expected) throw new Stale()
              if (write.next === null) store.delete(scope)
              else store.put(write.next, scope)
            } catch (error) { problem = error; tx.abort() }
          }
        } catch (error) { reject(error) }
        finally { db.close() } // Existing transactions finish before the connection closes.
      }
    })
  }
  return { read: () => transaction(), replace: async (expected, next) => { await transaction({ expected, next }) } }
}

function decode(raw: string): Snapshot {
  if (raw.length > LIMIT || !raw.startsWith('{') || !raw.endsWith('}')) throw new Error()
  const parsed = safeParseJson(raw, LIMIT, LIMITS.maxJsonDepth + WRAPPING)
  if (!parsed.ok || !isObj(parsed.value)) throw new Error()
  const data = parsed.value
  if (data.version !== 1) throw new Incompatible()
  const issues: string[] = []
  onlyKeys(data, ['version','stamp','index','pages'], 'project', issues)
  const { pages, index, stamp } = data
  if (issues.length || typeof stamp !== 'string' || !/^r_[a-z0-9]{18}$/.test(stamp)
    || !Array.isArray(pages) || !pages.length || pages.length > 16
    || typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= pages.length) throw new Error()
  let last = 0
  const checked = pages.map(page => {
    if (!isObj(page)) throw new Error()
    onlyKeys(page, ['id','doc'], 'revision', issues)
    const id = page.id
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= last || id > 1_000_000_000) throw new Error()
    last = id
    const doc = parseDocument(page.doc, issues)
    if (!doc || issues.length) throw new Error()
    renderChecked(doc)
    return { id, doc }
  })
  return { pages: checked, index }
}

// Older chats may contain several projects or an AI branch. Keep only the
// contiguous manual history of this page, including redo after an undo.
export function snapshot({ pages, index }: History): Snapshot {
  const project = pages[index]?.project
  const belongs = (page?: Page) => !!project && page?.project === project && !page.aiDraft
  if (!belongs(pages[index])) throw new Error()
  let first = index, end = index + 1
  while (belongs(pages[first - 1])) first--
  while (belongs(pages[end])) end++
  return { index: index - first, pages: pages.slice(first, end).map(({ id, doc }) => ({ id, doc })) }
}

export function rebuild(saved: Snapshot, preview: (html: string) => string | null) {
  const project = saved.pages[0].id
  const pages = saved.pages.map(({ id, doc }) => {
    const html = renderChecked(doc)
    const src = preview(html)
    if (!src) throw new Error()
    return { id, doc, project, html, src, engine: 'Manual edit', aiDraft: false }
  })
  return { pages, index: saved.index }
}

type Phase = 'checking' | 'empty' | 'available' | 'saving' | 'saved' | 'failed' | 'conflict' | 'invalid' | 'unsupported' | 'unavailable' | 'clearing'
export type ProjectState = { phase: Phase; attached?: number; draft?: Snapshot; clearable?: boolean; message?: string }
const initial: ProjectState = { phase: 'checking' }

// One controller per mounted, scoped editor. Retain the exact observed bytes until
// a successful transaction. A stale tab must never silently adopt a new write base.
export class ManualProject {
  private slot?: Slot
  private observed: string | null = null
  private state: ProjectState = initial
  private waiting?: History
  private listeners = new Set<() => void>()
  get = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  private update(state: ProjectState) {
    this.state = state
    for (const fn of this.listeners) fn()
  }
  async load(slot: Slot) {
    if (this.slot) return
    this.slot = slot
    try {
      this.observed = await slot.read()
      if (this.observed === null) return this.update({ phase: 'empty' })
      try { this.update({ phase: 'available', draft: decode(this.observed), clearable: true }) }
      catch (error) { this.update({ phase: error instanceof Incompatible ? 'unsupported' : 'invalid', clearable: true }) }
    } catch { this.unavailable() }
  }
  unavailable() { this.update({ phase: 'unavailable' }) }
  private conflict() { this.update({ phase: 'conflict' }) }
  // Focus checks give early feedback. The transaction is authoritative even if
  // the focus event was missed or another tab wrote between check and put.
  async check() {
    const before = this.state
    if (!this.slot || !['available','saved','empty','invalid','unsupported','failed'].includes(before.phase)) return
    try {
      const raw = await this.slot.read()
      if (before === this.state && raw !== this.observed) this.conflict()
    } catch { if (before === this.state) this.unavailable() }
  }
  attach(project: number) {
    if (this.state.phase === 'available') this.update({ ...this.state, phase: 'saved', attached: project })
  }
  async save(history: History, explicit = false): Promise<void> {
    const project = history.pages[history.index]?.project
    const before = this.state
    if (!this.slot || !project || history.pages[history.index].aiDraft) return
    const attached = before.attached === project
    if (attached && before.phase === 'saving') { this.waiting = history; return }
    if (!(explicit && before.phase === 'empty') && !(attached && (before.phase === 'saved' || (explicit && before.phase === 'failed')))) return
    this.update({ ...before, phase: 'saving', attached: project })
    try {
      const raw = JSON.stringify({ version: 1, stamp: randomId('r_'), ...snapshot(history) })
      const draft = decode(raw)
      await this.slot.replace(this.observed, raw)
      this.observed = raw
      this.update({ phase: 'saved', attached: project, draft, clearable: true })
    } catch (error) {
      this.waiting = undefined
      if (error instanceof Stale) return this.conflict()
      const quota = error instanceof Error && error.name === 'QuotaExceededError'
      return this.update({ ...before, phase: 'failed', attached: project, message: quota ? 'Browser storage is full.' : 'Couldn’t save this edit.' })
    }
    const next = this.waiting
    this.waiting = undefined
    if (next) await this.save(next)
  }
  async clear(confirm: () => boolean) {
    const before = this.state
    if (!this.slot || !before.clearable || before.phase === 'saving' || before.phase === 'clearing' || !confirm()) return
    this.update({ ...before, phase: 'clearing' })
    try {
      await this.slot.replace(this.observed, null)
      this.observed = null
      this.update({ phase: 'empty', message: 'Browser save cleared. Autosave is off.' })
    } catch (error) {
      if (error instanceof Stale) return this.conflict()
      this.update({ ...before, message: 'Couldn’t clear the browser save. Check storage permissions.' })
    }
  }
}
