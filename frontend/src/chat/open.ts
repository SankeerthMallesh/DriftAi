/**
 * The chats open in this tab. Kept outside the screen, so an answer still arrives and is saved when
 * the person moves to another chat or to the dashboard while Drift is thinking.
 */
import type { Item } from './history.ts'

const lines = new Map<string, Item[]>()
const running = new Map<string, AbortController>()
const drafts = new Map<string, { text: string; notice: string }>()
const deleted = new Set<string>()
const listeners = new Set<() => void>()
const tell = () => { for (const f of listeners) f() }

export const watchOpen = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** A new, empty chat. */
export const begin = () => { const id = crypto.randomUUID(); lines.set(id, []); return id }
export const isOpen = (id: string) => lines.has(id)
export const linesOf = (id: string) => lines.get(id) ?? []
/** The newest part is plenty on screen, and older lines are never sent to the AI. */
export const setLines = (id: string, list: Item[]) => { if (!deleted.has(id)) lines.set(id, list.slice(-80)); tell() }
export const isDeleted = (id: string) => deleted.has(id)
export const runningOf = (id: string) => running.get(id)
export const setRunning = (id: string, c: AbortController | null) => { if (c) running.set(id, c); else running.delete(id); tell() }
/** Words typed but not sent, and why a message came back if it did. */
export const setDraft = (id: string, text: string, notice = '') => { if ((text || notice) && !deleted.has(id)) { drafts.set(id, { text, notice }); if (notice) tell() } }
/** A first message that failed after the person moved on. Its chat was never saved, so the next empty box in this account gets it. */
const stray = new Map<string, { text: string; notice: string }>()
export const setStray = (scope: string, text: string, notice: string) => { stray.set(scope, { text, notice }); tell() }
export const takeStray = (scope: string) => { const d = stray.get(scope); stray.delete(scope); return d }
export const takeDraft = (id: string) => { const d = drafts.get(id); drafts.delete(id); return d }
/** A deleted chat must not come back with an answer that was still on its way. */
export const forget = (id: string) => { deleted.add(id); running.get(id)?.abort(); running.delete(id); lines.delete(id); drafts.delete(id); tell() }

/** The chat this tab has open, so a refresh brings it back. A new visit starts fresh. */
const key = (scope: string) => `drift-chat-open:${scope}`
export const lastOpen = (scope: string) => { try { return sessionStorage.getItem(key(scope)) } catch { return null } }
export const setLastOpen = (scope: string, id: string | null) => { try { if (id) sessionStorage.setItem(key(scope), id); else sessionStorage.removeItem(key(scope)) } catch { /* a refresh starts fresh */ } }
