import { useLayoutEffect, useRef } from 'react'
import { HUES, onScroll, solid, span } from './solid'

/** The three strokes of the mark in DriftLogo.tsx, back to front, and the part of Drift each stands for. */
const PIECES = [
  { d: 'M17 44 C 28 34, 41 44, 53 38 C 63 33, 62 19, 50 18 C 44 17.5, 40 22, 41 26', name: 'Websites', what: 'Describe a business. Get a page you can edit.', to: '#websites' },
  { d: 'M17 57 C 28 47, 46 46, 56 54 C 66 62, 62 77, 50 77 C 41 77, 39 65, 29 66 C 25 66.5, 23 69, 23 71', name: 'Advisors', what: 'Eight of them, with one job each.', to: '#advisors' },
  { d: 'M76.5 48 h1', name: 'Numbers', what: 'See what one more cent does to your day.', to: '#numbers' },
]
/** Colours for the three pieces. Each spin moves to the next set. */
const FLAVORS = [[HUES.orange, HUES.blue, HUES.lime], [HUES.pink, HUES.yellow, HUES.cyan], [HUES.violet, HUES.green, HUES.amber]]
const GAP = 46, YAW = 44, TILT = -24

/**
 * Drift's own mark, taken apart. It starts flat, tilts and separates into its three pieces as the
 * page scrolls, then spins shut in new colours. Pressing it spins it too.
 * With motion off it simply sits there in pieces.
 */
export default function TakeApart({ title, still }: { title: string; still: boolean }) {
  const root = useRef<HTMLElement>(null), art = useRef<SVGGElement>(null), axis = useRef<SVGPathElement>(null), spinner = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const section = root.current!, group = art.current!, line = axis.current!, button = spinner.current!
    const lines = [...section.querySelectorAll<HTMLElement>('.apart-list i')]
    const mark = solid(group, PIECES.map((p, i) => ({ d: p.d, w: i === 2 ? 15 : 7, z: (i - 1) * GAP, thick: 9, c: i })), 48, 47, 9)
    let painted = -1, base = 0, turn = 0, goal = 0, owed = 0
    const paint = (at: number) => {
      if (at === painted) return
      painted = at
      const set = FLAVORS[at % FLAVORS.length]
      mark.paint(set)
      lines.forEach((el, i) => { el.style.background = set[i][0] })
    }
    const draw = (open: number, spin: number) => {
      const [x, y] = mark.draw(YAW * open + spin, TILT * open, open)(GAP * 1.55 * open)
      line.setAttribute('d', `M${-x} ${-y}L${x} ${y}`)
      line.style.opacity = String(open)
      lines.forEach((el, i) => { el.style.scale = `${span(open, i * .18, .64 + i * .18).toFixed(3)} 1` })
    }
    if (still) { paint(0); draw(1, 0); return }
    paint(0); draw(0, 0)
    const loop = onScroll((dt, high) => {
      const box = section.getBoundingClientRect()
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
      return turn !== goal
    })
    const press = () => { goal += 360; owed++; loop.wake() }
    button.addEventListener('click', press)
    return () => { loop.stop(); button.removeEventListener('click', press) }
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
