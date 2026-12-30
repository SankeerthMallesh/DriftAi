import { Suspense, useEffect, useRef, useState } from 'react'
import SignIn from './SignIn'
import LandingPage from './LandingPage'
import HowItWorksPage from './HowItWorksPage'
import { BOTS } from './fallbackBots'
import type { AppView } from './types'
import SiteMotion from './motion/SiteMotion'
import { BotRace } from './BotLoader'
import { retheme,travel } from './motion/travel'
import { page, whenIdle } from './pages'
import type { DeskView } from './Desk'
import { deskAt } from './deskAddress'

/** Fetched while the visitor is still reading, so opening the dashboard never shows an empty page. */
const Desk = page(() => import('./Desk'))
/** Reading pages open as a circle from the click. The working pages, used far more often, only cross-fade. */
const kind = (to: AppView, from: AppView) => [to, from].some(v => v === 'questions' || v === 'how-it-works') ? 'circle' as const : 'fade' as const
const deskView = (v: string): v is DeskView => deskAt('#' + v) !== null

// The public route never mounts App, loads a plan or sends scenario data.
export default function PublicTour({onWorkspace}:{onWorkspace?:(view?:'calendar')=>void}) {
  function route(): AppView {
    if(['#main','#example','#websites','#advisors','#numbers','#promise'].includes(location.hash))return 'landing'
    const desk=deskAt(location.hash)
    if(desk)return desk
    if(onWorkspace)return 'landing'
    if(location.hash==='#questions')return 'questions'
    if(location.hash==='#methodology')return 'how-it-works'
    return location.pathname==='/signin'?'signin':'landing'
  }
  const [view,setView]=useState<AppView>(route)
  const shown=useRef(view)
  shown.current=view
  useEffect(()=>{
    const sync=()=>{const next=route();if(next===shown.current)setView(next);else travel(()=>setView(next),kind(next,shown.current))}
    window.addEventListener('popstate',sync)
    return ()=>window.removeEventListener('popstate',sync)
  },[])
  useEffect(()=>whenIdle(Desk),[])
  const [light,setLight] = useState(document.documentElement.dataset.theme==='light')
  function navigate(next:AppView){
    if((next==='simulator'||next==='calendar')&&onWorkspace)return next==='calendar'?onWorkspace(next):onWorkspace()
    const hash=next==='questions'?'#questions':next==='how-it-works'?'#methodology':next==='simulator'?'#example':deskView(next)?'#'+next:'#main'
    const to=next==='signin'?'/signin':'/'+hash
    if(!onWorkspace&&location.pathname+location.hash!==to&&['http:','https:'].includes(location.protocol))history.pushState(null,'',to)
    const target=next==='simulator'?'landing':next
    const show=()=>{setView(target);window.scrollTo({top:0,behavior:'instant'})}
    const go=()=>{if(target===shown.current)show();else travel(show,kind(target,shown.current))}
    // Only when the visitor is quicker than the download does the old page stay up for a moment longer.
    if(deskView(target)&&!Desk.ready()){document.documentElement.dataset.opening='';void Desk.warm().then(()=>{delete document.documentElement.dataset.opening;go()})}else go()
    if(next==='simulator') requestAnimationFrame(()=>{
      const target=document.getElementById('example')
      document.getElementById('site-request')?.focus({preventScroll:true})
      target?.scrollIntoView()
    })
  }
  function toggle(){
    const theme=light?'dark':'light'
    retheme(()=>{document.documentElement.dataset.theme=theme;setLight(!light)})
    try{localStorage.setItem('drift-theme',theme)}catch{ /* optional preference */ }
  }
  const desk=deskView(view)
  const reading=view==='how-it-works'||view==='questions'
  if(view==='signin')return <><SignIn light={light} toggle={toggle} back={()=>navigate('landing')} demo={()=>navigate('simulator')}/><SiteMotion view={view}/></>
  return <><div hidden={reading||desk}><LandingPage bots={BOTS} light={light} onToggleTheme={toggle} onStart={()=>navigate('simulator')} onNavigate={navigate} active={!reading&&!desk}/></div>
  {reading&&<HowItWorksPage questions={view==='questions'} onBack={()=>navigate('landing')} onNavigate={navigate}/>}
  {desk&&<Suspense fallback={<div className="desk-wait"><BotRace label="Opening the page"/></div>}><Desk view={view} onBack={()=>navigate('landing')} onNavigate={navigate} light={light} onToggleTheme={toggle}/></Suspense>}
  {view!=='landing'&&<SiteMotion view={view}/>}</>
}
