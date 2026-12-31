import { useEffect, useRef, type CSSProperties } from 'react'
import { sceneModel, solidModel } from '../intelligence/site/solids'

/** What the camera passes: the words someone might type, the object, its colours (three, dark, light) and the room's. */
const SHOTS = [
  { say: 'A coffee shop with a short menu', model: sceneModel('coffee'), ink: ['#d2562a', '#3b1a10', '#fff4e2', '#2a130c', '#fffaf2'], back: '#ffb978', on: '#35140a' },
  { say: 'A bike repair shop with clear prices', model: solidModel('bike'), ink: ['#3f8cff', '#1c4fd0', '#ff7a4d', '#16181f', '#ffffff'], back: '#ffd95e', on: '#2b2000' },
  { say: 'A dog walker for busy families', model: solidModel('dog'), ink: ['#f39a4c', '#a9501d', '#e23f3f', '#221510', '#fffaf4'], back: '#94e2bd', on: '#06301f' },
  { say: 'A photographer who works from home', model: solidModel('camera'), ink: ['#ff8fb4', '#c22d63', '#ffe1b0', '#23121c', '#ffffff'], back: '#b3d8ff', on: '#0b2342' },
  { say: 'A bakery famous for one cake', model: solidModel('cake'), ink: ['#ffd2df', '#e4487c', '#c4f0dc', '#4a1526', '#fffaf5'], back: '#d2c0ff', on: '#23104c' },
]
const END = '#17131f'

/**
 * The homepage's film: one camera goes round a ring of real 3D objects as the page scrolls, stopping at five
 * kinds of business. With motion off, or without 3D, the same words are a plain list.
 */
export default function Film({ title, still, onUse, onStart }: { title: string; still: boolean; onUse: (idea: string) => void; onStart: () => void }) {
  const root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (still) return
    const section = root.current!, can = canvas.current!
    let stop: (() => void) | undefined, gone = false
    // The camera and its lens load when the film is about to be needed, not with the page.
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      near.disconnect()
      const idle = new Promise<void>(go => { if ('requestIdleCallback' in window) window.requestIdleCallback(() => go(), { timeout: 1500 }); else setTimeout(go, 300) })
      idle.then(() => Promise.all([import('../../solids/core.js'), import('../../solids/film.js')])).then(([{ core }, { film, play }]) => {
        if (gone) return
        const gl = can.getContext('webgl2', { antialias: false, alpha: false }), kit = gl && core(gl)
        if (!gl || !kit) return
        const plain = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        const reel = film(gl, kit, SHOTS.map(s => ({ model: s.model, ink: s.ink.map(kit.rgb), back: plain(s.back) })), plain(END))
        // Too slow a device for a moving scene keeps the list.
        if (!reel) return
        section.dataset.live = 'true'
        // A phone short of memory can take the 3D away. Then the list comes back.
        can.addEventListener('webglcontextlost', () => { stop?.(); stop = undefined; delete section.dataset.live }, { once: true })
        stop = play(section, pin.current!, [...section.querySelectorAll<HTMLElement>('.film-cap')], reel.stops, (p, w, h) => {
          if (can.width !== w || can.height !== h) { can.width = w; can.height = h }
          reel.draw(p, w, h)
        })
      }, () => {})
    }, { rootMargin: '100%' })
    near.observe(section)
    return () => { gone = true; near.disconnect(); stop?.(); delete section.dataset.live }
  }, [still])
  return <section className="film" ref={root} aria-labelledby="film-title" data-still={still}>
    <div className="film-pin" ref={pin} style={{ '--n': SHOTS.length + 1 } as CSSProperties}>
      <canvas ref={canvas} aria-hidden="true" />
      {SHOTS.map(s => <div key={s.say} className="film-cap" style={{ '--on': s.on, '--back': s.back } as CSSProperties}>
        <p>{s.say}</p><button type="button" className="film-use" onClick={() => onUse(`${s.say}.`)}>Start with this</button>
      </div>)}
      <div className="film-cap film-end" style={{ '--on': '#fff', '--back': END } as CSSProperties}><h2 id="film-title">{title}</h2><button type="button" className="film-use" onClick={onStart}>Start for free</button></div>
    </div>
  </section>
}
