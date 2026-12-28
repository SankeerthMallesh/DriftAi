import { ShareDrift, Socials } from './brands'
import OurPromise from './Promise'
import Crew from './Crew'
import SettingsMenu from './SettingsMenu'
import OrbitJourney from './OrbitJourney'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Menu, MessageCircle, X } from 'lucide-react'
import { heroAdvisor, rememberAdvisor, pickAdvisor } from './heroAdvisor'
import TemplateStudio from './TemplateStudio'
import Flight from './Flight'
import {useProgress} from './Progress'
import { Transit } from './Sky'
import DriftLogo from './DriftLogo'
import { useAuth } from './auth'
import type { AppView, Bot, BotId } from './types'
import type { ChatTarget } from './intelligence/chat/contract.ts'

import AdvisorChat from './AdvisorChat'
import { TeamStudio } from './Appearance'
import BotAvatar, { useTeamLooks } from './BotAvatar'
import './landing-v3.css'
import './studio.css'
import './tour.css'
import './prism.css'
import './workspace-rail.css'
import { useReducedMotion } from './HomeMotion'
import { Aurora, ContactDock, Words } from './motion/parts'
import './home-calm.css'

interface Props {
  bots: Bot[]; light: boolean; onToggleTheme: () => void
  onStart: () => void
  onNavigate: (view: AppView) => void
  active?: boolean
  /** Whose chats and settings to use. Left out for guests. */
  scope?: string
}

