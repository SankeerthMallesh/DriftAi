import { createElement, lazy, useState, type ComponentType } from 'react'

/** A page that is fetched ahead of time. Once it is here it is drawn at once; a plain lazy page would still show its loader for a frame. */
export function page<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let here: ComponentType<P> | null = null
  const get = () => load().then(m => { here = m.default; return m })
  const Later = lazy(get) as unknown as ComponentType<P>
  // Chosen once per visit, so a page that arrives while its own loader is up is not started twice.
  const Page = (props: P) => { const [Shown] = useState<ComponentType<P>>(() => here ?? Later); return createElement(Shown, props) }
  return Object.assign(Page, { warm: () => get().then(() => {}, () => { /* The page itself reports it if it still can't load. */ }), ready: () => here !== null })
}
/** Fetches pages when the browser has nothing better to do. */
export function whenIdle(...pages: { warm: () => Promise<void> }[]) {
  const go = () => { for (const p of pages) void p.warm() }
  if (window.requestIdleCallback) { const id = window.requestIdleCallback(go); return () => window.cancelIdleCallback(id) }
  const id = window.setTimeout(go, 900); return () => window.clearTimeout(id)
}
