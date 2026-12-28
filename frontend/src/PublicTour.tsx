import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import SignIn from './SignIn'
import LandingPage from './LandingPage'
import HowItWorksPage from './HowItWorksPage'
import { BOTS } from './fallbackBots'
import type { AppView } from './types'

// The public route never mounts App, loads a plan or sends scenario data.
export default function PublicTour({onWorkspace}:{onWorkspace?:()=>void}) {
  function route(): AppView {
    if(['#main','#example','#websites','#advisors','#numbers'].includes(location.hash))return 'landing'
    if(onWorkspace)return 'landing'
    if(location.hash==='#questions')return 'questions'
    if(location.hash==='#methodology')return 'how-it-works'
    return document.documentElement.dataset.layout==='signin'||location.pathname==='/signin'?'signin':'landing'
  }
  const [view,setView]=useState<AppView>(route)
  useEffect(()=>{
    const sync=()=>setView(route())
    window.addEventListener('popstate',sync)
    return ()=>window.removeEventListener('popstate',sync)
  },[])
  const [light,setLight] = useState(document.documentElement.dataset.theme==='light')
  /** Fade between pages where the browser can. */
  function change(update:()=>void,then?:()=>void){
    const doc=document as Document&{startViewTransition?:(run:()=>void)=>unknown}
    const run=()=>{flushSync(update);then?.()}
    if(doc.startViewTransition&&!document.hidden)doc.startViewTransition(run)
    else run()
  }
  function navigate(next:AppView){
    if(next==='simulator'&&onWorkspace)return onWorkspace()
    const hash=next==='questions'?'#questions':next==='how-it-works'?'#methodology':next==='simulator'?'#example':'#main'
    if(!onWorkspace&&next!=='signin'&&location.hash!==hash&&['http:','https:'].includes(location.protocol))history.pushState(null,'',hash)
    change(()=>setView(next==='simulator'?'landing':next),()=>{
      window.scrollTo({top:0,behavior:'instant'})
      if(next==='simulator')document.getElementById('site-request')?.focus({preventScroll:true})
    })
  }
  function toggle(){
    const theme=light?'dark':'light'
    change(()=>{document.documentElement.dataset.theme=theme;setLight(!light)})
    try{localStorage.setItem('drift-theme',theme)}catch{ /* optional preference */ }
  }
  const reading=view==='how-it-works'||view==='questions'
  if(view==='signin')return <SignIn light={light} toggle={toggle} back={()=>navigate('landing')} demo={()=>navigate('simulator')}/>
  return <><div hidden={reading}><LandingPage bots={BOTS} light={light} onToggleTheme={toggle} onStart={()=>navigate('simulator')} onNavigate={navigate}/></div>
  {reading&&<HowItWorksPage questions={view==='questions'} onBack={()=>navigate('landing')} onNavigate={navigate}/>}</>
}
