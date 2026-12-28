/**
 * The site's motion, as small pieces. Each one starts something and returns a function that stops it.
 * They only change how things look: the text, links and controls work the same without them.
 */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const mouse = '(hover: hover) and (pointer: fine)'
const all = <T extends Element = HTMLElement>(q: string, from: ParentNode = document) => [...from.querySelectorAll<T & HTMLElement>(q)]
const under = (e: Event, q: string) => (e.target instanceof Element ? e.target.closest<HTMLElement>(q) : null)

/** Things that arrive while you scroll. One list, so a new section only needs a selector here. */
const ARRIVES = '.places-list li>p,.places-list li>button,.places-stage,.places-more>*,.crew-top p,.crew-row button,.promise-ledger>div,.questions details,.guidebook article>*,.guidebook nav>*'
export function reveal(): () => void {
  const html = document.documentElement
  html.dataset.motion = 'on'
  const items = all(ARRIVES).filter(el => !el.dataset.in)
  for (const el of items) {
    el.dataset.reveal = ''
    // Neighbours follow each other, but nobody waits longer than a third of a second.
    el.style.setProperty('--i', String(Math.min([...el.parentElement!.children].indexOf(el) % 4, 4)))
  }
  const lines = all('.m-words').filter(el => !el.dataset.in)
  const show = (el: HTMLElement) => { el.dataset.in = 'true'; seen.unobserve(el) }
  const seen = new IntersectionObserver(found => { for (const f of found) if (f.isIntersecting) show(f.target as HTMLElement) }, { rootMargin: '0px 0px -7% 0px' })
  const waiting = [...items, ...lines]
  waiting.forEach(el => seen.observe(el))
  // The last few pixels of a page can't scroll any higher, and keyboard focus must never land on something unseen.
  const end = () => { if (scrollY + innerHeight >= html.scrollHeight - 4) waiting.forEach(el => { if (!el.dataset.in && el.getClientRects().length) show(el) }) }
  const focus = (e: Event) => { const el = under(e, '[data-reveal]'); if (el && !el.dataset.in) show(el) }
  addEventListener('scroll', end, { passive: true })
  document.addEventListener('focusin', focus)
  return () => {
    seen.disconnect()
    removeEventListener('scroll', end)
    document.removeEventListener('focusin', focus)
    delete html.dataset.motion
  }
}

