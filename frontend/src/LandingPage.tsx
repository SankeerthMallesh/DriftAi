import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Menu, MessageCircle, Palette, Plus, X } from 'lucide-react'
import AdvisorChat from './AdvisorChat'
import { TeamStudio } from './Appearance'
import { ShareDrift, Socials } from './brands'
import { heroAdvisor, pickAdvisor, rememberAdvisor } from './heroAdvisor'
import type { ChatTarget } from './intelligence/chat/contract.ts'
import { ContactDock } from './motion/parts'
import SettingsMenu from './SettingsMenu'
import TemplateStudio from './TemplateStudio'
import { Transit } from './landing/Branches'
import DriftLogo from './DriftLogo'
import { useAuth } from './auth'
import type { AppView, Bot, BotId } from './types'
import { SHORT_ROLE } from './ui'
import BotAvatar, { useTeamLooks } from './BotAvatar'
import { useReducedMotion } from './HomeMotion'
import { useLandingMotion } from './landing/motion'
import PricePlay from './landing/PricePlay'
import Showcase from './landing/Showcase'
import './landing/landing.css'
import './landing/live-parts.css'

interface Props {
  bots: Bot[]; light: boolean; onToggleTheme: () => void
  onStart: () => void
  onNavigate: (view: AppView) => void
  active?: boolean
  /** Whose chats and settings to use. Left out for guests. */
  scope?: string
}

const ASK: Record<string, string> = {
  finance_bot: 'Am I actually making money on each sale?', analyst_bot: 'What happens if I raise my price by 25 cents?',
  marketing_bot: 'Are my ads paying for themselves?', ops_bot: 'Do I need one more person on Saturdays?',
  risk_bot: 'How far can sales drop before I lose money?', supply_chain_bot: 'My supplier wants 8% more. What now?',
  cx_bot: 'Will my regulars mind a price rise?', cfo_bot: 'What should I fix first?',
}
/** Each advisor's section takes a paler shade of their own colour, with ink from the same hue. */
const FIELD: Record<string, [field: string, ink: string]> = {
  finance_bot: ['#d3f58f', '#1d2f05'], analyst_bot: ['#ffe07d', '#392500'], marketing_bot: ['#e5c6ff', '#33094f'], ops_bot: ['#aacdff', '#071f4d'],
  risk_bot: ['#ffc49c', '#451602'], supply_chain_bot: ['#cbd8ea', '#14202f'], cx_bot: ['#ffc4d9', '#4b0a27'], cfo_bot: ['#a2ebff', '#00303f'],
}
const WHERE = [
  ['Your notes, chats and projects', 'Kept in your browser'],
  ['Your plan and calendar', 'Saved to your account once you sign in'],
  ['Messages, photos and file text', 'Sent to the AI when you press send'],
  ['Your voice', 'Sent only while you use the microphone'],
  ['Putting a site online, posting or emailing', 'Never done for you'],
  ['Payment', 'There is nothing to buy'],
]
const FAQ = [
  ['How do I start a website?', 'Enter your idea to open Website Builder. You can write the page yourself. AI replies require an available model and your choice to send the brief.'],
  ['Where do my changes go?', 'After previewing a manual site, choose Save in this browser to keep up to 16 versions. Restore it here before starting another chat. Guest saves are shared in this browser profile. Chat, unfinished forms and AI drafts stay in the tab. Export a copy before leaving.'],
  ['Does this put a site online?', 'No. Export HTML downloads a single file with its styles and illustrations. Open it in your browser to view it offline.'],
  ['Do I need an account?', 'You can draft and export a page without signing in. A saved business workspace requires a verified session.'],
]
const PLACES = [['Websites', '#websites'], ['Numbers', '#numbers'], ['Advisors', '#advisors']]
const TARGETS = ['example', 'websites', 'advisors', 'numbers', 'promise']