export default function LandingPage({ bots, light, onToggleTheme, onStart, onNavigate, scope, active=true }: Props) {
  const { user, restoreError, retrySession } = useAuth()
  const offline = import.meta.env.VITE_OFFLINE_MODE === 'true' && !!restoreError
  const [host, setHost] = useState(() => heroAdvisor(bots))
  useEffect(() => {
    rememberAdvisor(host.bot_id)
    // A browser can restore the page without mounting it again.
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) setHost(pickAdvisor(bots, host.bot_id))
    }
    window.addEventListener('pageshow', show)
    return () => window.removeEventListener('pageshow', show)
  }, [host,bots])
  const root = useRef<HTMLDivElement>(null)
  const [flight, setFlight] = useState<number | null>(0)
  const stopFlight = useCallback(() => setFlight(null), [])
  const reduceMotion = useReducedMotion()
  const resumeBuilder=useRef<null|(()=>void)>(null)
  const [inStudio,setInStudio]=useState(false)
  const studioVisibility=useCallback((active:boolean)=>{
    setInStudio(active)
    if(active)stopFlight()
  },[stopFlight])

  useProgress(root,reduceMotion||!active)
  const [menu, setMenu] = useState(false)
  useEffect(()=>{
    const target=location.hash.slice(1)
    if(target==='example'||target==='advisors'||target==='promise'){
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

  const {nameOf}=useTeamLooks()
  const [chatting,setChatting]=useState<ChatTarget|null>(null)
  function openTeam(id: ChatTarget) {
    setMenu(false)
    setChatting(id)
  }
  const [editing,setEditing]=useState<BotId|null>(null)
  const study=new URLSearchParams(location.search).get('layout')==='studio' || document.documentElement.dataset.layout==='studio'
  return <div className="drift-home" data-still={reduceMotion||!active} data-layout={study?'studio':'orbit'} ref={root}>

    <a className="home-skip" href="#main">Skip to content</a>
    <Aurora/>
    <header className="home-nav" onKeyDown={e=>{
        if(menu && e.key==='Escape'){setMenu(false);root.current?.querySelector<HTMLButtonElement>('.home-menu')?.focus()}
      }}>
      <div className="home-nav-inner">
        <a className="home-logo" href="#main" aria-label="Drift home"><DriftLogo size={21} showWordmark={false}/><span>Drift</span></a>
        <nav aria-label="Main navigation" className="home-nav-links">
          <button onClick={startFree}>Build a site</button>
          <a href="#advisors">Advisors</a>
          <button onClick={()=>onNavigate('skills')}>Skills</button>
          <button onClick={()=>onNavigate('dashboard')}>Dashboard</button>
          <button onClick={()=>{setMenu(false);onNavigate('questions')}}>Questions</button>
        </nav>
        <div className="home-nav-actions">
          <SettingsMenu light={light} onToggleTheme={onToggleTheme} bots={bots} onCustomize={setEditing} onConnections={()=>onNavigate('connections')}/>
          {user?.verified ? <button className="home-signin" onClick={onStart}>Workspace</button>
            : !offline && <button className="home-signin" onClick={() => onNavigate('signin')}>Sign in</button>}
          <button type="button" className="team-link" aria-haspopup="dialog" onClick={()=>openTeam('auto')}>
            <MessageCircle size={16} aria-hidden/> Try chat
          </button>
          <button className="home-menu home-icon" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} onClick={() => setMenu(v => !v)}>{menu ? <X size={20}/> : <Menu size={20}/>}</button>
        </div>
      </div>
      {menu && <nav className="home-mobile-nav" aria-label="Mobile navigation">
        {user?.verified ? <button className="mobile-account" onClick={onStart}>Workspace</button>
          : !offline && <button className="mobile-account" onClick={() => onNavigate('signin')}>Sign in</button>}
        <button onClick={startFree}>Build a site</button>
        <a href="#advisors" onClick={() => setMenu(false)}>Advisors</a>
        <button onClick={()=>{setMenu(false);onNavigate('skills')}}>Skills</button>
        <button onClick={()=>{setMenu(false);onNavigate('dashboard')}}>Dashboard</button>
          <button onClick={()=>{setMenu(false);onNavigate('questions')}}>Questions</button>
      </nav>}
    </header>
    <main id="main" className="home-main">
      <section className="home-hero">
        <div className="launch free-launch">
          <Transit light={light} studio={study} paused={inStudio||chatting!==null||!active} reduced={reduceMotion}/>
          {active&&flight!==null&&!reduceMotion&&<Flight key={flight} onComplete={stopFlight}/>}
          <div className="home-intro">
            <div className="welcome">
              <button type="button" className="hero-guide" onClick={() => openTeam('auto')}
                aria-haspopup="dialog" aria-label={nameOf(host.bot_id) + ' · Open business chat in Auto'}>
                <BotAvatar bot={host} size={136} />
                <span aria-hidden className="guide-label">{nameOf(host.bot_id)} · Business chat</span>
              </button>
              <h1><Words>What will you build?</Words></h1>
              <p className="home-lead">Say what your business does. You get a page you can edit and keep.</p>
              <TemplateStudio bots={bots} onBusiness={openTeam} resumeBuilder={resumeBuilder} onVisibility={studioVisibility} onSignIn={user?.verified?undefined:()=>onNavigate('signin')} paused={reduceMotion || inStudio || chatting !== null || !active}/>
              {offline && <p className="preview-offline" role="status">Local preview · Sign-in unavailable <button onClick={retrySession}>Retry</button></p>}
            </div>

          </div>
        </div>
      </section>
      <OrbitJourney onBuild={startFree} onChat={()=>openTeam('auto')} onDashboard={()=>onNavigate('dashboard')}/>
      <Crew bots={bots} first={host.bot_id} onTalk={openTeam} onCustomize={setEditing}/>
        <AdvisorChat bots={bots} scope={scope} onSignIn={user?.verified?undefined:()=>onNavigate('signin')} target={chatting} select={setChatting} onCustomize={setEditing} onWebsite={()=>requestAnimationFrame(()=>{if(resumeBuilder.current)resumeBuilder.current();else startFree()})}/>
        {editing&&<TeamStudio bots={bots} start={editing} onClose={()=>setEditing(null)}/>}
      <OurPromise onMethod={()=>onNavigate('how-it-works')}/>
      <section className="questions"><div><h2><Words>Common questions</Words></h2><button className="brief-link" onClick={()=>{setMenu(false);onNavigate('questions')}}>All questions <ArrowRight size={16}/></button></div><div>
        {[
          ['How do I start a website?', 'Enter your idea to open Website Builder. You can write the page yourself. AI replies require an available model and your choice to send the brief.'],
          ['Where do my changes go?', 'After previewing a manual site, choose Save in this browser to keep up to 16 versions. Restore it here before starting another chat. Guest saves are shared in this browser profile. Chat, unfinished forms and AI drafts stay in the tab. Export a copy before leaving.'],
          ['Does this put a site online?', 'No. Export HTML downloads a single file with its styles and illustrations. Open it in your browser to view it offline.'],
          ['Do I need an account?', 'You can draft and export a page without signing in. A saved business workspace requires a verified session.']
        ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div></section>
    </main>
    <footer className="home-footer"><span className="home-logo"><DriftLogo size={18} showWordmark={false}/> Drift</span><span>Website studio & business planning</span><button onClick={() => {setMenu(false);onNavigate('how-it-works')}}>How it works</button><ShareDrift/><Socials/></footer>
    <ContactDock onChat={()=>openTeam('auto')} onQuestions={()=>onNavigate('questions')}/>
  </div>
}