/** Progress bar, navigation bar and layers that scroll at their own speed. One read and one write per frame. */
export function scrolling(bar: HTMLElement, still: boolean): () => void {
  const header = document.querySelector<HTMLElement>('.home-nav'), links = header?.querySelector<HTMLElement>('.home-nav-links') ?? null
  const advisors = document.getElementById('advisors')
  const layers = still ? [] : all('[data-depth]').map(el => ({ el, depth: Number(el.dataset.depth), y: 0 }))
  let frame = 0, last = scrollY, turn = scrollY, away = false
  const update = () => {
    frame = 0
    const y = scrollY, room = document.documentElement.scrollHeight - innerHeight
    const mids = layers.map(({ el, y: moved }) => { const r = el.getBoundingClientRect(); return r.height ? r.top + r.height / 2 - moved - innerHeight / 2 : null })
    const at = advisors?.getBoundingClientRect()
    bar.style.scale = `${room > 0 ? Math.min(1, Math.max(0, y / room)) : 0} 1`
    layers.forEach((layer, i) => {
      const mid = mids[i]
      if (mid === null || Math.abs(mid) > innerHeight) return
      layer.y = Math.round(mid * layer.depth * 10) / 10
      layer.el.style.translate = `0 ${layer.y}px`
    })
    if (header) {
      if (Math.sign(y - last) !== Math.sign(last - turn)) turn = last
      last = y
      const busy = header.contains(document.activeElement) || header.querySelector('[aria-expanded=true]')
      if (y < 480 || busy || y < turn - 24) away = false
      else if (y > turn + 60) away = true
      header.toggleAttribute('data-away', away && !still)
      header.toggleAttribute('data-scrolled', y > 12)
    }
    links?.querySelector('a')?.toggleAttribute('data-here', !!at && at.height > 0 && at.top < innerHeight * .5 && at.bottom > innerHeight * .4)
    if (links && !links.matches(':hover,:focus-within')) mark(links.querySelector<HTMLElement>('[data-here]'))
  }
  const plan = () => { if (!frame) frame = requestAnimationFrame(update) }
  /** The marker under the links slides to whatever you point at, and rests on the section you are in. */
  const mark = (el: HTMLElement | null) => {
    if (!links) return
    if (el) { links.style.setProperty('--x', `${el.offsetLeft}px`); links.style.setProperty('--w', String(el.offsetWidth)) }
    links.toggleAttribute('data-marked', !!el)
  }
  const point = (e: Event) => { const el = under(e, 'a,button'); if (el && links?.contains(el)) mark(el) }
  const rest = () => requestAnimationFrame(update)
  links?.addEventListener('pointerover', point)
  links?.addEventListener('focusin', point)
  links?.addEventListener('pointerleave', rest)
  links?.addEventListener('focusout', rest)
  header?.addEventListener('focusin', plan)
  addEventListener('scroll', plan, { passive: true })
  addEventListener('resize', plan)
  const grows = new ResizeObserver(plan)
  grows.observe(document.body)
  plan()
  return () => {
    cancelAnimationFrame(frame)
    grows.disconnect()
    links?.removeEventListener('pointerover', point)
    links?.removeEventListener('focusin', point)
    links?.removeEventListener('pointerleave', rest)
    links?.removeEventListener('focusout', rest)
    header?.removeEventListener('focusin', plan)
    removeEventListener('scroll', plan)
    removeEventListener('resize', plan)
    header?.removeAttribute('data-away')
    layers.forEach(l => { l.el.style.translate = '' })
  }
}

const LINKS = 'a,button,summary,label,[role=button]'
/** In these the computer's own cursor stays: it shows where text goes, and nothing can be drawn above a dialog. */
const NATIVE = 'dialog,iframe,input,textarea,select,[contenteditable=true]'
const PULLS = '.team-link,.open-team,.home-text-button,.brief-link,.places-list button,.places-more>a,.crew-ask,.m-contact button,.guide-go,.home-settings-trigger'