/** The opening headline: its words rise into place one after another. It reads as ordinary text. */
const Words = ({ children }: { children: string }) => <>{children.split(' ').map((word, i) => <Fragment key={i}>{i > 0 && ' '}<span className="word"><span style={{ animationDelay: `${i * 60}ms` }}>{word}</span></span></Fragment>)}</>

export default function LandingPage({ bots, light, onToggleTheme, onStart, onNavigate, scope, active = true }: Props) {
  const { user, restoreError, retrySession } = useAuth(), member = !!user?.verified
  const offline = import.meta.env.VITE_OFFLINE_MODE === 'true' && !!restoreError
  const { looks, nameOf } = useTeamLooks()
  const root = useRef<HTMLDivElement>(null), glide = useRef<HTMLElement>(null)
  const [paused, setPaused] = useState(false), [building, setBuilding] = useState(false), [menu, setMenu] = useState(false)
  // A different advisor opens the section on each visit.
  const [host, setHost] = useState(() => heroAdvisor(bots).bot_id), [selected, setSelected] = useState<BotId>(host), [quiet, setQuiet] = useState(false)
  useEffect(() => {
    rememberAdvisor(host)
    // A browser can restore the page without mounting it again.
    const show = (e: PageTransitionEvent) => { if (e.persisted) { const next = pickAdvisor(bots, host).bot_id; setHost(next); setSelected(next) } }
    window.addEventListener('pageshow', show)
    return () => window.removeEventListener('pageshow', show)
  }, [host, bots])
  const [chatting, setChatting] = useState<ChatTarget | null>(null), [editing, setEditing] = useState<BotId | null>(null)
  const openTeam = (id: ChatTarget) => { setMenu(false); setChatting(id) }
  const resumeBuilder = useRef<null | (() => void)>(null)
  /** An example's own words, put in the message box for the visitor to change or send. */
  const [idea, setIdea] = useState<{ text: string } | null>(null)
  const reduceMotion = useReducedMotion(), still = paused || reduceMotion || !active, busy = building || chatting !== null || !active
  const onVisibility = useCallback((active: boolean) => setBuilding(active), [])
  useLandingMotion(root, still)

  useEffect(() => {
    const target = location.hash.slice(1)
    if (!TARGETS.includes(target)) return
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
  /** The soft highlight that slides between links. The keyboard has its own focus ring, so this follows the pointer only. */
  const slide = (el: EventTarget) => {
    const link = (el as Element).closest<HTMLElement>('a,button'), bar = glide.current, light = bar?.querySelector('i')
    if (!link || !bar || !light) return
    light.style.clipPath = `inset(0 ${bar.clientWidth - link.offsetLeft - link.offsetWidth}px 0 ${link.offsetLeft}px round 99px)`
    bar.dataset.on = 'true'
  }
  const rest = () => { if (glide.current) glide.current.dataset.on = 'false' }
  const bot = bots.find(b => b.bot_id === selected) ?? bots[0]
  const pages = <>
    {PLACES.map(([name, to]) => <a key={to} href={to} onClick={() => setMenu(false)}>{name}</a>)}
    <button type="button" onClick={() => open('skills')}>Skills</button>
    <button type="button" onClick={() => open('dashboard')}>Dashboard</button>
    <button type="button" onClick={() => open('questions')}>Questions</button>
  </>
  // An advisor whose colour was changed takes the section along.
  const hue = bot ? looks[bot.bot_id]?.hue ?? null : null
  const [field, ink] = hue === null ? FIELD[bot?.bot_id] ?? [] : [`hsl(${hue} 88% 80%)`, `hsl(${hue} 80% 13%)`]

  return <div className="site" ref={root} data-still={still}>
    <a className="site-skip" href="#main">Skip to content</a>
    <i className="site-ring" aria-hidden="true" />
    <header className="site-nav" onKeyDown={e => { if (menu && e.key === 'Escape') { setMenu(false); root.current?.querySelector<HTMLButtonElement>('.site-burger')?.focus() } }}>
      <i className="site-read" aria-hidden="true" />
      <div className="site-nav-in">
        <a className="site-logo" href="#main" aria-label="Drift home"><DriftLogo size={26} showWordmark={false} />Drift</a>
        <nav aria-label="Main navigation" className="site-links" ref={glide} onPointerOver={e => slide(e.target)} onPointerLeave={rest}><i className="site-glide" aria-hidden="true" />{pages}</nav>
        <div className="site-acts">
          <SettingsMenu light={light} onToggleTheme={onToggleTheme} bots={bots} onCustomize={setEditing} onConnections={() => open('connections')} motion={reduceMotion ? undefined : { on: !paused, set: on => setPaused(!on) }} />
          {!member && !offline && <button type="button" className="site-in" onClick={() => open('signin')}>Sign in</button>}
          <button type="button" className="team-link site-in" aria-haspopup="dialog" onClick={() => openTeam('auto')}><MessageCircle size={16} aria-hidden /> Try chat</button>
          <button type="button" className="btn small" data-pull onClick={begin}>{member ? 'Workspace' : 'Start free'}</button>
          <button type="button" className="site-icon site-burger" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(v => !v)}>{menu ? <X size={21} /> : <Menu size={21} />}</button>
        </div>
      </div>
      {menu && <nav className="site-sheet" aria-label="Mobile navigation">{pages}<button type="button" aria-haspopup="dialog" onClick={() => openTeam('auto')}>Try chat</button>{!member && !offline && <button type="button" onClick={() => open('signin')}>Sign in</button>}</nav>}
    </header>

    <main id="main" tabIndex={-1}>
      <section className="hero">
        <Transit light={light} paused={paused || busy} reduced={reduceMotion} />
        <div className="hero-in" data-clear>
          <h1><Words>What will you build?</Words></h1>
          <p className="hero-lead">Describe your business. Get a website you can edit, and eight advisors for the hard decisions.</p>
          {/* Pressing a character opens a chat with them. The keyboard has Try chat and the advisors section, so it skips these. */}
          <div className="cast" aria-hidden="true">{bots.map((b, i) => <span key={b.bot_id} title={`Talk to ${nameOf(b.bot_id)}`} onClick={() => openTeam(b.bot_id)} style={{ animationDelay: `${Math.round(260 + Math.abs(i - 3.5) ** .7 * 70)}ms` }}><BotAvatar bot={b} size={200} /></span>)}</div>
          <TemplateStudio bots={bots} onBusiness={openTeam} resumeBuilder={resumeBuilder} idea={idea} onVisibility={onVisibility} onSignIn={member ? undefined : () => onNavigate('signin')} paused={still || busy} />
          {offline && <p className="preview-offline" role="status">Local preview · Sign-in unavailable <button type="button" onClick={retrySession}>Retry</button></p>}
        </div>
      </section>

      <Showcase title="Ask for a page. Then ask for changes." onUse={text => { setIdea({ text }); startFree() }} />

      <section id="numbers" className="numbers" tabIndex={-1}>
        <PricePlay title="One cent can change your whole day.">
          <p className="part-note">A fictional café with $3,600 rent and $15 an hour wages. Figures are estimates. <button type="button" className="link" onClick={() => open('how-it-works')}>See how they are worked out <ArrowRight size={15} /></button></p>
        </PricePlay>
      </section>

      {bot && <section id="advisors" className="sheet team" data-quiet={quiet} tabIndex={-1} style={{ '--field': field, '--on': ink } as CSSProperties}>
        <div className="sheet-in">
          <h2>Eight advisors. One job each.</h2>
          <div className="team-pick" role="group" aria-label="Choose an advisor">
            {bots.map(b => <button key={b.bot_id} type="button" aria-pressed={b.bot_id === bot.bot_id} onClick={e => { setQuiet(e.detail === 0); setSelected(b.bot_id) }}><BotAvatar bot={b} size={56} /><span>{SHORT_ROLE[b.bot_id] ?? b.name}</span></button>)}
          </div>
          <div className="team-now" aria-live="polite" key={bot.bot_id}>
            <blockquote>“{ASK[bot.bot_id] ?? 'What should I do next?'}”</blockquote>
            <h3>{nameOf(bot.bot_id)} · {bot.role}</h3><p>{bot.focus}</p>
            <div className="team-acts">
              <button type="button" className="btn" data-pull aria-haspopup="dialog" onClick={() => openTeam(bot.bot_id)}>Talk to {nameOf(bot.bot_id)} <ArrowRight size={17} /></button>
              <button type="button" className="link" aria-haspopup="dialog" onClick={() => setEditing(bot.bot_id)}><Palette size={17} aria-hidden /> Change the look</button>
            </div>
          </div>
          <div className="team-star" key={bot.bot_id + 'star'} aria-hidden="true"><BotAvatar bot={bot} size={560} /></div>
        </div>
      </section>}

      <section id="promise" className="part where" tabIndex={-1} aria-labelledby="where-title">
        <h2 id="where-title">You can see where everything goes.</h2>
        <dl>{WHERE.map(([what, how]) => <div key={what}><dt>{what}</dt><dd>{how}</dd></div>)}</dl>
        <p className="part-note"><a href="/privacy">Read the privacy policy</a> <button type="button" className="link" onClick={() => open('how-it-works')}>How Drift works <ArrowRight size={15} /></button></p>
      </section>

      <section className="part faq">
        <div><h2>Common questions</h2><button type="button" className="link" onClick={() => open('questions')}>All questions <ArrowRight size={16} /></button></div>
        <div>{FAQ.map(([q, a]) => <details key={q} name="faq"><summary>{q}<Plus size={18} aria-hidden /></summary><p>{a}</p></details>)}</div>
      </section>

      <section className="last">
        {/* Starts further down the list, so together the two networks show every brand, even on a small phone. */}
        <Transit light={light} paused={paused || busy} reduced={reduceMotion} from={36} />
        <div className="last-in" data-clear><h2>Start with one sentence.</h2><p>No account and no payment. Keep the file when you like it.</p><button type="button" className="btn" data-pull onClick={begin}>{member ? 'Open your workspace' : 'Start free'} <ArrowRight size={17} /></button></div>
      </section>
    </main>

    <footer className="foot">
      <div className="foot-in">
        <div><span className="site-logo"><DriftLogo size={26} showWordmark={false} />Drift</span><p>Websites and business planning for small businesses.</p><div className="foot-share"><ShareDrift /><Socials /></div></div>
        <nav aria-label="Product"><h2>Product</h2>{PLACES.map(([name, to]) => <a key={to} href={to}>{name}</a>)}<button type="button" onClick={() => open('dashboard')}>Dashboard</button><button type="button" onClick={() => open('skills')}>Skills</button><button type="button" onClick={() => open('connections')}>Connections</button></nav>
        <nav aria-label="Learn"><h2>Learn</h2><button type="button" onClick={() => open('how-it-works')}>How it works</button><button type="button" onClick={() => open('questions')}>Common questions</button></nav>
        <nav aria-label="Legal"><h2>Legal</h2><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
      </div>
      <p className="foot-word" aria-hidden="true">Drift</p>
      <p className="foot-small">Logos shown on this page belong to their owners and do not mean a partnership.</p>
    </footer>
    <ContactDock onChat={() => openTeam('auto')} onQuestions={() => open('questions')} />
    <AdvisorChat bots={bots} scope={scope} onSignIn={member ? undefined : () => onNavigate('signin')} target={chatting} select={setChatting} onCustomize={setEditing} onWebsite={() => requestAnimationFrame(() => { if (resumeBuilder.current) resumeBuilder.current(); else startFree() })} />
    {editing && <TeamStudio bots={bots} start={editing} onClose={() => setEditing(null)} />}
  </div>
}
