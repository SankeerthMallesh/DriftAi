import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowUp, Check } from 'lucide-react'
import DriftLogo from '../DriftLogo'
import { colors, initialCopy, templates, type Shade } from '../siteData'

const KIND = ['Coffee shop', 'Ceramics', 'Photography']
const ASKS: [string, Shade][] = [['As designed', 'original'], ['Make it dark', 'dark'], ['Make it blue', 'blue'], ['Make it pink', 'pink']]
const WIDE = 1180

/** The website builder, running for real on its own templates. The section wears the site's colours. */
export default function Showcase({ title, onUse }: { title: string; onUse: (idea: string) => void }) {
  const [pick, setPick] = useState(0), [ask, setAsk] = useState(0)
  const view = useRef<HTMLDivElement>(null), slide = useRef<HTMLDivElement>(null)
  const site = templates[pick]
  const shade = ASKS[ask][1], palette = shade === 'original' ? site.palette : colors[shade]
  // The pages carry their own fonts and drawings, so they load after the homepage's words.
  const [draw, setDraw] = useState<typeof import('../siteTemplates').siteHTML>()
  useEffect(() => {
    let here = true
    import('../siteTemplates').then(m => { if (here) setDraw(() => m.siteHTML) }, () => {})
    return () => { here = false }
  }, [])
  const html = useMemo(() => draw?.(site.id, initialCopy(site.id), shade, false, undefined, false), [draw, site, shade])
  useEffect(() => {
    const box = view.current!
    const fit = () => {
      const scale = Math.max(.42, box.clientWidth / WIDE), wide = box.clientWidth / scale
      box.style.setProperty('--fit', String(scale)); box.style.setProperty('--wide', `${wide}px`)
      // The site glides inside the window as the page scrolls past it.
      if (slide.current) slide.current.dataset.far = String(Math.max(0, (wide < 1000 ? 1400 : 1560) * scale - box.clientHeight))
    }
    const size = new ResizeObserver(fit); size.observe(box); fit()
    return () => size.disconnect()
  }, [])
  return <section id="websites" className="sheet show" tabIndex={-1} style={{ '--field': palette[3], '--on': shade === 'dark' ? '#f7f5ff' : palette[1] } as CSSProperties}>
    <div className="sheet-in">
    <div className="show-chat">
      <h2>{title}</h2>
      <div className="show-tabs" role="group" aria-label="Example business">
        {KIND.map((k, i) => <button key={k} type="button" aria-pressed={pick === i} onClick={() => { setPick(i); setAsk(0) }}>{k}</button>)}
      </div>
      <div className="show-talk">
        <p className="show-you">{site.prompt}</p>
        <p className="show-drift"><DriftLogo size={20} showWordmark={false} /><span>{ask ? `Done. ${site.name} has new colors.` : `Here is a first page for ${site.name}. Ask for a change, or edit any words yourself.`}</span></p>
      </div>
      <div className="show-asks" role="group" aria-label="Ask for a change">
        {ASKS.map(([label], i) => <button key={label} type="button" aria-pressed={ask === i} onClick={() => setAsk(i)}>{ask === i ? <Check size={15} /> : <ArrowUp size={15} />}{label}</button>)}
      </div>
      <button type="button" className="btn" onClick={() => onUse(site.prompt)}>Start with this idea</button>
    </div>
    <div className="show-stage"><div className="show-window">
      <div className="show-bar"><i /><i /><i /><span>{site.name}</span></div>
      <div className="show-view" ref={view}><div className="show-slide" ref={slide}>{html && <iframe key={site.id + ask} title={`Example website: ${site.name}, a fictional business`} srcDoc={html} sandbox="allow-scripts" tabIndex={-1} loading="lazy" />}</div></div>
    </div></div>
    </div>
  </section>
}
