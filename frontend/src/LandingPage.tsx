import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Hand, Menu, MessageCircle, Moon, Pause, Play, Plus, Sun, X, Ban } from 'lucide-react'
import TemplateStudio from './TemplateStudio'
import { Transit } from './Sky'
import DriftLogo from './DriftLogo'
import { useAuth } from './auth'
import type { AppView, Bot, BotId } from './types'
import { SHORT_ROLE } from './ui'
import BotAvatar from './BotAvatar'
import { useReducedMotion } from './HomeMotion'
import { useLandingMotion } from './landing/motion'
import PricePlay from './landing/PricePlay'
import Showcase from './landing/Showcase'
import './landing/landing.css'

interface Props {
  bots: Bot[]; light: boolean; onToggleTheme: () => void
  onStart: () => void
  onNavigate: (view: AppView) => void
}

const ASK: Record<string, string> = {
  finance_bot: 'Am I actually making money on each sale?', analyst_bot: 'What happens if I raise my price by 25 cents?',
  marketing_bot: 'Are my ads paying for themselves?', ops_bot: 'Do I need one more person on Saturdays?',
  risk_bot: 'How far can sales drop before I lose money?', supply_chain_bot: 'My supplier wants 8% more. What now?',
  cx_bot: 'Will my regulars mind a price rise?', cfo_bot: 'What should I fix first?',
}
const TRUST = [
  { icon: Check, title: 'Kept in your browser', points: ['Plans, notes and saved chats', 'Projects and saved websites', 'Template drafts, while the page is open'] },
  { icon: Hand, title: 'Sent when you ask the AI', points: ['Your message and business details', 'Photos, and the parts of files you ask about', 'Your voice, when you use the microphone'] },
  { icon: Ban, title: 'Never done without you', points: ['Putting a website online', 'Posting or emailing in your name', 'Charging you. There is nothing to buy'] },
]
const FAQ = [
  ['How does Start free work?', 'Describe a business or pick an example. Simple rules fill a template. A new request on the homepage starts fresh. Choose Continue conversation to edit the last draft. Try “Make it blue” or “Headline: Fresh every morning”.'],
  ['Where do my changes go?', 'Messages, drafts and undo history stay in this tab while you stay on this page. Up to 16 versions are available. Editing an earlier version replaces its later versions. Export before leaving or reloading.'],
  ['Does this put a site online?', 'No. Export HTML downloads a single file with its styles and illustrations. Open it in your browser to view it offline.'],
  ['Do I need an account?', 'No sign-in or payment is required for templates. Your business workspace is separate.'],
]
const PLACES = [['Websites', '#websites'], ['Advisors', '#advisors'], ['Numbers', '#numbers']]

/** A heading whose words rise into place one after another. It reads as ordinary text. */
const Words = ({ children }: { children: string }) => <>{children.split(' ').map((word, i) => <Fragment key={i}>{i > 0 && ' '}<span className="word"><span style={{ transitionDelay: `${i * 55}ms`, animationDelay: `${i * 70}ms` }}>{word}</span></span></Fragment>)}</>

