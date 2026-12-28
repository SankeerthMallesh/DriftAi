import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowUp, Check } from 'lucide-react'
import DriftLogo from '../DriftLogo'
import { colors, initialCopy, siteHTML, templates, type Shade } from '../siteTemplates'

const KIND = ['Coffee shop', 'Ceramics', 'Photography']
const ASKS: [string, Shade][] = [['As designed', 'original'], ['Make it dark', 'dark'], ['Make it blue', 'blue'], ['Make it pink', 'pink']]
const WIDE = 1180

/** The website builder, running for real on its own templates. The section wears the site's colours. */
export default function Showcase({ title }: { title: string }) {
  const [pick, setPick] = useState(0), [ask, setAsk] = useState(0)
  const view = useRef<HTMLDivElement>(null), slide = useRef<HTMLDivElement>(null)
  const site = templates[pick]
  const shade = ASKS[ask][1], palette = shade === 'original' ? site.palette : colors[shade]
  const html = useMemo(() => siteHTML(site.id, initialCopy(site.id), ASKS[ask][1]), [site, ask])
  useEffect(() => {
    const box = view.current!
    const fit = () => {
      // While another page opens, this one is put away for a moment and has no size.
      if (!slide.current || !box.clientWidth) return
      const scale = Math.max(.42, box.clientWidth / WIDE), wide = box.clientWidth / scale
      box.style.setProperty('--fit', String(scale)); box.style.setProperty('--wide', `${wide}px`)
      // The site glides inside the window as the page scrolls past it.
      slide.current.dataset.far = String(Math.max(0, (wide < 1000 ? 1025 : 1215) * scale - box.clientHeight))
    }
    const size = new ResizeObserver(fit); size.observe(box); fit()
    return () => size.disconnect()
  }, [])
  /** Puts the example's words in the website box, as if typed. Nothing is sent until the person sends it. */
  const start = () => {
    const box = document.getElementById('site-request') as HTMLTextAreaElement | null
    if (!box) return
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, site.prompt)
    box.dispatchEvent(new Event('input', { bubbles: true }))
    box.focus({ preventScroll: true })
    box.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' })
  }
  return <section id="websites" className="sheet show" tabIndex={-1} style={{ '--field': palette[3], '--on': shade === 'dark' ? '#f7f5ff' : palette[1] } as CSSProperties}>
    <div className="sheet-in">
    <div className="show-chat">
      <h2>{title}</h2>
      <div className="show-tabs" role="group" aria-label="Example business">
        {KIND.map((k, i) => <button key={k} type="button" aria-pressed={pick === i} onClick={() => { setPick(i); setAsk(0) }}>{k}</button>)}
      </div>
      <div className="show-talk">
        <p className="show-you">{site.prompt}</p>
        <p className="show-drift"><DriftLogo size={20} showWordmark={false} /><span>{ask ? `Done. ${site.name} has new colors.` : `Here is a first page for ${site.name}. Change anything by asking.`}</span></p>
      </div>
      <div className="show-asks" role="group" aria-label="Ask for a change">
        {ASKS.map(([label], i) => <button key={label} type="button" aria-pressed={ask === i} onClick={() => setAsk(i)}>{ask === i ? <Check size={15} /> : <ArrowUp size={15} />}{label}</button>)}
      </div>
      <button type="button" className="btn" onClick={start}>Start with this idea</button>
    </div>
    <div className="show-stage"><div className="show-window">
      <div className="show-bar"><i /><i /><i /><span>{site.name}</span></div>
      <div className="show-view" ref={view}><div className="show-slide" ref={slide}><iframe key={site.id + ask} title={`Example website: ${site.name}, a fictional business`} srcDoc={html} sandbox="" tabIndex={-1} loading="lazy" /></div></div>
    </div></div>
    </div>
  </section>
}
