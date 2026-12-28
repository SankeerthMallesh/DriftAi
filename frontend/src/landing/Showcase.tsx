import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Check } from 'lucide-react'
import DriftLogo from '../DriftLogo'
import { initialCopy, siteHTML, templates, type Shade } from '../siteTemplates'

const KIND = ['Coffee shop', 'Ceramics', 'Photography']
const ASKS: [string, Shade][] = [['As designed', 'original'], ['Make it dark', 'dark'], ['Make it blue', 'blue'], ['Make it pink', 'pink']]
const WIDE = 1180

/** The website builder, running for real on its own templates. */
export default function Showcase() {
  const [pick, setPick] = useState(0), [ask, setAsk] = useState(0)
  const view = useRef<HTMLDivElement>(null), page = useRef<HTMLIFrameElement>(null)
  const site = templates[pick]
  const html = useMemo(() => siteHTML(site.id, initialCopy(site.id), ASKS[ask][1]), [site, ask])
  useEffect(() => {
    const box = view.current!
    const fit = () => {
      const scale = Math.max(.42, box.clientWidth / WIDE), wide = box.clientWidth / scale
      box.style.setProperty('--fit', String(scale)); box.style.setProperty('--wide', `${wide}px`)
      // The site glides inside the window as the page scrolls past it.
      box.style.setProperty('--slide', `${Math.max(0, 1900 * scale - box.clientHeight)}px`)
    }
    const size = new ResizeObserver(fit); size.observe(box); fit()
    return () => size.disconnect()
  }, [])
  const start = () => document.querySelectorAll<HTMLButtonElement>('#example .talk-prompts button')[pick]?.click()
  return <div className="show" data-drift>
    <div className="show-chat">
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
      <button type="button" className="btn" onClick={start}>Start from this page</button>
    </div>
    <div className="show-window">
      <div className="show-bar"><i /><i /><i /><span>{site.name}</span></div>
      <div className="show-view" ref={view}><iframe ref={page} key={site.id + ask} title={`Example website: ${site.name}`} srcDoc={html} sandbox="" tabIndex={-1} loading="lazy" /></div>
    </div>
  </div>
}
