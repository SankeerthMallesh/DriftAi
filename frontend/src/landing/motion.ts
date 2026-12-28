import { useLayoutEffect, type RefObject } from 'react'

const clamp = (v: number) => Math.max(0, Math.min(1, v))

/**
 * Everything on the homepage that moves with the page or the pointer.
 * The page is complete without it: with motion off, nothing is hidden and nothing moves.
 */
export function useLandingMotion(root: RefObject<HTMLElement | null>, still: boolean) {
  useLayoutEffect(() => {
    const page = root.current
    if (!page) return
    const nav = page.querySelector<HTMLElement>('.site-nav')!, drifting = [...page.querySelectorAll<HTMLElement>('[data-drift]')]
    let frame = 0, before = window.scrollY
    const update = () => {
      frame = 0
      if (!page.clientHeight) return
      const y = window.scrollY, high = window.innerHeight, end = document.documentElement.scrollHeight - high
      page.style.setProperty('--read', String(end > 0 ? clamp(y / end) : 0))
      if (!still) page.style.setProperty('--left', String(clamp((end - y) / (high * .6))))
      nav.dataset.solid = String(y > 24)
      if (Math.abs(y - before) > 6) { nav.dataset.away = String(y > before && y > high * .6 && !nav.contains(document.activeElement)); before = y }
      page.dataset.deep = String(y > high * .8 && y < end - high * .7)
      if (!still) for (const el of drifting) {
        const box = el.getBoundingClientRect()
        el.style.setProperty('--pass', clamp((high - box.top) / (high + box.height)).toFixed(4))
      }
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(update) }
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', later)
    update()
    const stop = () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', later); window.removeEventListener('resize', later) }
    if (still) return stop

    page.dataset.motion = 'on'
    const seen = new IntersectionObserver(all => all.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target) } }), { rootMargin: '0px 0px -12% 0px' })
    page.querySelectorAll('[data-rise]').forEach(el => seen.observe(el))
    const reach = (e: FocusEvent) => (e.target as Element).closest('[data-rise]')?.classList.add('in')
    page.addEventListener('focusin', reach)

    // A ring that trails the pointer and closes around buttons, and buttons that lean towards it. Mouse only; the real pointer stays.
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    const ring = page.querySelector<HTMLElement>('.site-ring')!
    let x = -99, y = -99, rx = x, ry = y, loop = 0, pulled: HTMLElement | null = null
    const follow = () => {
      rx += (x - rx) * .2; ry += (y - ry) * .2
      ring.style.translate = `${rx.toFixed(1)}px ${ry.toFixed(1)}px`
      loop = Math.abs(x - rx) + Math.abs(y - ry) > .3 ? requestAnimationFrame(follow) : 0
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      if (x < 0) { rx = e.clientX; ry = e.clientY }
      x = e.clientX; y = e.clientY
      const on = (e.target as Element).closest<HTMLElement>('button,a,summary,input,textarea')
      ring.dataset.on = !page.contains(on) || !on ? 'open' : on.matches('input,textarea') ? 'hide' : 'near'
      const pull = on?.closest<HTMLElement>('[data-pull]') ?? null
      if (pulled && pulled !== pull) pulled.style.translate = ''
      if (pull) { const b = pull.getBoundingClientRect(); pull.style.translate = `${((x - b.left - b.width / 2) * .16).toFixed(1)}px ${((y - b.top - b.height / 2) * .24).toFixed(1)}px` }
      pulled = pull
      if (!loop) loop = requestAnimationFrame(follow)
    }
    const gone = () => { ring.dataset.on = 'hide'; if (pulled) pulled.style.translate = ''; pulled = null }
    if (mouse) { page.addEventListener('pointermove', move, { passive: true }); page.addEventListener('pointerleave', gone) }
    return () => {
      stop(); seen.disconnect(); cancelAnimationFrame(loop); gone()
      page.removeEventListener('focusin', reach); page.removeEventListener('pointermove', move); page.removeEventListener('pointerleave', gone)
      delete page.dataset.motion
      drifting.forEach(el => el.style.removeProperty('--pass'))
    }
  }, [root, still])
}
