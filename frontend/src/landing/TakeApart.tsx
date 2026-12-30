import { useLayoutEffect, useRef } from 'react'
import { glide, HUES, onScroll, solid, span, sparks, whirl } from './solid'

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
  const root = useRef<HTMLElement>(null), art = useRef<SVGGElement>(null), bits = useRef<SVGGElement>(null), halo = useRef<SVGGElement>(null), axis = useRef<SVGPathElement>(null), spinner = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const section = root.current!, group = art.current!, line = axis.current!, button = spinner.current!
    const lines = [...section.querySelectorAll<HTMLElement>('.apart-list i')]
    const mark = solid(group, PIECES.map((p, i) => ({ d: p.d, w: i === 2 ? 15 : 7, z: (i - 1) * GAP, thick: 9, c: i })), 48, 47, 15)
    let painted = -1
    const paint = (at: number) => {
      if (at === painted) return
      painted = at
      const set = FLAVORS[at % FLAVORS.length]
      mark.paint(set)
      button.style.color = set[0][0] // the light and the ring behind it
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
    const spinning = whirl(), place = glide(), chips = sparks(bits.current!, 30, 1.25), [glow, hoop] = halo.current!.children
    let before = 0, pace = 0, wave = 1
    const loop = onScroll((dt, high) => {
      const box = section.getBoundingClientRect(), near = box.top < high && box.bottom > 0
      const to = Math.max(0, Math.min(1, -box.top / (box.height - high)))
      if (!near) { place.jump(to); return false }
      const p = place.to(to, dt), shut = 360 * span(p, .58, .96), turning = spinning.step(dt), angle = shut + spinning.angle
      const at = spinning.turns + (shut > 90 ? 1 : 0)
      // It bursts at the moment it changes colour, edge-on.
      if (painted >= 0 && at > painted) { chips.fire(FLAVORS[at % FLAVORS.length], 0, 0, 74, 15); wave = 0 }
      paint(at)
      draw(span(p, .03, .42) * (1 - span(p, .62, .92)), angle)
      // The faster it turns, the closer it comes and the brighter the light behind it.
      pace += (Math.min(1, Math.abs(angle - before) / dt / 900) - pace) * (1 - Math.exp(-dt * 14)); before = angle
      if (pace < .002) pace = 0
      group.setAttribute('transform', `scale(${(1 + pace * .16).toFixed(4)})`)
      glow.setAttribute('opacity', (pace * .55).toFixed(3))
      if (wave < 1) {
        wave = Math.min(1, wave + dt / .8)
        const out = 1 - (1 - wave) ** 3
        hoop.setAttribute('r', (34 + 54 * out).toFixed(2)); hoop.setAttribute('stroke-width', (7 * (1 - out)).toFixed(2))
      }
      const flying = chips.step(dt)
      return turning || flying || pace > 0 || wave < 1 || !place.settled(to)
    })
    const press = () => { spinning.spin(); loop.wake() }
    button.addEventListener('click', press)
    return () => { loop.stop(); button.removeEventListener('click', press); bits.current?.replaceChildren(); group.removeAttribute('transform') }
  }, [still])
  return <section className="apart" ref={root} data-still={still} aria-labelledby="apart-title">
    <div className="apart-pin"><div className="apart-in">
      <h2 id="apart-title">{title}</h2>
      <button type="button" className="apart-mark" ref={spinner} aria-label="Spin the Drift logo" disabled={still}>
        <svg viewBox="-88 -88 176 176" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round"><radialGradient id="apart-glow"><stop stopColor="currentColor" stopOpacity=".8" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></radialGradient><g ref={halo}><circle r="86" fill="url(#apart-glow)" opacity="0" /><circle r="34" stroke="currentColor" strokeWidth="0" /></g><g ref={bits} /><path ref={axis} className="apart-axis" /><g transform="scale(1.28)"><g ref={art} /></g></svg>
      </button>
      <ul className="apart-list">{PIECES.map(p => <li key={p.name}><i aria-hidden="true" /><a href={p.to}>{p.name}</a><p>{p.what}</p></li>)}</ul>
    </div></div>
  </section>
}
