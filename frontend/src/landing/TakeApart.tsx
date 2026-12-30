import { useLayoutEffect, useRef } from 'react'

/** The three strokes of the mark in DriftLogo.tsx, back to front, and the part of Drift each stands for. */
const PIECES = [
  { d: 'M17 44 C 28 34, 41 44, 53 38 C 63 33, 62 19, 50 18 C 44 17.5, 40 22, 41 26', name: 'Websites', what: 'Describe a business. Get a page you can edit.', to: '#websites' },
  { d: 'M17 57 C 28 47, 46 46, 56 54 C 66 62, 62 77, 50 77 C 41 77, 39 65, 29 66 C 25 66.5, 23 69, 23 71', name: 'Advisors', what: 'Eight of them, with one job each.', to: '#advisors' },
  { d: 'M76.5 48 h1', name: 'Numbers', what: 'See what one more cent does to your day.', to: '#numbers' },
]
/** Colours for the three pieces: face, then edge. Each spin moves to the next set. */
const FLAVORS = [
  [['#ff9d5c', '#b4531a'], ['#7fb2ff', '#2b62b8'], ['#c4ec6f', '#6f9a1d']],
  [['#ff9cc0', '#b8446f'], ['#ffd65c', '#b0830a'], ['#7de0fb', '#1f8aa8']],
  [['#cba2ff', '#7443b5'], ['#7ee0ae', '#26895a'], ['#ffb27a', '#b85f1f']],
]
const SLICES = 9, THICK = 9, GAP = 46, YAW = 44, TILT = -24
const span = (p: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (p - a) / (b - a))); return t * t * (3 - 2 * t) }

/**
 * Drift's own mark, taken apart. It starts flat, tilts and separates into its three pieces as the
 * page scrolls, then spins shut in new colours. Pressing it spins it too. Every piece is a flat
 * drawing under one 2D transform, so there is no 3D library and nothing on the page restyles.
 * With motion off it simply sits there in pieces.
 */
export default function TakeApart({ title, still }: { title: string; still: boolean }) {
  const root = useRef<HTMLElement>(null), art = useRef<SVGGElement>(null), axis = useRef<SVGPathElement>(null), spinner = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const section = root.current!, group = art.current!, line = axis.current!, button = spinner.current!
    const lines = [...section.querySelectorAll<HTMLElement>('.apart-list i')]
    const make = (tag: string) => document.createElementNS('http://www.w3.org/2000/svg', tag)
    const parts = PIECES.flatMap((piece, i) => Array.from({ length: SLICES }, (_, n) => {
      const el = make('path'); el.setAttribute('d', piece.d); el.setAttribute('stroke-width', i === 2 ? '15' : '7')
      return { el, i, depth: (n / (SLICES - 1) - .5) * THICK, face: n === SLICES - 1, back: n === 0 }
    }))
    group.replaceChildren(...parts.map(p => p.el))
    let flipped = false, painted = -1, base = 0, turn = 0, goal = 0, owed = 0, frame = 0, then = 0
    const paint = (at: number) => {
      if (at === painted) return
      painted = at
      const set = FLAVORS[((at % FLAVORS.length) + FLAVORS.length) % FLAVORS.length]
      for (const p of parts) p.el.setAttribute('stroke', set[p.i][p.face || p.back ? 0 : 1])
      lines.forEach((el, i) => { el.style.background = set[i][0] })
    }
    const draw = (open: number, spin: number) => {
      const yaw = (YAW * open + spin) * Math.PI / 180, tilt = TILT * open * Math.PI / 180
      const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt)
      // Past a quarter turn we look at the back, so what was in front is now behind.
      if ((cy < 0) !== flipped) { flipped = cy < 0; group.replaceChildren(...(flipped ? [...parts].reverse() : parts).map(p => p.el)) }
      const at = (z: number) => [z * sy, -z * cy * st]
      for (const p of parts) {
        const [dx, dy] = at((p.i - 1) * GAP * open + p.depth)
        const x = dx - 48 * cy, y = dy - 48 * sy * st - 47 * ct
        p.el.setAttribute('transform', `matrix(${cy.toFixed(4)} ${(sy * st).toFixed(4)} 0 ${ct.toFixed(4)} ${x.toFixed(2)} ${y.toFixed(2)})`)
      }
      const [x, y] = at(GAP * 1.55 * open)
      line.setAttribute('d', `M${-x} ${-y}L${x} ${y}`)
      line.style.opacity = String(open)
      lines.forEach((el, i) => { el.style.scale = `${span(open, i * .18, .64 + i * .18).toFixed(3)} 1` })
    }
    if (still) { paint(0); draw(1, 0); return }
    const update = (now: number) => {
      frame = 0
      const dt = Math.min(.032, (now - then) / 1000 || .016); then = now
      const box = section.getBoundingClientRect(), high = window.innerHeight
      turn += (goal - turn) * (1 - Math.exp(-dt * 6))
      if (goal - turn < .4) turn = goal
      if (box.top < high && box.bottom > 0) {
        const p = Math.max(0, Math.min(1, -box.top / (box.height - high)))
        const shut = 360 * span(p, .6, .94)
        // The colours change while the mark is edge-on, when there is no face to see.
        while (owed && goal - turn < 360 * owed - 90) { base++; owed-- }
        paint(base + (shut > 90 ? 1 : 0))
        draw(span(p, .04, .42) * (1 - span(p, .62, .9)), shut + turn % 360)
      }
      if (turn !== goal) frame = requestAnimationFrame(update)
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(update) }
    const press = () => { goal += 360; owed++; later() }
    window.addEventListener('scroll', later, { passive: true }); window.addEventListener('resize', later); button.addEventListener('click', press)
    paint(0); draw(0, 0); later()
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', later); window.removeEventListener('resize', later); button.removeEventListener('click', press) }
  }, [still])
  return <section className="apart" ref={root} data-still={still} aria-labelledby="apart-title">
    <div className="apart-pin"><div className="apart-in">
      <h2 id="apart-title">{title}</h2>
      <button type="button" className="apart-mark" ref={spinner} aria-label="Spin the Drift logo" disabled={still}>
        <svg viewBox="-88 -88 176 176" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round"><path ref={axis} className="apart-axis" /><g transform="scale(1.28)"><g ref={art} /></g></svg>
      </button>
      <ul className="apart-list">{PIECES.map(p => <li key={p.name}><i aria-hidden="true" /><a href={p.to}>{p.name}</a><p>{p.what}</p></li>)}</ul>
    </div></div>
  </section>
}
