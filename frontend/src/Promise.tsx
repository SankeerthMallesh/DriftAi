import { ArrowRight, Ban, Check, Hand } from 'lucide-react'
import { Words } from './motion/parts'

/** What Drift does by itself, what waits for a yes, and what it has no way to do. Every line is checked against the code. */
const LEDGER = [
  { icon: Check, title: 'On its own', lines: ['Keeps your chats and drafts in this browser', 'Checks your page for missing parts', 'Works out your numbers with plain arithmetic, not AI'] },
  { icon: Hand, title: 'After you say yes', lines: ['Sends a message or a website idea to an AI', 'Sends a photo you picked', 'Turns on the microphone'] },
  { icon: Ban, title: 'Not possible here', lines: ['Putting a site online for you', 'Posting or emailing in your name', 'Charging you. There is nothing to buy'] },
]
export default function OurPromise({ onMethod }: { onMethod: () => void }) {
  return <section id="promise" tabIndex={-1} className="home-section home-promise" aria-labelledby="promise-title">
    <div className="promise-top"><h2 id="promise-title"><Words>Nothing is sent until you say so.</Words></h2><button type="button" onClick={onMethod}>How Drift works <ArrowRight size={16} aria-hidden /></button></div>
    <div className="promise-ledger">{LEDGER.map(({ icon: Icon, title, lines }) => <div key={title}><h3><Icon size={19} aria-hidden />{title}</h3><ul>{lines.map(l => <li key={l}>{l}</li>)}</ul></div>)}</div>
  </section>
}
