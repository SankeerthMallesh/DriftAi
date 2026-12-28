import {useEffect,useRef,useState} from 'react'
import {ArrowLeft, ArrowRight, Moon, Sun, Pause, Play, LockKeyhole} from 'lucide-react'
import DriftLogo from './DriftLogo'
import {useAuth} from './auth'
import {useReducedMotion} from './HomeMotion'
import './sign-in.css'

import {Network} from './Sky'
function Constellation({light}:{light:boolean}){
  const [paused,setPaused]=useState(false)
  const reduce=useReducedMotion()
  return <div className="sky-map">
    <Network access light={light} paused={paused} reduced={reduce}/>
    {!reduce&&<button className="map-motion" onClick={()=>setPaused(v=>!v)}>{paused?<Play size={14}/>:<Pause size={14}/>}{paused?'Resume motion':'Pause motion'}</button>}
  </div>
}

export default function SignIn({back,demo,toggle,light}:{back:()=>void;demo:()=>void;toggle:()=>void;light:boolean}){
  const {googleConfigured,googleReady,googleError,renderGoogleButton,verifying}=useAuth()
  const slot=useRef<HTMLDivElement>(null)
  const title=useRef<HTMLHeadingElement>(null)
  useEffect(()=>title.current?.focus({preventScroll:true}),[])
  useEffect(()=>{
    const el=slot.current
    if(!el||!googleReady)return
    let width=0
    const resize=new ResizeObserver(()=>{
      const size=Math.floor(Math.min(384,el.clientWidth)/1.375)
      if(size>0&&width!==size){width=size;renderGoogleButton(el,{theme:light?'filled_black':'outline',width})}
    })
    resize.observe(el)
    return ()=>resize.disconnect()
  },[googleReady,light,renderGoogleButton])
  return <main className="signin">
    <Constellation light={light}/>
    <section className="access">
      <header><button onClick={back} aria-label="Back to Drift"><DriftLogo size={30} showWordmark={false}/>Drift</button>
        <button onClick={toggle} aria-label={light?'Use dark mode':'Use light mode'}>{light?<Moon size={18}/>:<Sun size={18}/>}</button></header>
      <div className="access-form">
        <h1 tabIndex={-1} ref={title}>Sign in to Drift</h1>
        <p>Open your plans, notes and advisor conversations on this device.</p>
        {googleConfigured?<><div ref={slot} className="google-slot" hidden={verifying}/>
          {verifying?<p role="status">Verifying your Google account…</p>:!googleReady&&!googleError&&<p role="status">Loading Google sign-in…</p>}
          {googleError&&<p role="alert">{googleError}</p>}
          {googleError&&!googleReady&&<button onClick={()=>location.reload()}>Reload Drift</button>}</>:
          <div className="signin-locked" role="status"><LockKeyhole size={18}/>Google sign-in is unavailable in this build.</div>}
        <div className="signin-divider">or</div>
        <button className="demo-door" onClick={demo}>Start free <ArrowRight size={16}/></button>
        <small>Edit a fictional website template in your browser. No account required.</small>
      </div>
      <button className="back-home" onClick={back}><ArrowLeft size={15}/> Back to Drift</button>
    </section>
  </main>
}
