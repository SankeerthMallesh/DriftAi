import type { SiteDocument } from '../intelligence/site/document.ts'

let open: { docs: { id: number; doc: SiteDocument }[]; now: number } | null = null
const listeners = new Set<() => void>()
/** The builder calls this as its page changes, so an unsaved draft is analysed too. Memory only. */
export function setOpenSite(next: typeof open) { open = next; for (const f of listeners) f() }
export const onOpenSite = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const openSite = () => open
