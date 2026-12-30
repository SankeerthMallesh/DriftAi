import { useLayoutEffect, useRef } from 'react'
import { glide, HUES, onScroll, slab, span, sparks, whirl, type Shade } from './solid'

/** The word Drift in the display face, as outlines: each letter centred on its own upright axis, standing on y = 0. */
const LETTERS = [
  { x: 35.1, d: 'M-29 0V-68.1H-5.2Q5.2 -68.1 12.9 -64Q20.6 -60 24.8 -52.3Q29 -44.7 29 -34Q29 -23.2 24.8 -15.6Q20.5 -8 12.8 -4Q5.1 0 -5.3 0ZM-14.7 -8.5 -20.3 -13.8H-6.3Q-0.2 -13.8 4.4 -15.9Q9 -18 11.6 -22.5Q14.3 -26.9 14.3 -34Q14.3 -40.9 11.7 -45.5Q9.1 -50 4.5 -52.2Q-0.1 -54.3 -6.2 -54.3H-21L-14.7 -58.5Z' },
  { x: 83.2, d: 'M-4.1 -48.9 -0.5 -35.4V0H-14.8V-48.9ZM-3.5 -27.6 -6.1 -28.7V-39.7L-5.1 -40.9Q-3.9 -42.6 -1.7 -44.8Q0.6 -47 3.6 -48.5Q6.6 -50.1 9.8 -50.1Q11.4 -50.1 12.7 -49.9Q14 -49.7 14.8 -49.2V-36.2H11.5Q5.1 -36.2 1.5 -34.1Q-2.1 -32 -3.5 -27.6Z' },
  { x: 109.4, d: 'M7.2 0H-7.2V-48.9H7.2ZM-8.5 -64.3Q-8.5 -68.1 -6.2 -70.5Q-3.8 -72.8 0 -72.8Q3.9 -72.8 6.2 -70.5Q8.5 -68.1 8.5 -64.3Q8.5 -60.6 6.2 -58.2Q3.9 -55.9 0 -55.9Q-3.8 -55.9 -6.2 -58.2Q-8.5 -60.6 -8.5 -64.3Z' },
  { x: 136.4, d: 'M-8.7 0V-52.2Q-8.7 -57.7 -6.7 -61.5Q-4.7 -65.4 -1 -67.4Q2.7 -69.5 7.7 -69.5Q10.3 -69.5 12.2 -69.2Q14.2 -68.8 15.4 -68.5V-55.5Q14.5 -55.7 13.5 -55.9Q12.4 -56.1 10.9 -56.1Q8.4 -56.1 7 -54.7Q5.6 -53.2 5.6 -50V0ZM14.4 -34.3H-15.4V-47.5H14.4Z' },
  { x: 168.2, d: 'M8.4 0.8Q0.4 0.8 -4.2 -3.2Q-8.8 -7.2 -8.8 -16.2V-48.3L-8.9 -48.9L-6 -60.6H5.5V-19.2Q5.5 -15.8 7.1 -14.3Q8.7 -12.9 11.3 -12.9Q12.8 -12.9 14.1 -13.1Q15.4 -13.4 16.4 -13.7V-0.3Q14.7 0.2 12.7 0.5Q10.8 0.8 8.4 0.8ZM-16.4 -35.7V-48.9H16.4V-35.7Z' },
]
const FLAVORS: Shade[] = [HUES.orange, HUES.blue, HUES.lime, HUES.pink, HUES.yellow, HUES.cyan, HUES.violet, HUES.green]

/** The name at the foot of the page. Its letters turn to face you one after another as you arrive, and each spins into a new colour when you touch it. */
export default function FootWord({ still }: { still: boolean }) {
  const root = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const svg = root.current!, bits = svg.querySelector<SVGGElement>('.bits')!, place = glide(11)
    const letters = [...svg.querySelectorAll<SVGGElement>('.letter')].map((group, i) => ({ group, it: slab(group, LETTERS[i].d, 15), spin: whirl(), painted: -1, touch: () => {} }))
    const shade = (i: number, turns: number) => FLAVORS[(i + turns) % FLAVORS.length]
    const pose = (l: typeof letters[number], i: number, p: number) => {
      const fast = Math.min(1, l.spin.speed / 900), { turns } = l.spin
      if (turns !== l.painted) { l.painted = turns; l.it.paint(shade(i, turns)) }
      l.it.draw(-116 + 142 * span(p, i * .09, .6 + i * .09) + l.spin.angle, -12)
      l.group.setAttribute('transform', `translate(${LETTERS[i].x} ${(-9 * fast).toFixed(2)}) scale(${(1 + .1 * fast).toFixed(4)})`)
    }
    if (still) { letters.forEach((l, i) => pose(l, i, 1)); return }
    const chips = sparks(bits, 36, .95)
    const loop = onScroll((dt, high) => {
      const box = svg.getBoundingClientRect(), to = (high - box.top) / box.height
      if (box.top > high || box.bottom < 0) { place.jump(to); return false }
      const p = place.to(to, dt)
      let busy = false
      letters.forEach((l, i) => {
        if (l.spin.step(dt)) busy = true
        if (l.painted >= 0 && l.spin.turns > l.painted) chips.fire([shade(i, l.spin.turns), shade(i + 2, 0)], LETTERS[i].x, -34, 36, 12)
        pose(l, i, p)
      })
      return chips.step(dt) || busy || !place.settled(to)
    })
    letters.forEach((l, i) => {
      l.touch = () => {
        if (l.spin.spinning) return
        l.spin.spin()
        // The letters either side feel it.
        letters[i - 1]?.spin.nudge(-130); letters[i + 1]?.spin.nudge(130)
        loop.wake()
      }
      l.group.addEventListener('pointerenter', l.touch)
    })
    return () => { loop.stop(); letters.forEach(l => l.group.removeEventListener('pointerenter', l.touch)); bits.replaceChildren() }
  }, [still])
  return <svg className="foot-word" ref={root} viewBox="-4 -84 194 94" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round"><g className="bits" />{LETTERS.map(l => <g key={l.x} className="letter" transform={`translate(${l.x} 0)`} />)}</svg>
}
