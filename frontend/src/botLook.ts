/**
 * Lets the advisors look at the pointer. One listener serves every character on the page and writes
 * two numbers (--lx and --ly, each from -1 to 1) that bot-avatar.css turns into movement.
 * Nothing runs on touch screens or when the visitor has asked for reduced motion.
 */
export interface Box { left: number; top: number; width: number; height: number }

const round = (x: number) => Math.round(x * 1000) / 1000

/** Where a character at `box` should look to face the point (x, y). A pointer close by pulls less, so small moves stay calm. */
export function lookAt(box: Box, x: number, y: number): [number, number] {
  if (!(box.width > 0) || !(box.height > 0)) return [0, 0]
  const dx = x - (box.left + box.width / 2)
  const dy = y - (box.top + box.height / 2)
  const far = Math.hypot(dx, dy)
  if (!far) return [0, 0]
  const pull = Math.min(1, far / (Math.max(box.width, box.height) * 1.6))
  return [round(dx / far * pull), round(dy / far * pull)]
}

/** Steps too small to see are dropped. Each write makes the browser restyle a whole character, so only real changes are written. */
const step = (x: number) => Math.round(x * 16) / 16
/** Every character on the page, with the last look written to it. Characters off the screen are left alone. */
const watched = new Map<HTMLElement, { x: number; y: number; seen: boolean }>()
const sight = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(found => {
  for (const f of found) { const w = watched.get(f.target as HTMLElement); if (w) w.seen = f.isIntersecting }
})
let frame = 0
let px = 0
let py = 0
let away = true
let stop: (() => void) | null = null

function paint() {
  frame = 0
  // Measure everything first, then write, so the browser lays the page out once.
  const items = [...watched].filter(([, w]) => w.seen)
  const looks = items.map(([el]) => away ? [0, 0] : lookAt(el.getBoundingClientRect(), px, py).map(step))
  items.forEach(([el, w], i) => {
    const [x, y] = looks[i]
    if (x !== w.x) { w.x = x; el.style.setProperty('--lx', String(x)) }
    if (y !== w.y) { w.y = y; el.style.setProperty('--ly', String(y)) }
  })
}

function queue() {
  if (!frame) frame = requestAnimationFrame(paint)
}

function start() {
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || !fine.matches || still.matches) return
    px = e.clientX
    py = e.clientY
    away = false
    queue()
  }
  const leave = () => { away = true; queue() }
  window.addEventListener('pointermove', move, { passive: true })
  document.documentElement.addEventListener('pointerleave', leave)
  window.addEventListener('blur', leave)
  return () => {
    window.removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', leave)
    window.removeEventListener('blur', leave)
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    away = true
  }
}

/** Start following the pointer for one character. Returns the function that stops it. */
export function follow(el: HTMLElement): () => void {
  if (typeof window === 'undefined') return () => {}
  watched.set(el, { x: 0, y: 0, seen: !sight })
  sight?.observe(el)
  stop ??= start()
  return () => {
    watched.delete(el)
    sight?.unobserve(el)
    el.style.removeProperty('--lx')
    el.style.removeProperty('--ly')
    if (!watched.size && stop) { stop(); stop = null }
  }
}
