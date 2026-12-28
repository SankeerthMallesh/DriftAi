import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Socials } from './brands'
import { Words } from './motion/parts'

type Props = { onBuild: () => void; onChat: () => void; onDashboard: () => void }
const PLACES = [
  { id: 'build', title: 'Build the page.', text: 'Write one line about your business. Change the words, the colors and the logo, then download it as one file.', go: 'Start a page', alt: 'The website builder with a bakery page open beside the chat' },
  { id: 'ask', title: 'Ask the hard question.', text: 'Prices, shifts, suppliers, a bad review. Eight advisors, each with one job.', go: 'Open business chat', alt: 'Business chat with an answer about bringing customers back' },
  { id: 'check', title: 'See what needs fixing.', text: 'The dashboard reads the site you saved and lists what is missing, section by section.', go: 'Open the dashboard', alt: 'The dashboard showing checks for a bakery website' },
] as const

/** The three places to work, each with a picture of the real screen. */
export default function OrbitJourney({ onBuild, onChat, onDashboard }: Props) {
  const [on, setOn] = useState(0), go = [onBuild, onChat, onDashboard]
  return <section className="places" aria-labelledby="places-title">
    <h2 id="places-title" className="sr-only">What you can do with Drift</h2>
    <div className="places-grid">
      <ol className="places-list">{PLACES.map((p, i) => <li key={p.id} data-on={i === on || undefined} onPointerEnter={e => { if (e.pointerType === 'mouse') setOn(i) }} onFocus={() => setOn(i)}>
        <h3><Words>{p.title}</Words></h3><p>{p.text}</p><button type="button" onClick={go[i]}>{p.go} <ArrowRight size={16} aria-hidden /></button>
        <img className="places-inline" src={`/look/${p.id}.webp`} alt={p.alt} width={1280} height={800} loading="lazy" decoding="async" />
      </li>)}</ol>
      <figure className="places-stage" aria-hidden="true">{PLACES.map((p, i) => <img key={p.id} data-on={i === on || undefined} src={`/look/${p.id}.webp`} alt="" width={1280} height={800} loading="lazy" decoding="async" />)}<figcaption>Example business</figcaption></figure>
    </div>
    <div className="places-more"><p>Follow Drift</p>
      <Socials /></div>
  </section>
}
