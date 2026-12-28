import {useEffect,useState} from 'react'
import {isInputs,loadPlan,planKey,writeBasis,type Problem} from './account'
import {canSave} from './api'
import App from './App'
import PublicTour from './PublicTour'
import SetupFlow from './SetupFlow'
import {readBrief} from './intelligence/site/briefHandoff'
import {addressAfter,deskAt} from './deskAddress'

/** After sign-in: the workspace when there is a plan, here or in the account, or the setup that makes one. */
export default function WorkspaceEntry({scope}:{scope:string}){
  // Coming back from connecting an app reloads the page. Land where the person was, not on the welcome questions.
  const [fromBrief,setFromBrief]=useState(()=>!!readBrief())
  const [website,showWebsite]=useState(()=>fromBrief||deskAt(location.hash)!==null)
  const [justCreated,setJustCreated]=useState(false)
  const [ready,setReady]=useState(()=>{
    try {
      const old=JSON.parse(localStorage.getItem('drift-plans:'+scope)||'null')
      return !!old&&typeof old.name==='string'&&['A','B'].includes(old.active)&&isInputs(old.plans?.A)&&isInputs(old.plans?.B)
    }catch{return false}
  })
  // A new device: start from the plan saved in the account, if there is one.
  const [looking,setLooking]=useState(()=>!ready&&canSave())
  const [problem,setProblem]=useState<Problem|null>(null)
  useEffect(()=>{
    if(!looking)return
    let here=true
    void loadPlan(scope).then(r=>{
      if(!here)return
      if(r.state==='failed')setProblem(r.problem)
      if(r.state==='found')try{
        localStorage.setItem('drift-plans:'+scope,JSON.stringify({name:'My business',...r.plan}))
        writeBasis(scope,{version:r.version,of:planKey(r.plan),tried:[]})
        setReady(true)
      }catch{setProblem({code:'storage',text:''})}
      setLooking(false)
    })
    return ()=>{here=false}
  },[looking])
  // Sign-in lives at /signin. Once inside, the address is the workspace, so a reload or sign-out starts from home.
  useEffect(()=>{if(location.pathname==='/signin')history.replaceState(null,'','/')},[])
  const [opening,setOpening]=useState<'calendar'>()
  const inside=()=>{const to=addressAfter(location.hash,'simulator');if(to)history.replaceState(null,'',to)}
  if(website&&fromBrief)return <PublicTour onWorkspace={view=>{inside();setOpening(view);setFromBrief(false);showWebsite(false)}}/>
  if(ready)return <App scope={scope} signedIn justCreated={justCreated} opening={opening}/>
  if(website)return <PublicTour onWorkspace={view=>{inside();setOpening(view);showWebsite(false)}}/>
  if(looking)return <main className="setup" role="status">Looking for your saved plan…</main>
  // Not being able to look is not the same as having no plan, so nobody is sent through setup by surprise.
  if(problem)return <main className="setup setup-lookup" role="alert">
    <h1>{problem.code==='storage'?'Your saved plan couldn’t open':'Drift couldn’t check your account'}</h1>
    <p>{problem.code==='sign_in'?'Your sign-in has run out. Sign in again to open your saved plan.':problem.code==='other_account'?'A different account is signed in to Drift in this browser now. Reload the page to continue.':problem.code==='storage'?'It’s safe in your account, but this browser wouldn’t store it. Allow storage for this site or free up space, then try again.':'If you’ve saved a plan before, it’s still there. Try again in a moment.'}</p>
    <div>
      {problem.code==='sign_in'?<button type="button" className="setup-next" onClick={()=>window.dispatchEvent(new Event('drift-expired'))}>Sign in again</button>
      :problem.code==='other_account'?<button type="button" className="setup-next" onClick={()=>location.reload()}>Reload</button>
      :<button type="button" className="setup-next" onClick={()=>{setProblem(null);setLooking(true)}}>Try again</button>}
      <button type="button" className="setup-skip" onClick={()=>setProblem(null)}>Start a new plan</button>
    </div>
  </main>
  return <SetupFlow scope={scope} openWebsite={()=>{showWebsite(true);requestAnimationFrame(()=>document.getElementById('example')?.focus())}} finish={()=>{/* A new plan, whatever version another tab has opened since. If the account has one, the workspace asks. */writeBasis(scope,{version:0,of:'',tried:[]});inside();setJustCreated(true);setReady(true)}}/>
}
