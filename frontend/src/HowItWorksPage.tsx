import {useEffect,useRef,useState} from "react"
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight } from 'lucide-react'
import DriftLogo from './DriftLogo'
import {useAuth} from './auth'
import type { AppView } from './types'

const equations = [
  { title: 'Demand at a given price', formula: 'ad_lift = min(k × √ad_spend, 3 × baseline_demand)\ndemand = round((baseline_demand + ad_lift) × (price / baseline_price)^(-elasticity))', detail: 'Advertising lift saturates at three times baseline demand. Both organic and advertising demand respond to price. The model rounds to whole sales and caps extreme extrapolation at one million daily sales; capped scenarios are flagged, not recommended.' },
  { title: 'Staffing and capacity', formula: 'workers = max(1, ceil(demand / capacity_per_worker))', detail: 'The model assumes at least one full worker shift and adds another full shift when capacity is exceeded. It does not model overtime, part-time shifts, scheduling constraints or short-term fixed payroll.' },
  { title: 'Modeled daily profit', formula: 'revenue = price × demand\ndaily_cost = rent/30 + workers × wage × shift_hours + demand × unit_cost + ads\nprofit = revenue − daily_cost', detail: 'The model counts only costs you enter. Taxes, debt payments, utilities, insurance and other expenses are not automatically included. A 30-day month is used for monthly estimates.' },
  { title: 'Break-even volume', formula: 'break_even = ceil((rent/30 + labor + ads) / (price − unit_cost))', detail: 'This threshold holds staffing at the modeled current level. A new shift changes it. There is no finite break-even volume when price is at or below unit cost.' },
  { title: 'Price search and Drift Gap', formula: 'drift_gap = current_profit − best_modeled_profit', detail: 'The bounded search checks cent-level prices from the lower of current price or half the baseline (at least one cent) through the higher of current price or 2.5 times baseline. The current price also competes. A result at the upper bound is uncertain. The next-test range is limited to ±10% of current price.' },
]

const topics=[
 ['Website studio','How do I create a website?','Write a brief and build your page from your own text and layout choices. On supported devices you can opt into an on-device model. It requires a separate download.','Edit and export','Use Design to change the look. Use Undo and Redo to move between versions. Export HTML saves a standalone page. Export before leaving this page.','What stays separate','Website chat cannot publish a site, connect services or populate your business workspace.'],
 ['Business fit','Which businesses can Drift model?','Drift works best when you can describe a typical sale, its cost and how many sales a shift can handle.','In the workspace','Describe the average sale and costs for your business. Website drafts supply no financial inputs.','Where the model falls short','A single average can hide a mix of products, subscriptions, seasonal peaks or different shift lengths. Check those separately.'],
 ['Staffing','Why does one cent change profit?','The model schedules whole shifts. One fewer sale can remove the need for an entire shift.','In the fictional café','At $4.97 the model expects 196 sales. Three shifts cover 195, so it pays for four. At $4.98 it expects 195 sales and pays for three.','Why the gain is $118.08','$120 in wages comes off the bill, while revenue less supplies falls $1.92. Real payroll may stay fixed even if demand changes.'],
 ['Drift Gap','What does the Drift Gap measure?','It compares the selected daily profit with the highest profit found in a wider search. A negative gap is a modeled difference.','Three different comparisons','The baseline is the original example. The nearby test checks prices within 10% of the selected price. The wider search covers half to 2.5 times the usual price in these examples.','Retail at $41.80','The example earns $458.80 a day, $34.20 below baseline. The wider peak is $524.80 at $35.68, so the gap is −$66.00. The nearby peak is $506.28 at $37.89. None is a guaranteed result.'],
 ['Specialists','How does business chat work?','Auto picks a specialist for each question. Team is the general advisor. Choose a specialist to keep them on the same conversation.','In a workspace','Answers come from local rules, the figures you provide and modeled calculations. The visitor chat can also use an optional on-device model.','Review before acting','A proposed plan change only affects the model after you approve it. Drift cannot send email, launch campaigns or publish posts.'],
 ['Evidence & saving','Where do the figures come from?','Examples use invented inputs. Workspace estimates depend on the figures you provide and the model assumptions.','Check the evidence','Open the daily breakdown to see revenue, supplies, shifts, rent and ads. Drift does not automatically fetch customer transactions or verify demand.','Check save status','When you’re signed in, your plan and each calendar entry say whether they reached your account. Notes and chat history are kept in this browser.']
]
export default function HowItWorksPage({onBack,onNavigate,questions=false}:{onBack:()=>void;onNavigate:(view:AppView)=>void;questions?:boolean}){
  const {user}=useAuth()
  const [index,setIndex]=useState(0)
  const title=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});title.current?.focus({preventScroll:true})},[questions,index])
  const [,headline,answer,sub,body,extra,limit]=topics[index]
  const swap=()=>onNavigate(questions?'how-it-works':'questions')
  const switchText=questions?'Methodology':'Questions'
  return <div className="guidebook">
    <header><button onClick={onBack} aria-label="Back to Drift"><ArrowLeft size={17}/><DriftLogo size={24}/></button>
      <button className="guide-go" onClick={()=>onNavigate('simulator')}>{user?.verified?'Workspace':'Start free'} <ArrowRight size={15}/></button>
    </header>
    <main>
      <nav aria-label="Drift questions"><small>Questions</small>
        {topics.map(([name],i)=><button key={name} aria-current={questions&&index===i?'page':undefined} onClick={()=>{setIndex(i);if(!questions)swap()}}>{name}</button>)}
        <button className="guide-swap" aria-current={!questions?'page':undefined} onClick={()=>onNavigate('how-it-works')}><BookOpen size={17}/> Methodology</button>
      </nav>
      <label>Browse topics<select value={questions?index:'method'} onChange={e=>{
        if(e.target.value==='method')onNavigate('how-it-works')
        else{setIndex(Number(e.target.value));if(!questions)swap()}
      }}>{topics.map(([name],i)=><option key={name} value={i}>{name}</option>)}<option value="method">Methodology</option></select></label>
      <article>
        <span className="kicker">Drift / {questions?'Questions':'Methodology'}</span>
        <h1 tabIndex={-1} ref={title}>{questions?headline:'How Drift estimates profit'}</h1>
        {questions?<><p className="intro-copy">{answer}</p>
          <section className="example-box"><h2>{sub}</h2><p>{body}</p></section>
          <h2>{extra}</h2><p>{limit}</p></>:<>
          <p className="intro-copy">Drift estimates how many people would buy at a price. It then subtracts supplies, shifts, rent and ads from sales revenue.</p>
          <h2>Why profit can jump</h2>
          <p>In the fictional café, three shifts cover 195 sales. One more sale adds a full $120 shift. If wages stay fixed in practice, that jump may disappear.</p>
          <h2>What to check first</h2>
          <p>Compare the assumed demand with actual sales. Include any costs the model leaves out before using an estimate to make a decision.</p>
          <div className="math">{equations.map(({title,formula,detail})=><details key={title}><summary>{title}</summary><p>{detail}</p><pre>{formula}</pre></details>)}</div>
        </>}
        <div className="more"><button onClick={swap}>{switchText} <ChevronRight size={16}/></button>
          {questions&&index<topics.length-1&&<button onClick={()=>setIndex(index+1)}>Next · {topics[index+1][0]} <ArrowRight size={15}/></button>}</div>
      </article>
    </main>
  </div>
}
