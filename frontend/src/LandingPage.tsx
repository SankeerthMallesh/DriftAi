import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Menu, Moon, RotateCcw, Sun, X } from 'lucide-react'
import TemplateStudio from './TemplateStudio'
import Flight from './Flight'
import {useProgress} from './Progress'
import { Transit } from './Sky'
import { Pause, Play } from 'lucide-react'
import DriftLogo from './DriftLogo'
import { useAuth } from './auth'
import type { AppView, Bot, BotId } from './types'

import { SHORT_ROLE } from './ui'
import BotAvatar from './BotAvatar'
import './landing-v3.css'
import './studio.css'
import './tour.css'
import './prism.css'
import { useReducedMotion } from './HomeMotion'

interface Props {
  bots: Bot[]; light: boolean; onToggleTheme: () => void
  onStart: () => void
  onNavigate: (view: AppView) => void
}

export default function LandingPage({ bots, light, onToggleTheme, onStart, onNavigate }: Props) {
  const { user } = useAuth()
  const root = useRef<HTMLDivElement>(null)
  const [paused,setPaused]=useState(false)
  const [flight, setFlight] = useState<number | null>(0)
  const stopFlight = useCallback(() => setFlight(null), [])
  const reduceMotion = useReducedMotion()
  const [inStudio,setInStudio]=useState(false)
  const studioVisibility=useCallback((active:boolean)=>{
    setInStudio(active)
    if(active)stopFlight()
  },[stopFlight])

  useProgress(root,reduceMotion||paused)
  const [menu, setMenu] = useState(false)
  useEffect(()=>{
    const target=location.hash.slice(1)
    if(target==='example'||target==='advisors'){
      const section=document.getElementById(target)
      const focus=target==='example'?document.getElementById('site-request'):section
      focus?.focus({preventScroll:true})
      section?.scrollIntoView()
    }
  },[])
  function startFree(){
    setMenu(false)
    document.getElementById('example')?.scrollIntoView({behavior:reduceMotion?'instant':'smooth'})
    document.getElementById('site-request')?.focus({preventScroll:true})
  }

  const [selected,setSelected] = useState<BotId>('finance_bot')
  const specialist = bots.find(b=>b.bot_id===selected) ?? bots[0]
  const study=new URLSearchParams(location.search).get('layout')==='studio' || document.documentElement.dataset.layout==='studio'
  return <div className="drift-home" data-still={paused||reduceMotion} data-layout={study?'studio':'orbit'} ref={root}>

    <a className="home-skip" href="#main">Skip to content</a>
    <header className="home-nav" onKeyDown={e=>{
        if(menu && e.key==='Escape'){setMenu(false);root.current?.querySelector<HTMLButtonElement>('.home-menu')?.focus()}
      }}>
      <div className="home-nav-inner">
        <a className="home-logo" href="#main" aria-label="Drift home"><DriftLogo size={21} showWordmark={false}/><span>Drift</span></a>
        <nav aria-label="Main navigation" className="home-nav-links">
          <a href="#example">Website templates</a><a href="#advisors">Advisors</a>
          <button onClick={() => {setMenu(false);onNavigate('how-it-works')}}>Methodology</button>
          <button onClick={()=>{setMenu(false);onNavigate('questions')}}>Questions</button>
        </nav>
        <div className="home-nav-actions">
          <button className="home-icon" aria-label={light ? 'Use dark mode' : 'Use light mode'} onClick={onToggleTheme}>{light ? <Moon size={18}/> : <Sun size={18}/>}</button>
          {!user?.verified && <button className="home-signin" onClick={() => onNavigate('signin')}>Sign in</button>}
          <button className="home-primary" onClick={() => user?.verified ? onStart() : startFree()}>{user?.verified ? 'Workspace' : 'Start free'} <ArrowRight size={15}/></button>
          <button className="home-menu home-icon" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(v => !v)}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
        </div>
      </div>
      {menu && <nav className="home-mobile-nav" aria-label="Mobile navigation">
        <a href="#example" onClick={() => setMenu(false)}>Website templates</a><a href="#advisors" onClick={() => setMenu(false)}>Advisors</a>
        <button onClick={() => {setMenu(false);onNavigate('how-it-works')}}>Methodology</button>
          <button onClick={()=>{setMenu(false);onNavigate('questions')}}>Questions</button>
      </nav>}
    </header>
    <main id="main" className="home-main">
      <section className="home-hero">
        <div className="launch free-launch">
          <Transit light={light} studio={study} paused={paused||inStudio} reduced={reduceMotion}/>
          {flight!==null&&!reduceMotion&&<Flight key={flight} onComplete={stopFlight}/>}
          <div className="home-intro">
            <div className="welcome">
              <div className="guide"><BotAvatar bot={bots.find(b=>b.bot_id==="analyst_bot")!} size={118}/></div>
              <h1>What will you build?</h1>
              <p className="home-lead">Describe your website. See it take shape as you chat.</p>
              <TemplateStudio onVisibility={studioVisibility} onSignIn={user?.verified?undefined:()=>onNavigate('signin')}/>
              <a className="team-link" href="#advisors">Meet the advisors <ArrowRight size={15}/></a>
            </div>
            {!reduceMotion && <button type="button" className="signal-control" title={paused?'Resume background motion':'Pause background motion'} aria-label={paused?'Resume background motion':'Pause background motion'} onClick={()=>setPaused(v=>!v)}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>}

            {!reduceMotion && <button className="home-replay" aria-label={flight===null?"Replay flight":"Stop flight"} onClick={() => flight === null ? setFlight(0) : stopFlight()}>{flight === null ? <><RotateCcw size={15}/> Replay<span> flight</span></> : <><X size={15}/> Stop<span> flight</span></>}</button>}
          </div>
        </div>
      </section>
      <section id="advisors" className="home-section home-advisors" tabIndex={-1}>
        <div className="home-section-heading"><div><h2>Meet the advisors.</h2><p>Explore the eight roles in the business workspace. Website templates run separately in your browser.</p></div></div>
        <div className="home-advisor-grid" role="group" aria-label="Choose an advisor">
          {bots.map(b => <button key={b.bot_id} aria-pressed={b.bot_id===selected} onClick={e=>{setSelected(b.bot_id);e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduceMotion?'instant':'smooth'})}} className="home-advisor">
            <BotAvatar bot={b} size={72}/><strong>{SHORT_ROLE[b.bot_id] ?? b.name}</strong>
          </button>)}
        </div>
        {specialist && <div className="spotlight">
          <BotAvatar bot={specialist} size={152}/>
          <div aria-live="polite"><h3>{specialist.role}</h3><p>{specialist.focus}</p></div>
        </div>}
      </section>
      <section className="home-section home-method">
        <div><h2>Plan with your own numbers.</h2><p>Sign in to compare prices, costs and staffing. The website templates never populate a plan.</p></div>
        <button className="home-text-button" onClick={()=>onNavigate('how-it-works')}>Methodology <ArrowRight size={16}/></button>
      </section>
      <section className="questions"><div><h2>Common questions</h2><button className="brief-link" onClick={()=>{setMenu(false);onNavigate('questions')}}>All questions <ArrowRight size={16}/></button></div><div>
        {[
          ['How does Start free work?', 'Describe a business or pick an example. Simple rules fill a template. A new request on the homepage starts fresh. Choose Continue conversation to edit the last draft. Try “Make it blue” or “Headline: Fresh every morning”.'],
          ['Where do my changes go?', 'Messages, drafts and undo history stay in this tab while you stay on this page. Up to 16 versions are available. Editing an earlier version replaces its later versions. Export before leaving or reloading.'],
          ['Does this put a site online?', 'No. Export HTML downloads a single file with its styles and illustrations. Open it in your browser to view it offline.'],
          ['Do I need an account?', 'No sign-in or payment is required for templates. Your business workspace is separate.']
        ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div></section>
    </main>
    <footer className="home-footer"><span className="home-logo"><DriftLogo size={18} showWordmark={false}/> Drift</span><span>Website templates & business planning</span><button onClick={() => {setMenu(false);onNavigate('how-it-works')}}>How it works</button><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>
  </div>
}