/** Cursor, magnetic buttons, and characters that lean towards the pointer. Mouse only. */
export function pointing(cursor: HTMLElement): () => void {
  if (!matchMedia(mouse).matches) return () => {}
  const html = document.documentElement, ring = cursor.children[0] as HTMLElement
  const pulled = new Map<HTMLElement, { x: number; y: number; tx: number; ty: number }>()
  const crew = all('[data-lean]').map(el => ({ el, by: Number(el.dataset.lean) }))
  let x = 0, y = 0, rx = 0, ry = 0, lx = 0, ly = 0, frame = 0, clock = 0, started = false
  // Eased by elapsed time, not by frame, so a slow screen does not make the ring trail further behind.
  const step = (now: number) => {
    const near = 1 - Math.exp(-Math.min(64, now - (clock || now - 16)) / 38)
    clock = now
    rx += (x - rx) * near; ry += (y - ry) * near
    ring.style.translate = `${rx.toFixed(1)}px ${ry.toFixed(1)}px`
    const gx = x / innerWidth - .5, gy = y / innerHeight - .5
    lx += (gx - lx) * .07; ly += (gy - ly) * .07
    for (const { el, by } of crew) el.style.transform = `translate(${(lx * by).toFixed(1)}px,${(ly * by).toFixed(1)}px)`
    let busy = Math.abs(x - rx) + Math.abs(y - ry) > .2 || (crew.length > 0 && Math.abs(gx - lx) + Math.abs(gy - ly) > .002)
    for (const [el, p] of pulled) {
      p.x += (p.tx - p.x) * .2; p.y += (p.ty - p.y) * .2
      if (!p.tx && !p.ty && Math.abs(p.x) + Math.abs(p.y) < .15) { el.style.translate = ''; pulled.delete(el); continue }
      el.style.translate = `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px`
      busy ||= Math.abs(p.tx - p.x) + Math.abs(p.ty - p.y) > .05
    }
    frame = busy ? requestAnimationFrame(step) : 0
    if (!frame) clock = 0
  }
  const go = () => { if (!frame) frame = requestAnimationFrame(step) }
  const release = (keep?: HTMLElement | null) => { for (const [el, p] of pulled) if (el !== keep) p.tx = p.ty = 0 }
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return hide()
    x = e.clientX; y = e.clientY
    if (!started) { started = true; rx = x; ry = y; html.dataset.cursor = 'on' }
    const target = e.target instanceof Element ? e.target : null
    const over = !target || target.closest(NATIVE) ? 'native' : target.closest(LINKS) ? 'link' : 'page'
    if (cursor.dataset.over !== over) cursor.dataset.over = over
    const button = under(e, PULLS)
    release(button)
    if (button) {
      const p = pulled.get(button) ?? { x: 0, y: 0, tx: 0, ty: 0 }, r = button.getBoundingClientRect()
      const pull = (d: number) => Math.max(-7, Math.min(7, d * .28))
      p.tx = pull(x - (r.left - p.x + r.width / 2)); p.ty = pull(y - (r.top - p.y + r.height / 2))
      pulled.set(button, p)
    }
    go()
  }
  const hide = () => { cursor.dataset.over = 'native'; release(); go() }
  const down = (e: PointerEvent) => { if (e.pointerType === 'mouse') cursor.dataset.down = '' }
  const up = () => { delete cursor.dataset.down }
  addEventListener('pointermove', move, { passive: true })
  addEventListener('pointerdown', down)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
  addEventListener('blur', hide)
  html.addEventListener('pointerleave', hide)
  return () => {
    cancelAnimationFrame(frame)
    delete html.dataset.cursor
    for (const el of pulled.keys()) el.style.translate = ''
    for (const { el } of crew) el.style.transform = ''
    removeEventListener('pointermove', move)
    removeEventListener('pointerdown', down)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    removeEventListener('blur', hide)
    html.removeEventListener('pointerleave', hide)
  }
}

/** Questions open and close smoothly, one at a time. They stay ordinary <details>, so keyboard and page search work. */
export function accordion(): () => void {
  const running = new Map<HTMLDetailsElement, Animation>()
  const slide = (d: HTMLDetailsElement, open: boolean) => {
    const from = d.offsetHeight
    running.get(d)?.cancel()
    d.open = true
    d.toggleAttribute('data-closing', !open)
    const to = open ? d.scrollHeight : (d.firstElementChild as HTMLElement).offsetHeight
    d.style.overflowY = 'clip'
    const a = d.animate({ height: [`${from}px`, `${to}px`] }, { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)' })
    running.set(d, a)
    a.onfinish = () => { running.delete(d); d.style.overflowY = ''; d.removeAttribute('data-closing'); d.open = open }
    a.oncancel = () => { d.style.overflowY = '' }
  }
  const click = (e: MouseEvent) => {
    const d = under(e, '.questions summary,.guidebook summary')?.parentElement
    if (!(d instanceof HTMLDetailsElement)) return
    e.preventDefault()
    const open = !d.open || d.hasAttribute('data-closing')
    slide(d, open)
    if (open) for (const other of all<HTMLDetailsElement>('details[open]', d.parentElement!)) if (other !== d && !other.hasAttribute('data-closing')) slide(other, false)
  }
  document.addEventListener('click', click)
  return () => { document.removeEventListener('click', click); running.forEach(a => a.finish()) }
}
