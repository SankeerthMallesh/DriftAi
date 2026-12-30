import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { glide, HUES, onScroll, solid, span, sparks, whirl, type Piece, type Shade } from './solid'

const { orange, blue, lime, pink, yellow, cyan, violet } = HUES, white: Shade = ['#fff', '#b9c0cf'], dark: Shade = ['#1a2233', '#0c111c']
const line = (d: string, z: number, c: number, w = 6): Piece => ({ d, w, z, c, thick: 4 })
const block = (d: string, c = 0): Piece => ({ d, w: 10, fill: true, z: 0, c, thick: 16 })
/** One object for each row, on a 96 by 96 grid. Pieces are listed back to front. */
const THINGS: Record<string, [Piece[], Shade[]]> = {
  calendar: [[block('M22 28h52v48H22z'), { ...block('M22 28h52v8H22z', 1), z: 11, thick: 6 }, line('M34 17v12M62 17v12', 17, 2, 7), line('M34 54h.1M48 54h.1M62 54h.1M34 68h.1M48 68h.1', 12, 2, 8)], [white, orange, dark]],
  note: [[block('M28 18h28l14 14v46H28z'), line('M38 44h22M38 56h22M38 68h12', 11, 1)], [yellow, dark]],
  plane: [[{ d: 'M16 46 80 20 62 78 45 60z', w: 9, fill: true, z: 0, c: 0, thick: 12 }, line('M45 60 80 20', 9, 1, 5)], [blue, dark]],
  microphone: [[{ d: 'M27 46a21 21 0 0 0 42 0M48 67v14M35 82h26', w: 7, z: -7, c: 1, thick: 8 }, { d: 'M48 27v19', w: 25, z: 0, c: 0, thick: 18 }, line('M42 30h12M42 40h12', 13, 2, 4)], [pink, violet, dark]],
  coin: [[{ d: 'M48 24a24 24 0 1 1-.1 0z', w: 9, fill: true, z: 0, c: 0, thick: 12 }, line('M48 29a19 19 0 1 1-.1 0z', 7, 1, 3), line('M55 41c-3-4-14-4-14 1.500 0 7 14 4 14 11.500 0 6-12 6-15 1M48 34v4M48 59v4', 8, 1, 5)], [orange, dark]],
  padlock: [[{ d: 'M34 48V33a14 14 0 0 1 28 0v15', w: 9, z: -3, c: 1, thick: 9 }, block('M27 48h42v30H27z'), line('M48 60v8', 11, 2, 8)], [lime, cyan, dark]],
}
const ROWS = [
  ['note', 'Your notes, chats and projects', 'Kept in your browser'],
  ['calendar', 'Your plan and calendar', 'Saved to your account once you sign in'],
  ['plane', 'Messages, photos and file text', 'Sent to the AI when you press send'],
  ['microphone', 'Your voice', 'Sent only while you use the microphone'],
  ['padlock', 'Putting a site online, posting or emailing', 'Never done for you'],
  ['coin', 'Payment', 'There is nothing to buy'],
]

/** What Drift keeps and what it sends. Each object arrives in pieces, closes as its row rises, and spins when you point at the row. */
export default function WhereItGoes({ title, still, children }: { title: string; still: boolean; children: ReactNode }) {
  const list = useRef<HTMLDListElement>(null)
  useLayoutEffect(() => {
    const rows = [...list.current!.children] as HTMLElement[]
    const things = rows.map((row, i) => {
      const [pieces, shades] = THINGS[ROWS[i][0]], [bits, art] = row.querySelectorAll('g'), it = solid(art, pieces, 48, 48, 7)
      it.paint(shades)
      return { row, it, art, bits, shades: shades.slice(0, 2), spin: whirl(), place: glide(), chips: still ? null : sparks(bits, 9, .95), turns: 0, touch: () => {} }
    })
    const pose = (t: typeof things[number], p: number) => {
      const fast = Math.min(1, t.spin.speed / 900)
      t.it.draw(-62 + 94 * p + t.spin.angle, -20 - 10 * fast, 1 + 2.4 * (1 - p) + 1.3 * fast)
      t.art.setAttribute('transform', `translate(0 ${(-9 * fast).toFixed(2)}) scale(${(1 + .16 * fast).toFixed(4)})`)
    }
    if (still) { things.forEach(t => pose(t, 1)); return }
    const loop = onScroll((dt, high) => {
      const tops = things.map(t => t.row.getBoundingClientRect().top)
      let busy = false
      things.forEach((t, i) => {
        const to = span(tops[i] / high, 1, .5)
        if (tops[i] > high || tops[i] < -160) { t.place.jump(to); return }
        const turning = t.spin.step(dt)
        if (t.spin.turns > t.turns) t.chips!.fire(t.shades, 0, 0, 40)
        t.turns = t.spin.turns
        pose(t, t.place.to(to, dt))
        if (t.chips!.step(dt) || turning || !t.place.settled(to)) busy = true
      })
      return busy
    })
    for (const t of things) { t.touch = () => { if (!t.spin.spinning) { t.spin.spin(); loop.wake() } }; t.row.addEventListener('pointerenter', t.touch) }
    return () => { loop.stop(); things.forEach(t => { t.row.removeEventListener('pointerenter', t.touch); t.bits.replaceChildren() }) }
  }, [still])
  return <section id="promise" className="part where" tabIndex={-1} aria-labelledby="where-title">
    <h2 id="where-title">{title}</h2>
    <dl ref={list}>{ROWS.map(([, what, how]) => <div key={what}>
      <dt><svg viewBox="-48 -48 96 96" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round"><g /><g /></svg>{what}</dt><dd>{how}</dd>
    </div>)}</dl>
    {children}
  </section>
}
