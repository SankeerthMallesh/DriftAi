import { flushSync } from 'react-dom'
import { calm } from './effects.ts'

let press = { x: 0, y: 0, at: -1e4 }
window.addEventListener('pointerdown', (e: PointerEvent) => { press = { x: e.clientX, y: e.clientY, at: performance.now() } }, { passive: true, capture: true })

/**
 * Page change: the next page opens as a circle from the place you clicked, or cross-fades. With reduced motion, or in a
 * browser that can't do it, the page simply changes. `update` always runs, exactly once.
 */
export function travel(update: () => void, kind: 'circle' | 'fade' = 'circle') {
  const page = document as Document & { startViewTransition?: (f: () => void) => { finished: Promise<void>; ready: Promise<void> } }
  if (!page.startViewTransition || calm() || document.hidden) return update()
  const recent = performance.now() - press.at < 1200, x = recent ? press.x : innerWidth / 2, y = recent ? press.y : 0
  const html = document.documentElement
  html.style.setProperty('--vx', `${x}px`)
  html.style.setProperty('--vy', `${y}px`)
  html.style.setProperty('--vr', `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))}px`)
  html.dataset.travel = kind
  const t = page.startViewTransition(() => flushSync(update))
  const done = () => { delete html.dataset.travel }
  t.ready.catch(() => { /* Skipped, for example because the next change came right away. The page itself did change. */ })
  t.finished.then(done, done)
}
