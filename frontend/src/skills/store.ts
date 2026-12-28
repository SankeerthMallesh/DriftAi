import { clean, LIBRARY, MAX_MINE, type Skill } from './library.ts'

/** Which skills are on, and the ones the owner wrote. Kept in this browser, separately for each account. */
export interface Saved { on: string[]; mine: Skill[] }
export const CHANGE = 'drift-skills-change'
const key = (scope: string) => 'drift-skills:' + scope
export const NONE: Saved = { on: [], mine: [] }
const raw = (scope: string) => { try { return localStorage.getItem(key(scope)) } catch { return null } }
const seen = new Map<string, { raw: string | null; saved: Saved }>()
export function readSkills(scope: string): Saved {
  const now = raw(scope), known = seen.get(scope)
  if (known && known.raw === now) return known.saved
  let saved = NONE
  try {
    const v = JSON.parse(now ?? 'null')
    const mine = (Array.isArray(v?.mine) ? v.mine : []).slice(0, MAX_MINE).flatMap((s: unknown) => { const c = s && typeof s === 'object' && typeof (s as Skill).id === 'string' && (s as Skill).id.startsWith('mine-') ? clean(s as Skill) : null; return c ? [c] : [] }) as Skill[]
    const known = new Set([...LIBRARY, ...mine].map(s => s.id))
    saved = { mine, on: (Array.isArray(v?.on) ? v.on : []).filter((id: unknown): id is string => typeof id === 'string' && known.has(id)) }
  } catch { /* A damaged save means no skills, never a broken page. */ }
  seen.set(scope, { raw: now, saved })
  return saved
}
/** False when the browser would not keep it. Nothing changes on screen in that case. */
export function saveSkills(scope: string, change: (s: Saved) => Saved): boolean {
  try { localStorage.setItem(key(scope), JSON.stringify(change(readSkills(scope)))) } catch { return false }
  dispatchEvent(new Event(CHANGE))
  return true
}
export const switchedOn = (s: Saved): Skill[] => [...s.mine, ...LIBRARY].filter(x => s.on.includes(x.id))
