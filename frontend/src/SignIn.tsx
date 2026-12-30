import {useEffect,useRef,useState} from 'react'
import {ArrowLeft, ArrowRight, LockKeyhole} from 'lucide-react'
import DriftLogo from './DriftLogo'
import {readBrief} from './intelligence/site/briefHandoff'
import {useAuth} from './auth'
import {useReducedMotion} from './HomeMotion'
import './sign-in.css'

import {Network} from './landing/Branches'
import SettingsMenu from './SettingsMenu'
function Constellation({light,paused,reduce}:{light:boolean;paused:boolean;reduce:boolean}){
  return <div className="sky-map"><Network access light={light} paused={paused} reduced={reduce}/></div>
}

export default function SignIn({back,demo,toggle,light}:{back:()=>void;demo:()=>void;toggle:()=>void;light:boolean}){
  const {googleConfigured,googleReady,googleError,renderGoogleButton,verifying}=useAuth()
  const pending=!!readBrief()
  const reduce=useReducedMotion()
  const [moving,setMoving]=useState(true)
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
    <Constellation light={light} paused={!moving} reduce={reduce}/>
    <section className="access">
      <header><button onClick={back} aria-label="Back to Drift"><DriftLogo size={30} showWordmark={false}/>Drift</button>
        <SettingsMenu light={light} onToggleTheme={toggle} motion={reduce?undefined:{on:moving,set:setMoving}}/></header>
      <div className="access-form">
        <h1 tabIndex={-1} ref={title}>Sign in to Drift</h1>
        <p>{pending?"Your website brief is saved temporarily in this tab. Sign in to continue; nothing has been sent to AI.":"Open your plan and calendar on any device. Notes and chat history are kept in this browser."}</p>
        {googleConfigured?<><div ref={slot} className="google-slot" hidden={verifying}/>
          {verifying?<p role="status">Verifying your Google account…</p>:!googleReady&&!googleError&&<p role="status">Loading Google sign-in…</p>}
          {googleError&&<p role="alert">{googleError}</p>}
          {googleError&&!googleReady&&<button onClick={()=>location.reload()}>Reload Drift</button>}</>:
          <div className="signin-locked" role="status"><LockKeyhole size={18}/>Google sign-in is unavailable in this build.</div>}
        <div className="signin-divider">or</div>
        <button className="demo-door" onClick={demo}>{pending?"Continue as guest":"Start free"} <ArrowRight size={16}/></button>
        <small>Draft a website in your browser. No account required.</small>
      </div>
      <button className="back-home" onClick={back}><ArrowLeft size={15}/> Back to Drift</button>
    </section>
  </main>
}
