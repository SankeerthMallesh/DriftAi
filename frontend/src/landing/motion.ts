import { useLayoutEffect, type RefObject } from 'react'
import { glide } from './solid'

const clamp = (v: number) => Math.max(0, Math.min(1, v))

/**
 * Everything on the homepage that moves with the page or the pointer.
 * The page is complete without it: with motion off, nothing is hidden and nothing moves.
 */
export function useLandingMotion(root: RefObject<HTMLElement | null>, still: boolean) {
  useLayoutEffect(() => {
    const page = root.current
    if (!page) return
    const find = (at: string) => page.querySelector<HTMLElement>(at)!
    const nav = find('.site-nav'), read = find('.site-read')
    const stage = find('.show-stage'), panel = find('.show-window'), slide = find('.show-slide')
    const mark = (el: HTMLElement, key: string, on: boolean) => { if (el.dataset[key] !== String(on)) el.dataset[key] = String(on) }
    let frame = 0, before = window.scrollY, then = 0
    const reading = glide(), passing = glide()
    // Each moving part is written to directly. A variable on the page would restyle everything in it on every frame.
    const update = (now = 0) => {
      frame = 0
      const dt = Math.min(.05, (now - then) / 1000 || .016); then = now
      if (!page.clientHeight) return
      const y = window.scrollY, high = window.innerHeight, end = document.documentElement.scrollHeight - high, box = stage.getBoundingClientRect()
      const far = end > 0 ? clamp(y / end) : 0
      if (still) reading.jump(far)
      read.style.scale = `${reading.to(far, dt).toFixed(4)} 1`
      mark(nav, 'solid', y > 24)
      if (Math.abs(y - before) > 6) { mark(nav, 'away', y > before && y > high * .6 && !nav.contains(document.activeElement)); before = y }
      mark(page, 'deep', y > high * .8 && y < end - high * .7)
      if (still) return
      const pass = clamp((high - box.top) / (high + box.height))
      if (box.top < high && box.bottom > 0) {
        const p = passing.to(pass, dt)
        panel.style.translate = `0 ${((1 - clamp(p * 2)) * 90).toFixed(1)}px`
        slide.style.translate = `0 ${(-Number(slide.dataset.far ?? 0) * clamp((p - .46) * 2.4)).toFixed(1)}px`
      } else passing.jump(pass)
      if (!reading.settled(far) || !passing.settled(pass)) later()
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(update) }
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', later)
    update()
    const stop = () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', later); window.removeEventListener('resize', later) }
    if (still) return stop

    // A ring that trails the pointer and gives way to anything you can press, and buttons that lean towards it. Mouse only; the real pointer stays.
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    const ring = find('.site-ring')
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
      mark(ring, 'on', !on)
      const pull = on?.closest<HTMLElement>('[data-pull]') ?? null
      if (pulled && pulled !== pull) pulled.style.translate = ''
      if (pull) { const b = pull.getBoundingClientRect(); pull.style.translate = `${((x - b.left - b.width / 2) * .16).toFixed(1)}px ${((y - b.top - b.height / 2) * .24).toFixed(1)}px` }
      pulled = pull
      if (!loop) loop = requestAnimationFrame(follow)
    }
    const gone = () => { mark(ring, 'on', false); if (pulled) pulled.style.translate = ''; pulled = null }
    if (mouse) { page.addEventListener('pointermove', move, { passive: true }); page.addEventListener('pointerleave', gone) }
    return () => {
      stop(); cancelAnimationFrame(loop); gone()
      page.removeEventListener('pointermove', move); page.removeEventListener('pointerleave', gone)
      for (const el of [panel, slide]) el.style.translate = ''
    }
  }, [root, still])
}