export default function LandingPage({ bots, light, onToggleTheme, onStart, onNavigate }: Props) {
  const { user } = useAuth(), member = !!user?.verified
  const root = useRef<HTMLDivElement>(null), glide = useRef<HTMLElement>(null)
  const [paused, setPaused] = useState(false), [building, setBuilding] = useState(false), [menu, setMenu] = useState(false)
  const [selected, setSelected] = useState<BotId>('ops_bot')
  const reduced = useReducedMotion(), still = paused || reduced
  const onVisibility = useCallback((active: boolean) => setBuilding(active), [])
  useLandingMotion(root, still)

  useEffect(() => {
    const target = location.hash.slice(1)
    if (!['example', 'websites', 'advisors', 'numbers'].includes(target)) return
    const section = document.getElementById(target);
    (target === 'example' ? document.getElementById('site-request') : section)?.focus({ preventScroll: true })
    section?.scrollIntoView()
  }, [])
  function startFree() {
    setMenu(false)
    document.getElementById('main')?.scrollIntoView({ behavior: still ? 'instant' : 'smooth' })
    document.getElementById('site-request')?.focus({ preventScroll: true })
  }
  const open = (view: AppView) => { setMenu(false); onNavigate(view) }
  const begin = member ? onStart : startFree
  /** The soft highlight that slides between links. */
  const slide = (el: EventTarget) => {
    const link = (el as Element).closest<HTMLElement>('a,button'), bar = glide.current
    if (!link || !bar) return
    bar.style.setProperty('--x', `${link.offsetLeft}px`); bar.style.setProperty('--w', `${link.offsetWidth}px`)
    bar.dataset.on = 'true'
  }
  const rest = () => { if (glide.current) glide.current.dataset.on = 'false' }
  const bot = bots.find(b => b.bot_id === selected) ?? bots[0]
  const pages = <>
    {PLACES.map(([name, to]) => <a key={to} href={to} onClick={() => setMenu(false)}>{name}</a>)}
    <button type="button" onClick={() => open('how-it-works')}>Methodology</button>
    <button type="button" onClick={() => open('questions')}>Questions</button>
  </>

  return <div className="site" ref={root} data-still={still}>
    <a className="site-skip" href="#main">Skip to content</a>
    <i className="site-ring" data-on="hide" aria-hidden="true" />
    <header className="site-nav" onKeyDown={e => { if (menu && e.key === 'Escape') { setMenu(false); root.current?.querySelector<HTMLButtonElement>('.site-burger')?.focus() } }}>
      <i className="site-read" aria-hidden="true" />
      <div className="site-nav-in">
        <a className="site-logo" href="#main" aria-label="Drift home"><DriftLogo size={26} showWordmark={false} />Drift</a>
        <nav aria-label="Main navigation" className="site-links" ref={glide} onPointerOver={e => slide(e.target)} onPointerLeave={rest} onFocus={e => slide(e.target)} onBlur={rest}>{pages}</nav>
        <div className="site-acts">
          <button type="button" className="site-icon" aria-label={light ? 'Use dark mode' : 'Use light mode'} onClick={onToggleTheme}>{light ? <Moon size={18} /> : <Sun size={18} />}</button>
          {!member && <button type="button" className="site-in" onClick={() => open('signin')}>Sign in</button>}
          <button type="button" className="btn small" data-pull onClick={begin}>{member ? 'Workspace' : 'Start free'}</button>
          <button type="button" className="site-icon site-burger" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(v => !v)}>{menu ? <X size={21} /> : <Menu size={21} />}</button>
        </div>
      </div>
      {menu && <nav className="site-sheet" aria-label="Mobile navigation">{pages}{!member && <button type="button" onClick={() => open('signin')}>Sign in</button>}</nav>}
    </header>

    <main id="main" tabIndex={-1}>
      <section className="hero">
        <Transit light={light} paused={paused || building} reduced={reduced} />
        <div className="hero-in" data-clear>
          <div className="hero-bot"><BotAvatar bot={bots.find(b => b.bot_id === 'cfo_bot') ?? bots[0]} size={96} /></div>
          <h1><Words>What will you build?</Words></h1>
          <p className="hero-lead">Describe your business. Get a website you can edit, and eight advisors for the hard decisions.</p>
          <TemplateStudio onVisibility={onVisibility} onSignIn={member ? undefined : () => onNavigate('signin')} />
        </div>
        {!reduced && <button type="button" className="site-icon hero-pause" title={paused ? 'Resume motion' : 'Pause motion'} aria-label={paused ? 'Resume motion' : 'Pause motion'} onClick={() => setPaused(v => !v)}>{paused ? <Play size={16} /> : <Pause size={16} />}</button>}
      </section>

      <section id="websites" className="part" tabIndex={-1}>
        <div className="part-head" data-rise><h2><Words>Ask for a page. Then ask for changes.</Words></h2><p>Pick a business and try a change. This is the real builder, working on fictional examples.</p></div>
        <div data-rise><Showcase /></div>
      </section>

      <section id="advisors" className="part" tabIndex={-1}>
        <div className="part-head" data-rise><h2><Words>Eight advisors. One job each.</Words></h2><p>Ask a question and the one who knows it best answers.</p></div>
        <div className="team" data-rise>
          <div className="team-pick" role="group" aria-label="Choose an advisor">
            {bots.map(b => <button key={b.bot_id} type="button" aria-pressed={b.bot_id === selected} onClick={() => setSelected(b.bot_id)}><BotAvatar bot={b} size={64} /><span>{SHORT_ROLE[b.bot_id] ?? b.name}</span></button>)}
          </div>
          {bot && <div className="team-now" aria-live="polite" key={bot.bot_id}>
            <BotAvatar bot={bot} size={176} />
            <div><blockquote>“{ASK[bot.bot_id] ?? 'What should I do next?'}”</blockquote><h3>{bot.role}</h3><p>{bot.focus}</p>
              <button type="button" className="link" onClick={() => member ? onStart() : open('signin')}>{member ? 'Ask in your workspace' : 'Sign in to ask'} <ArrowRight size={16} /></button></div>
          </div>}
        </div>
      </section>

      <section id="numbers" className="part" tabIndex={-1}>
        <div className="part-head" data-rise><h2><Words>One cent can change your whole day.</Words></h2><p>Drag the price at our example café. Drift works out sales, staff and profit as you go.</p></div>
        <div data-rise><PricePlay /></div>
        <p className="part-note">A fictional café with $3,600 rent and $15 an hour wages. Figures are estimates. <button type="button" className="link" onClick={() => open('how-it-works')}>See how they are worked out <ArrowRight size={15} /></button></p>
      </section>

      <section className="part trust" aria-labelledby="trust-title">
        <div className="part-head" data-rise><h2 id="trust-title"><Words>You can see where everything goes.</Words></h2><p>If you sign in, your calendar is also saved to Drift so your other devices can show it. <a href="/privacy">Read the privacy policy</a></p></div>
        <div className="trust-in">{TRUST.map(({ icon: Icon, title, points }, i) => <div key={title} data-rise style={{ transitionDelay: `${i * 80}ms` }}><Icon size={22} aria-hidden /><h3>{title}</h3><ul>{points.map(p => <li key={p}>{p}</li>)}</ul></div>)}</div>
      </section>

      <section className="part faq">
        <div data-rise><h2><Words>Common questions</Words></h2><button type="button" className="link" onClick={() => open('questions')}>All questions <ArrowRight size={16} /></button></div>
        <div data-rise>{FAQ.map(([q, a]) => <details key={q} name="faq"><summary>{q}<Plus size={18} aria-hidden /></summary><p>{a}</p></details>)}</div>
      </section>

      <section className="last">
        <Transit light={light} paused={paused || building} reduced={reduced} />
        <div className="last-in" data-clear data-rise><h2><Words>Start with one sentence.</Words></h2><p>No account and no payment. Keep the file when you like it.</p><button type="button" className="btn" data-pull onClick={begin}>{member ? 'Open your workspace' : 'Start free'} <ArrowRight size={17} /></button></div>
      </section>
    </main>

    <footer className="foot">
      <div className="foot-in">
        <div><span className="site-logo"><DriftLogo size={26} showWordmark={false} />Drift</span><p>Websites and business planning for small businesses.</p></div>
        <nav aria-label="Product"><h2>Product</h2>{PLACES.map(([name, to]) => <a key={to} href={to}>{name}</a>)}</nav>
        <nav aria-label="Learn"><h2>Learn</h2><button type="button" onClick={() => open('how-it-works')}>How it works</button><button type="button" onClick={() => open('questions')}>Common questions</button></nav>
        <nav aria-label="Legal"><h2>Legal</h2><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
      </div>
      <p className="foot-word" aria-hidden="true">Drift</p>
      <p className="foot-small">Logos shown on this page belong to their owners and do not mean a partnership.</p>
    </footer>
    <button type="button" className="site-float" onClick={begin}><MessageCircle size={20} aria-hidden />{member ? 'Workspace' : 'Start free'}</button>
  </div>
}
