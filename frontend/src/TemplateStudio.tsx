import SetupBoundary from './intelligence/ui/SetupBoundary'
import WebsiteDictation from './intelligence/ui/WebsiteDictation'
import WebsiteAssembly from './intelligence/ui/WebsiteAssembly'
import {readBrief,saveBrief,consumeBrief} from './intelligence/site/briefHandoff'
import {resolveSiteTier,SITE_TIERS,type SiteTier} from './intelligence/site/websiteTiers'
import type {CloudStatus} from './intelligence/cloudProvider'
import type {AiStatus} from './intelligence/workersAi'
import { BotBuilders, BotRace } from './BotLoader'
import {Suspense, lazy, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUp,Palette, Check, ChevronDown, Download, Pencil, X, Undo2, Redo2, Square, Maximize2, Minimize2, Monitor, Smartphone, Tablet, MessageCircle, Eye, Laptop, ExternalLink} from 'lucide-react'
import { applyEdits, describeChanges } from './intelligence/site/editor.ts'
import { renderChecked, type ColorChoice } from './intelligence/site/blankPage.ts'
import { siteCommand } from './siteCommands.ts'
import BlankSiteForm from './intelligence/ui/BlankSiteForm'
import { previewSource } from './intelligence/ui/SitePreview'
import WebsitePrompt from './WebsitePrompt'
import WorkspaceRail from './WorkspaceRail'
import { setOpenSite } from './dashboard/openSite.ts'
import type {Bot} from './types'
import type {ChatTarget} from './intelligence/chat/contract.ts'
import DriftLogo from './DriftLogo'
import type {Edit,SiteDocument} from './intelligence/site/document'
import {useAuth} from './auth'
import {asRequest,choose} from './skills/library.ts'
import {readSkills,switchedOn} from './skills/store.ts'
import {rebuild} from './intelligence/site/manualProject.ts'
import {BrowserProjectControls, useBrowserProject} from './intelligence/ui/BrowserProject'
import './template-studio.css'

// Always offer direct authoring. Model inference requires an available, explicitly loaded engine.
const AI_ENABLED = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true'
const PICKER_ENABLED = AI_ENABLED && import.meta.env.VITE_DRIFT_FREE_CLOUD_ENABLED === 'true'
// The whole live panel: four picked models, free Drift Cloud AI, AI pictures and the on-device model.
// A rejected React.lazy wrapper remembers the error. Retry only the setup subtree.
function setupPanels(){
  return {
    CloudPicker: PICKER_ENABLED ? lazy(() => import('./intelligence/ui/TemplateAiPanel')) : null,
    LocalPicker: AI_ENABLED ? lazy(() => import('./intelligence/ui/TeamModelPanel')) : null,
  }
}
const loadBridge = AI_ENABLED ? () => import('./intelligence/localSiteBridge') : null
const DesignPanel = lazy(() => import('./intelligence/ui/DesignPanel'))


type Question={ask:string,options:string[]}
type Line={key:number,user:boolean,text:string,version?:number,questions?:Question[]}
/** Drift's questions before the first draft: tap answers (several allowed), or type one. */
function Questions({questions,active,send}:{questions:Question[],active:boolean,send:(text:string)=>void}){
  const qs=questions.slice(0,10)
  const [at,setAt]=useState(0)
  const [picked,setPicked]=useState<string[]>(()=>qs.map(()=>''))
  const [typed,setTyped]=useState<string[]>(()=>qs.map(()=>''))
  const legend=useRef<HTMLLegendElement>(null)
  const q=qs[at]
  if(!q)return null
  const move=(i:number)=>{setAt(i);requestAnimationFrame(()=>legend.current?.focus())}
  const answer=picked[at]
  const answers=qs.map((q,i)=>{const v=picked[i]==='__other'?typed[i].trim():picked[i];return v?`- ${q.ask} ${v}`:''}).filter(Boolean)
  return <div className="talk-questions">
    <p className="talk-q-step">Question {at+1} of {qs.length} · Optional</p>
    <fieldset disabled={!active}>
      <legend tabIndex={-1} ref={legend}>{q.ask}</legend>
      <div className="talk-chips">{q.options.map(o=><button type="button" key={o} aria-pressed={answer===o} onClick={()=>setPicked(p=>p.map((v,i)=>i===at?o:v))}>{answer===o&&<Check size={13}/>} {o}</button>)}
        <button type="button" aria-pressed={answer==='__other'} onClick={()=>setPicked(p=>p.map((v,i)=>i===at?'__other':v))}>Other</button></div>
      {answer==='__other'&&<input aria-label={`Your own answer: ${q.ask}`} placeholder="Type your answer" value={typed[at]} maxLength={100} onChange={e=>{const v=e.target.value;setTyped(t=>t.map((x,i)=>i===at?v:x))}}/>}
    </fieldset>
    {active&&<div className="talk-q-actions">
      <button type="button" className="talk-q-skip" disabled={at===0} onClick={()=>move(at-1)}>Back</button>
      {at<qs.length-1?<button type="button" className="talk-q-build" onClick={()=>move(at+1)}>Next</button>:<button type="button" className="talk-q-build" onClick={()=>send(answers.join('\n'))}>Build with answers</button>}
      <button type="button" className="talk-q-skip" onClick={()=>send('')}>Build with what I said</button>
    </div>}
  </div>
}
type Revision={id:number,html:string,doc:SiteDocument,engine:string,src:string,aiDraft:boolean,project?:number}
const nameOf=(r?:Revision)=>r?.doc.name||'website'
type Timeline={pages:Revision[],index:number}
type Job={history:Timeline,reply:string,restore?:boolean}
type View='preview'|'chat'|'large'
type Field={id:string;label:string;field:'heading'|'body';value:string}
const empty:Timeline={pages:[],index:-1}

function Composer({busy,send,stop,current,aiOn}:{
  busy:boolean,send:(text:string,field?:Field)=>void,stop:()=>void,current?:Revision,aiOn:boolean
}){
  const [draft,write]=useState('')
  const [edit,setEdit]=useState<Field>()
  const box=useRef<HTMLTextAreaElement>(null)
  const text=edit?edit.value:draft
  const fields:Field[]=[]
  current?.doc.page.sections.forEach((s,i)=>{
    fields.push({id:s.id,field:'heading',label:(i+1)+' · Heading · '+s.heading.slice(0,28),value:s.heading})
    if(s.body)fields.push({id:s.id,field:'body',label:(i+1)+' · Text · '+s.heading.slice(0,28),value:s.body})
  })
  const max=edit?.field==='heading'?120:edit?800:650
  const invalid=!text.trim()||text.length>max
  useLayoutEffect(()=>{
    const el=box.current!
    el.style.height='auto'
    if(el.scrollHeight)el.style.height=el.scrollHeight+'px'
  },[text])
  useEffect(()=>{setEdit(undefined)},[current?.id])
  function post(){
    if(invalid||busy)return
    send(text.trim(),edit)
    if(!edit)write('')
    setEdit(undefined)
    if(window.innerWidth<=860)box.current?.blur()
    else box.current?.focus({preventScroll:true})
  }
  function cancel(){
    setEdit(undefined)
    box.current?.focus({preventScroll:true})
  }
  return <div className="talk-box">
    {edit&&<button type="button" className="talk-target" onClick={cancel} aria-label="Cancel field selection">{edit.label}<X size={14}/></button>}
    <textarea ref={box} id="site-followup" rows={1} aria-label={edit?.label||'Message Drift'}
      aria-describedby="talk-disclosure" aria-invalid={text.length>max}
      placeholder={edit?'Type the replacement text…':aiOn?'Ask for a change…':'Try “Make it blue” or “Headline: …”'}
      onChange={e=>edit?setEdit({...edit,value:e.currentTarget.value}):write(e.currentTarget.value)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
        if(e.key==='Escape'&&edit){e.preventDefault();e.stopPropagation();cancel()}
        if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!e.repeat)post()}
      }} value={text}/>
    {!edit&&<WebsiteDictation disabled={busy} onText={t=>write(old=>(old.trimEnd()+' '+t).trimStart())}/>}
    <div className="talk-sendrow">
      {current ? <label className="talk-fields"><Pencil size={14}/> Edit text <ChevronDown size={14}/>
        <select disabled={busy} aria-label="Edit text" value="" onChange={e=>{
          const selected=fields[Number(e.currentTarget.value)]
          if(!selected)return
          setEdit(selected)
          requestAnimationFrame(()=>{box.current?.focus({preventScroll:true});box.current?.select()})
        }}>
          <option value="" disabled>Choose text to replace</option>
          {fields.map((f,i)=><option key={f.label} value={i}>{f.label}</option>)}
        </select></label>:<span>Website chat</span>}
      {text.length>=max-30&&<span className="talk-count" role="status">{text.length>max?(text.length-max)+' over':max-text.length+' left'}</span>}
      {busy?<button type="button" className="talk-send" aria-label="Stop preview" title="Stop preview" onClick={stop}><Square size={16}/></button>:
        <button type="button" className="talk-send" aria-label="Send message" disabled={invalid} onClick={post}><ArrowUp size={21}/></button>}
    </div>
  </div>
}

function Preview({url,pending,upcoming,loaded,failed,busy,large,toggle,stop,current,design,working,bots}:{
  url:string,pending:string,upcoming?:Revision,loaded:()=>void,failed:()=>void,busy:boolean,large:boolean,toggle:()=>void,stop:()=>void,current?:Revision,design:(ops:Edit[])=>void,working:boolean,bots:Bot[]
}){
  const [designing,setDesigning]=useState(false)
  const [width,setWidth]=useState(0)
  const [space,setSpace]=useState(0)
  const frame=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const node=frame.current!
    if(typeof ResizeObserver==='undefined'){
      const measure=()=>setSpace(node.clientWidth)
      measure()
      window.addEventListener('resize',measure)
      return ()=>window.removeEventListener('resize',measure)
    }
    const observer=new ResizeObserver(([entry])=>setSpace(entry.contentRect.width))
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])
  const scale=width&&space?Math.min(1,space/width):1
  // "Open full site": a small page of ours that shows the draft full size in its own tab.
  // The draft stays inside the same sandboxed frame as here (AI pages are untrusted), so it
  // never runs on Drift's own origin.
  const sandbox='allow-scripts'
  const [full,setFull]=useState('')
  const loadTimer=useRef<number>()
  useEffect(()=>()=>window.clearTimeout(loadTimer.current),[pending])
  const previewLoaded=()=>{
    window.clearTimeout(loadTimer.current)
    if(!upcoming||window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.still==='true'){loaded();return}
    loadTimer.current=window.setTimeout(loaded,1250)
  }
  useEffect(()=>{
    if(!url||!current){setFull('');return}
    const title=(nameOf(current)||'Website').replace(/[<>&"]/g,'')
    const src=current.src
    const page='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      +'<title>'+title+' · Drift preview</title><style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style>'
      +'<iframe title="'+title+'" sandbox="'+sandbox+'" src="'+src+'"></iframe></html>'
    const u=URL.createObjectURL(new Blob([page],{type:'text/html;charset=utf-8'}))
    setFull(u)
    // Long enough for a tab opened from it to load; the draft's own URL lives as long as the chat.
    return ()=>{const old=u;window.setTimeout(()=>URL.revokeObjectURL(old),60000)}
  },[url,sandbox,current])
  const Device=width===390?Smartphone:width===768?Tablet:width?Monitor:Laptop
  const name=nameOf(current)
  const file=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'website'
  return <section className="talk-preview" aria-label="Website preview">
    <div className="talk-bar">
      <label className="talk-size"><Device size={17}/>
        <select aria-label="Preview width" value={width} onChange={e=>setWidth(Number(e.target.value))}>
          <option value="0">Fit window</option><option value="1280">Desktop · 1280</option>
          <option value="768">Tablet · 768</option><option value="390">Phone · 390</option>
        </select><ChevronDown size={14}/>
      </label>
      <div className="talk-tools">
        {current?.doc&&<button className="talk-design" aria-label="Design" aria-expanded={designing} onClick={()=>setDesigning(v=>!v)} title="Style, colors and logo"><Palette size={16}/><span>Design</span></button>}
        {full&&!busy&&<a className="talk-open" href={full} target="_blank" rel="noopener noreferrer" aria-label="Open full site in a new tab" title="See the whole site full size in a new tab"><ExternalLink size={16}/><span>Open full site</span></a>}
        {url&&!busy&&<a download={'drift-'+file+'-v'+current?.id+'.html'} href={url} aria-label="Export HTML" title="Download this draft as an HTML file"><Download size={16}/><span>Export HTML</span></a>}
        <button className="talk-expand" onClick={toggle} aria-label={large?'Shrink preview':'Enlarge preview'} title={large?'Shrink preview':'Enlarge preview'}>
          {large?<Minimize2 size={17}/>:<Maximize2 size={17}/>}
        </button>
      </div>
    </div>
    <div ref={frame} className="talk-frame" aria-busy={busy}>
      {(pending || url) && <iframe key={pending || url} sandbox={sandbox} title="Website draft" referrerPolicy="no-referrer"
        src={pending ? upcoming?.src : current?.src} tabIndex={busy?-1:0}
        onLoad={pending?previewLoaded:undefined} onError={pending?failed:undefined}
        style={{width:width||'100%',height:100/scale+'%',transform:'scale('+scale+')'}}/>}
      {busy&&<div className="talk-loading">
        {upcoming?<WebsiteAssembly doc={upcoming.doc} bots={bots}/>:<BotBuilders label="Preparing your page"/>}
        <button type="button" onClick={stop}>Stop</button>
      </div>}
      {designing&&current?.doc&&<Suspense fallback={null}><DesignPanel doc={current.doc} busy={busy||working} change={design} close={()=>setDesigning(false)}/></Suspense>}
    </div>
  </section>
}

type StudioProps={
  paused?:boolean
  onVisibility:(active:boolean)=>void
  bots:Bot[]
  onBusiness:(id:ChatTarget)=>void
  onSignIn?:()=>void
  resumeBuilder:{current:(()=>void)|null}
  /** Words from an example on the page, for the message box. */
  idea?:{text:string}|null
}

export default function TemplateStudio(props:StudioProps){
  const {user,restoring,leaving,verifying}=useAuth()
  const subject=user?.provider==='google'&&user.verified&&user.sub ? user.sub : null
  // A guest save is explicitly shared with other guests of this browser profile.
  // A pending session must never read either account's draft.
  const locked=restoring||leaving||verifying||!!(user&&!subject)
  return <Studio key={subject?'user:'+subject:'guest'} {...props} subject={subject} locked={locked}/>
}

function Studio({onVisibility,paused=false,subject,locked,bots,onBusiness,onSignIn,resumeBuilder,idea}:StudioProps & {subject:string|null,locked:boolean}){
  const {project,state}=useBrowserProject(subject,locked)
  const resume=useRef<HTMLButtonElement>(null)
  const dialog=useRef<HTMLDialogElement>(null)
  const nextRecipient=useRef<ChatTarget|null>(null)
  const [rechecking,recheck]=useState(false)
  const [checked,setChecked]=useState(false)
  const [attempted,setAttempted]=useState(false)
  const opener=useRef<HTMLElement|null>(null)
  const feed=useRef<HTMLDivElement>(null)
  const [history,setHistory]=useState(empty)
  const [lines,log]=useState<Line[]>([])
  const [job,setJob]=useState<Job|null>(null)
  const [url,setURL]=useState('')
  const [pending,prepare]=useState('')
  const [retry,setRetry]=useState<Job|null>(null)
  const [view,show]=useState<View>('chat')
  const [starting,setStarting]=useState(false)
  const [brief,setBrief]=useState<{text:string;color:ColorChoice}>({text:'',color:''})
  // The brief with everything answered since, tapped or typed. Every send before the first draft uses it, so no answer is lost.
  const [answered,setAnswered]=useState('')
  const wholeBrief=answered||brief.text
  const [parked,setParked]=useState(false)
  const [writing,setWriting]=useState(false)
  const current=starting?undefined:history.pages[history.index]
  const sequence=useRef(0)
  const versions=useRef(0)
  const messages=useRef(0)
  const pool=useRef(new Set<string>())
  const latest=lines.at(-1)
  const [aiOn,setAiOn]=useState(false)
  const [engine,setEngine]=useState<'local'|'cloud'|'workers'|null>(null)
  const [modelLine,setModelLine]=useState('')
  const [needsDraft,setNeedsDraft]=useState(false)
  const [tier,setTier]=useState<SiteTier>('Flow')
  const [automatic,setAutomatic]=useState(PICKER_ENABLED)
  const [cloudStatus,setCloudStatus]=useState<CloudStatus|null>(null)
  const [workerStatus,setWorkerStatus]=useState<AiStatus|null>(null)
  const [checkingModels,setCheckingModels]=useState(false)
  const [handoffError,setHandoffError]=useState('')
  const briefTaken=useRef(false)
  const selection=automatic?resolveSiteTier(tier,cloudStatus,workerStatus,!!subject,!!current?.aiDraft):null
  const ready=automatic?!!selection&&!checkingModels:aiOn
  const disclosure=automatic?(selection?.disclosure??(checkingModels?'Checking free AI availability…':tier+' is unavailable. No AI request will be sent.')):modelLine||(aiOn?(engine==='local'?'On-device AI':'Cloud AI · Sends messages and draft off device'):'No AI ready')
  async function refreshModels(){
    if(!PICKER_ENABLED)return
    setCheckingModels(true)
    try{
      const shared=await import('./intelligence/shared')
      const [cloud,workers]=await Promise.all([shared.cloudStatus(true),shared.workersAiStatus(true)])
      setCloudStatus(cloud);setWorkerStatus(workers)
    }catch{
      setCloudStatus(null);setWorkerStatus(null)
    }finally{setCheckingModels(false)}
  }
  const aiCloud=automatic?!!selection:engine==='workers'||engine==='cloud'
  const picker=useRef<HTMLDivElement>(null)
  const setupTrigger=useRef<HTMLButtonElement|null>(null)
  const [setup,setSetup]=useState(()=>({attempt:0,...setupPanels()}))
  const {CloudPicker,LocalPicker}=setup
  const bridgeRef=useRef<typeof import('./intelligence/localSiteBridge') | null>(null)
  const [aiPanel,setAiPanel]=useState(false)
  const [aiBusy,setAiBusy]=useState(false)
  const aiCtrl=useRef<AbortController|null>(null)
  useEffect(()=>{
    if(!loadBridge)return
    let live=true,off=()=>{}
    loadBridge().then(b=>{
      if(!live)return
      bridgeRef.current=b
      const sync=()=>{setAiOn(b.aiReady());setEngine(b.aiEngine());setModelLine(b.pickedModelLine())}
      sync()
      off=b.onAiChange(sync)
    }).catch(()=>undefined)
    return ()=>{live=false;off();bridgeRef.current?.turnOffPickedModel()}

  },[])
  useEffect(()=>()=>aiCtrl.current?.abort(),[])
  const busy=!!job||aiBusy||rechecking
  // The dashboard reads the page that is open here, saved or not. Memory only.
  useEffect(()=>{setOpenSite(history.pages.length?{docs:history.pages.map(({id,doc})=>({id,doc})),now:Math.max(0,history.index)}:null)},[history])
  const canRestore=!locked&&!lines.length&&!history.pages.length&&!busy
  const unsaved=!!current?.project&&(state.phase!=='saved'||state.attached!==current.project)
  useEffect(()=>{
    if(!unsaved&&state.phase!=='saving')return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[unsaved,state.phase])
  function restore(){
    if(!canRestore||state.phase!=='available'||!state.draft)return
    try{
      const restored=rebuild(state.draft,previewSource)
      open()
      render({history:restored,restore:true,reply:'Restored the editable page from this browser. Manual edits autosave here. Chat was not saved.'})
    }catch{
      open()
      say('Could not preview the saved page. Your browser save is unchanged.')
    }
  }
  const storageControls={state,guest:!subject,busy:busy||locked,clear:()=>void project.clear(()=>true)}
  const stopAll=()=>{if(aiBusy)aiCtrl.current?.abort();else abort()}
  function release(u:string){
    if(u&&pool.current.delete(u))URL.revokeObjectURL(u)
  }
  useEffect(()=>()=>{for(const u of pool.current)release(u)},[])
  function say(text:string,user=false,version?:number,questions?:Question[]){
    const line={key:++messages.current,user,text,version,questions}
    log(prev=>[...prev.slice(-39),line])
  }
  function focusChat(){
    document.getElementById('site-followup')?.focus({preventScroll:true})
  }
  const restoreSetupFocus=useRef(false)
  function closeSetup(){
    restoreSetupFocus.current=true
    setAiPanel(false)
  }
  // A frame callback can fire before React commits removal of the hidden attribute.
  useLayoutEffect(()=>{
    if(aiPanel||!restoreSetupFocus.current)return
    restoreSetupFocus.current=false
    if(!dialog.current?.open)return
    const trigger=setupTrigger.current
    const next=trigger?.isConnected&&!trigger.closest('[hidden]')?trigger:
      Array.from(dialog.current.querySelectorAll<HTMLButtonElement>('[data-open-setup]')).find(b=>!b.disabled&&!b.closest('[hidden]'))
    next?.focus({preventScroll:true})
  },[aiPanel])
  function retrySetup(){
    setSetup(old=>({attempt:old.attempt+1,...setupPanels()}))
    picker.current?.focus()
  }
  function chooseModel(event:{currentTarget:HTMLButtonElement}){
    if(busy)return
    setupTrigger.current=event.currentTarget
    show('chat')
    setAiPanel(true)
  }
  function finishChoice(){
    setAutomatic(false)
    setAiPanel(false)
    if(pendingBrief)setWriting(false)
    requestAnimationFrame(()=>{
      if(!dialog.current?.open)return
      const draft=dialog.current.querySelector<HTMLButtonElement>('.primary-method')
      if(draft&&!draft.closest('[hidden]'))draft.focus()
      else if(dialog.current.querySelector('.brief-actions'))dialog.current.querySelector<HTMLButtonElement>('.brief-actions button')?.focus()
      else if(document.getElementById('site-followup'))focusChat()
      else dialog.current.querySelector<HTMLButtonElement>('.method-options button')?.focus()
    })
  }
  function leaveCloud(){
    setAutomatic(false)
    bridgeRef.current?.turnOffPickedModel()
    if(pendingBrief)setWriting(true)
    setAiPanel(false)
  }
  function open(){
    if(dialog.current?.open)return
    opener.current=document.activeElement as HTMLElement
    dialog.current!.showModal()
    onVisibility(true)
    requestAnimationFrame(()=>{
      if(!dialog.current?.open)return
      if(dialog.current.querySelector('.brief-actions'))dialog.current.querySelector<HTMLButtonElement>('.brief-actions .primary-method')?.focus({preventScroll:true})
      else if(window.innerWidth>860&&document.getElementById('site-followup'))focusChat()
      else dialog.current.querySelector<HTMLButtonElement>('.talk-close')?.focus({preventScroll:true})
    })
  }
  useEffect(()=>{
    resumeBuilder.current=lines.length ? open : null
    return ()=>{resumeBuilder.current=null}
  })
  function switchToBusiness(id:ChatTarget){
    if(busy)return
    nextRecipient.current=id
    dialog.current?.close()
  }
  // Checking only observes an already enabled engine. It never loads a model,
  // grants permission, consumes a credit or resends the brief.
  async function checkAgain(){
    if(busy)return
    setChecked(false)
    recheck(true)
    try{
      await refreshModels()
      const bridge=await loadBridge?.()
      setAiOn(!!bridge?.aiReady())
      setEngine(bridge?.aiEngine()??null)
      setModelLine(bridge?.pickedModelLine()??'')
    }catch{setAiOn(false);setEngine(null);setModelLine('')}
    finally{setChecked(true);recheck(false)}
  }
  function abort(failed=false){
    if(!job)return
    sequence.current++
    release(pending);prepare('');setJob(null)
    show('chat');setRetry(job)
    say(failed?'Preview unavailable. Check browser permissions and try again.':'Stopped. No changes applied.')
    if(dialog.current?.open)requestAnimationFrame(()=>feed.current?.focus({preventScroll:true}))
  }
  function commit(u:string){
    if(!job||!u||pending!==u||!pool.current.has(u))return
    sequence.current++
    release(url);setURL(u);prepare('');setHistory(job.history)
    setStarting(false);setWriting(false);setAiPanel(false)
    if(job.restore){
      versions.current=Math.max(versions.current,...job.history.pages.map(page=>page.id))
      if(!locked)project.attach(job.history.pages[0].project!)
      setNeedsDraft(false)
    } else if(!locked)void project.save(job.history)
    say(job.reply,false,job.history.pages[job.history.index].id);setJob(null)
    if(job.restore)requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>('.talk-expand')?.focus())
  }
  useEffect(()=>{
    if(!job)return
    const token=++sequence.current
    const frame=requestAnimationFrame(()=>{
      if(token!==sequence.current)return
      try{
        const r=job.history.pages[job.history.index]
        const html=r.html
        if(!html)throw new Error('empty revision')
        const u=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
        pool.current.add(u);prepare(u)
      }catch{abort(true)}
    })
    return ()=>cancelAnimationFrame(frame)
  },[job])
  useEffect(()=>{
    if(!pending)return
    const token=sequence.current
    const timer=window.setTimeout(()=>{if(sequence.current===token)abort(true)},12000)
    return ()=>window.clearTimeout(timer)
  },[pending])
  useLayoutEffect(()=>{
    const node=feed.current
    if(!node)return
    if(aiPanel&&picker.current){
      picker.current.focus({preventScroll:true})
      node.scrollTop=picker.current.offsetTop-12
    } else if(starting&&writing){
      const request = Array.from(node.querySelectorAll<HTMLElement>('.talk-me')).at(-1)
      node.scrollTop = request ? request.offsetTop-20 : 0
    } else node.scrollTop=node.scrollHeight
  },[lines,job,view,starting,writing,aiPanel])
  function render(next:Job){
    setRetry(null);show('preview');setJob(next)
  }
  function selectRevision(index:number){
    if(busy||!history.pages[index])return
    if(pendingBrief)setParked(true)
    setStarting(false);setWriting(false);setAiPanel(false)
    if(index!==history.index)render({history:{...history,index},reply:'Showing version '+history.pages[index].id+'.'})
    else {
      show('preview')
      requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>('.talk-expand')?.focus({preventScroll:true}))
    }
  }
  function publishPreview(doc:SiteDocument,html:string,engine:string,reply:string,aiDraft=false){
    const src=previewSource(html)
    if(!src)throw new Error('This page is too large to preview. Reduce the amount of text or artwork.')
    const id=++versions.current
    const manual=aiDraft?undefined:current?.project??id
    const pages=[...history.pages.slice(0,history.index+1),{html,engine,doc,src,aiDraft,id,project:manual}].slice(-16)
    render({history:{pages,index:pages.length-1},reply})
  }

  async function sendAi(request:string,fresh:boolean,color:ColorChoice='',intent:'draft'|'questions'='draft'){
    if(!loadBridge||aiCtrl.current||!ready)return
    let answered=false
    const ctrl=new AbortController()
    aiCtrl.current=ctrl
    setAiBusy(true)
    setNeedsDraft(false)
    setAiPanel(false)
    setWriting(false)
    show('chat')
    try{
      const bridge=await loadBridge()
      if(ctrl.signal.aborted){say('Stopped. No changes applied.');return}
      // Never send to a model that changed between the rendered disclosure and the click.
      if(automatic){
        if(!selection){say('That tier is unavailable. No request was sent.');return}
        const shared=await import('./intelligence/shared')
        if(ctrl.signal.aborted)return
        shared.setPicturesOn(false)
        if(selection.kind==='cloud'){bridge.resetCloudAvailability();shared.setCloudOn(selection.alias)}
        else shared.turnOnWorkersAi({model:selection.alias,label:selection.modelLabel,maxCredits:selection.cap},selection.credits)
      }else if(bridge.aiEngine()!==engine || bridge.pickedModelLine()!==modelLine){
        say('The active model changed. Check the selection before sending again.')
        setAiPanel(true)
        if(fresh)setNeedsDraft(true)
        return
      }
      if(fresh)setAttempted(true)
      // Skills match on everything the owner has said in this chat, so an answer like "Yes, Tuesdays" keeps them. A model on this device gets fewer.
      const helped=choose(switchedOn(readSkills(subject??'guest')),'site',[request,...lines.filter(l=>l.user).map(l=>l.text)].join(' '),aiCloud?undefined:1200)
      const r=await bridge.aiTurn(request,ctrl.signal,fresh,fresh?null:current?.doc??null,color,asRequest(helped),fresh?intent:undefined)
      // Keep the receipt visible even if the preview later fails or is canceled.
      if(r.receipt)say(r.receipt)
      if(ctrl.signal.aborted){
        say(r.kind==='failed'?r.reply:'Stopped. No changes applied.')
        return
      }
      answered=r.kind!=='failed'
      if(answered&&helped.length)say('Skills sent with this request: '+helped.map(x=>x.name).join(', ')+'.')
      if(r.kind==='site') publishPreview(r.doc,r.html,r.engine,r.reply,true)
      else if(r.kind==='questions')say(r.reply,false,undefined,r.questions)
      else {
        say(r.reply)
        if(r.kind==='failed'&&r.pickAgain){
          if(fresh)setNeedsDraft(true)
          if(!automatic)setAiPanel(true)
        }
      }
    }catch{say('The model couldn’t complete that request. Your previous draft is unchanged.')}
    finally{
      if(aiCtrl.current===ctrl){
        if(fresh&&!answered)setNeedsDraft(true)
        aiCtrl.current=null
        setAiBusy(false)
        if(automatic)void refreshModels()
      }
    }
  }

  function design(ops:Edit[]){
    if(!current||busy)return
    try{
      const result=applyEdits(current.doc,ops)
      if(!result.ok) return say('Use plain text and check the length of the section. No changes applied.')
      if(!result.changes.length)return say('That’s already in the preview.')
      const html=renderChecked(result.document)
      publishPreview(result.document,html,'Direct edit',describeChanges(result.changes,result.document),current.aiDraft)
    }catch{say('That change couldn’t be validated. Check your text or color and try again.')}
  }

  function begin(brief:string,color:ColorChoice,resuming=false){
    if(busy||!brief.trim()||brief.length>650)return false
    if(!resuming&&onSignIn&&!subject&&import.meta.env.VITE_OFFLINE_MODE!=='true'){
      if(!saveBrief(brief,color)){setHandoffError('Could not preserve your brief in this tab. Your text is unchanged; try again.');return false}
      setHandoffError('');onSignIn();return true
    }
    if(busy||!brief.trim()||brief.length>650)return false
    if(starting&&writing&&!window.confirm('Start a new brief? The unfinished manual form will be replaced.'))return false
    open()
    setAutomatic(PICKER_ENABLED);setTier('Flow');void refreshModels()
    setRetry(null)
    show('chat')
    setBrief({text:brief,color});setAnswered('');setParked(false)
    setAttempted(false)
    setStarting(true)
    setAiPanel(false)
    setChecked(false)
    setWriting(false)
    setNeedsDraft(true)
    // One user turn. The provider can ask questions only after an explicit send.
    say(brief,true)
    return true
  }

  useEffect(()=>{
    if(locked||briefTaken.current)return
    const saved=readBrief()
    if(saved&&begin(saved.text,saved.color,true)){briefTaken.current=true;consumeBrief(saved)}
  },[locked])
  function refine(){
    void sendAi(brief.text,true,brief.color,'questions')
  }
  function answerQuiz(answers:string){
    const text=answers?wholeBrief+'\n\nMy selected refinements:\n'+answers:wholeBrief
    if(text.length>2000){say('Your answers are too long for one request. Shorten them or build with your original brief.');return}
    if(answers){say(answers,true);setAnswered(text)}
    void sendAi(text,true,brief.color,'draft')
  }
  function send(request:string,field?:Field){
    if(busy||aiPanel)return
    setRetry(null)
    say(request,true)
    if(field&&current)return design([{op:'replaceText',targetId:field.id,field:field.field,value:request}])
    if(current){
      const op=siteCommand(current.doc,request)
      if(op)return design([op])
      if(/^undo[.!]?$/i.test(request))return history.index>0?selectRevision(history.index-1):say('Nothing to undo.')
      if(/^redo[.!]?$/i.test(request))return history.index+1<history.pages.length?selectRevision(history.index+1):say('Nothing to redo.')
    }
    // Before the first draft the AI gets the whole brief again with this reply. As an earlier message it would be cut short.
    if(ready&&pendingBrief){
      const asked=latest?.questions?.map(q=>q.ask).join(' ').slice(0,400)
      const text=wholeBrief+(asked?'\n\nDrift asked: '+asked:'')+'\n\nMy reply: '+request
      if(text.length>2000)return say('Your brief and answers are too long for one request. Shorten that reply, or build with what you said so far.')
      setAnswered(text)
      return void sendAi(text,true,brief.color)
    }
    if(ready)return void sendAi(request,false)
    if(!current)return say('Set up the model or build your page by hand.')
    say('Local editing supports “Headline: your text”, “Make it blue”, “Make it light”, “Make it pink”, “Make it violet” and “Make it dark”. Use Edit text for any section or Design for its look.')
  }
  function switchView(next:View){
    if(next!=='chat')setAiPanel(false)
    show(next)
    if(next==='chat')requestAnimationFrame(()=>focusChat())
  }
  const hasPreview=!!((url&&current)||job)
  const pendingBrief=starting&&!current
  const intake=pendingBrief&&needsDraft&&!writing&&!aiPanel&&!aiBusy&&!job&&!retry
  const answering=pendingBrief&&!needsDraft&&!aiPanel&&!writing&&!aiBusy&&!job
  const modelState=rechecking?'Checking for an enabled model…':
    checkingModels?'Checking which free AI is available…':ready?'Ready to draft. Optional questions are available.':
      checked?'Still unavailable. Your brief is in this tab.':
      attempted?'AI is unavailable. Your original brief is still here.':'No AI model is ready. Your brief is in this tab and hasn’t been sent.'
  return <section id="example" className="tpl-picker" tabIndex={-1} aria-label="Website studio">
    {handoffError&&<p role="alert">{handoffError}</p>}
    <WebsitePrompt busy={busy} paused={paused} send={begin} stop={stopAll} idea={idea}/>
    <div className="studio-caption">
      <p className="talk-note" id="site-disclosure">{modelLine||(aiOn?(aiCloud?'Cloud model active · Sends your brief off device':'On-device model ready'):'Manual editor')} · No publishing</p>
      {!!lines.length&&<button ref={resume} className="talk-return" onClick={open}>Resume website chat</button>}
      {!locked&&<BrowserProjectControls {...storageControls} restore={canRestore?restore:undefined}/>}
    </div>
    <dialog ref={dialog} className="talk workspace-shell" data-intake={intake} data-view={view} data-preview={hasPreview} aria-label="Drift website conversation" aria-describedby="talk-disclosure"
      onCancel={e=>{if(aiPanel){e.preventDefault();closeSetup()}else if(job){e.preventDefault();abort()}else if(view==='large'){e.preventDefault();show('preview')}}}
      onClose={()=>{
        stopAll();setAiPanel(false);show('chat');onVisibility(false)
        const next=nextRecipient.current
        nextRecipient.current=null
        if(next)onBusiness(next)
        else (opener.current?.isConnected&&opener.current!==document.body?opener.current:resume.current)?.focus({preventScroll:true})
      }}>
      <WorkspaceRail bots={bots} current="website" locked={busy} business={switchToBusiness}
        website={()=>{switchView('chat');requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('.brief-actions button,#site-followup,.blank-site input')?.focus())}}/>
      <header>
        <div className="talk-title"><DriftLogo size={24}/><span>{current?nameOf(current):"Website Builder"}</span></div>
        {hasPreview&&<div className="talk-switch" role="group" aria-label="Conversation view">
          <button aria-pressed={view==='chat'} onClick={()=>switchView('chat')}><MessageCircle size={14}/>Chat</button>
          <button aria-pressed={view!=='chat'} onClick={()=>switchView('preview')}><Eye size={15}/>Preview</button>
        </div>}
        <div className="talk-tools">
          {current&&<span className="talk-version">v{current.id}</span>}
          <button aria-label="Undo" title="Undo" onClick={()=>selectRevision(history.index-1)} disabled={busy||!current||history.index<1}><Undo2 size={17}/></button>
          <button aria-label="Redo" title="Redo" onClick={()=>selectRevision(history.index+1)} disabled={busy||!current||history.index+1>=history.pages.length}><Redo2 size={17}/></button>
          <button className="talk-close" aria-label="Close conversation" onClick={()=>dialog.current?.close()}><X size={21}/></button>
        </div>
      </header>
      <div className="talk-feed" ref={feed} tabIndex={0} role="region" aria-label="Messages">
        {intake&&<p className="brief-label">Your website brief</p>}
        <div role="log" aria-label="Conversation" aria-live="polite">
          {lines.map(l=>{
            const index=l.version?history.pages.findIndex(v=>v.id===l.version):-1
            return <div className={l.user?'talk-me':'talk-drift'} key={l.key}>
              {!l.user&&<DriftLogo size={21} showWordmark={false}/>}<div><span className="sr-only">{l.user?'You':'Drift'} · </span>{l.text}
                {l.questions&&<Questions questions={l.questions} active={l.key===latest?.key&&!busy&&!aiPanel&&ready} send={answerQuiz}/>}
                {index>=0&&<button className="talk-restore" disabled={busy} onClick={()=>selectRevision(index)}>
                  {index===history.index?<Check size={14}/>:<Eye size={14}/>}
                  {index===history.index?'Preview':'View'} v{l.version} · {nameOf(history.pages[index])}
                </button>}
              </div></div>
          })}
        </div>
        {intake&&<div className="brief-availability">
          <DriftLogo size={22} showWordmark={false}/>
          <div><strong>Website Builder</strong><p role="status" aria-live="polite">{modelState}</p></div>
        </div>}
        {pendingBrief&&<div className="website-methods" hidden={busy||aiPanel||intake||answering}>
          <div className="method-options">
            <button type="button" aria-pressed={writing} onClick={()=>{leaveCloud();setWriting(true)}}>Build by hand</button>
            {AI_ENABLED&&<button type="button" aria-expanded={aiPanel} data-open-setup="" onClick={chooseModel}>{'More AI options'}</button>}
            {ready&&<button type="button" className="primary-method" onClick={()=>void sendAi(wholeBrief,true,brief.color)}>Draft from my brief</button>}
          </div>
          <div hidden={!writing}>
            <BlankSiteForm key={brief.text} color={brief.color} brief={brief.text} onCreate={(doc,html)=>{
              publishPreview(doc,html,'Manual edit','Created from your text and layout choices. Edit a section or change the design below.')
            }}/>
          </div>
        </div>}
        {AI_ENABLED&&aiPanel&&!busy&&<div className="website-picker" ref={picker} tabIndex={-1} role="region" aria-label="Website model options">
          <div className="picker-top">
            <strong>Website AI</strong>
            <button type="button" onClick={closeSetup}>{writing?'Back to editor':'Back to chat'}</button>
          </div>
          {aiCloud&&<p className="picker-current">{modelLine||'Drift Cloud AI is on.'} <button type="button" onClick={leaveCloud}>Turn off cloud AI</button></p>}
          <SetupBoundary key={setup.attempt} retry={retrySetup}>
          <Suspense fallback={<BotRace small label="Loading the choices"/>}>
            {CloudPicker&&<CloudPicker hasDraft={history.pages.length>0||!!brief.text} aiDraft={!!current?.aiDraft} cloudOn={aiCloud?(modelLine||'Drift Cloud AI'):''} onTurnOn={finishChoice}
              onSignIn={onSignIn&&(()=>{dialog.current?.close();onSignIn()})}/>}
            {!CloudPicker&&LocalPicker&&<LocalPicker/>}
          </Suspense>
          </SetupBoundary>
        </div>}
        {retry&&<button className="talk-retry" onClick={()=>render(retry)}>Try again</button>}
        {job&&<p role="status" className="talk-working">Preparing your preview…</p>}
        {aiBusy&&<div className="talk-working"><BotBuilders label="Waiting for the selected AI" note="Illustration only. No draft has been validated yet."/></div>}
      </div>
      {hasPreview&&<Preview url={current?url:''} current={current} pending={pending} upcoming={job?.history.pages[job.history.index]} busy={!!job} loaded={()=>commit(pending)} failed={()=>abort(true)} stop={()=>abort()} design={ops=>void design(ops)} working={aiBusy} bots={bots}
        large={view==='large'} toggle={()=>show(view==='large'?'preview':'large')}/>}
      <footer>
        {view==='preview'&&latest&&!latest.user&&<button className="talk-latest" aria-live="polite" onClick={()=>switchView('chat')}><DriftLogo showWordmark={false} size={18}/><span>{latest.text}</span></button>}
        {parked&&!starting&&!busy&&!aiPanel&&<div className="brief-actions"><button type="button" onClick={()=>{setParked(false);setRetry(null);setStarting(true);show('chat')}}>Go back to my new brief</button></div>}
        {intake&&<div className="brief-actions" role="group" aria-label="Continue your website brief">
          {ready?<button type="button" className="primary-method" onClick={()=>void sendAi(wholeBrief,true,brief.color)}>{attempted?'Retry brief':'Build my site'}</button>:
            <button type="button" disabled={rechecking} onClick={()=>void checkAgain()}>Check again</button>}
          {ready&&!attempted&&<button type="button" onClick={refine}>Optional questions</button>}
          {AI_ENABLED&&<button type="button" disabled={busy} data-open-setup="" onClick={chooseModel}>More AI options</button>}
          <button type="button" className={!ready?'primary-method':''} disabled={busy} onClick={()=>{
            leaveCloud();setWriting(true)
            requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('.blank-site input')?.focus())
          }}>Build by hand</button>
        </div>}
        {answering&&ready&&<div className="brief-actions"><button type="button" className="primary-method" onClick={()=>void sendAi(wholeBrief,true,brief.color)}>Build with what I said</button></div>}
        {answering&&!ready&&<div className="brief-actions"><p role="status">AI is unavailable. Your conversation is still here.</p>
          {AI_ENABLED&&<button type="button" data-open-setup="" onClick={chooseModel}>Choose AI</button>}
          <button type="button" onClick={()=>setWriting(true)}>Build by hand</button></div>}
        {(!pendingBrief || (!writing&&!needsDraft) || aiBusy) &&
          <div hidden={aiPanel||(answering&&!ready)}><Composer current={current} busy={busy} send={send} stop={stopAll} aiOn={ready}/></div>}
        {PICKER_ENABLED&&!busy&&!aiPanel&&<div className="talk-tier"><label>Model <select aria-label="Website AI tier" value={automatic?tier:'custom'} onChange={e=>{const value=e.currentTarget.value as SiteTier;if(SITE_TIERS.includes(value)){setTier(value);setAutomatic(true);void refreshModels()}}}>{!automatic&&<option value="custom">Custom</option>}{SITE_TIERS.map(t=><option key={t} value={t}>{t}{resolveSiteTier(t,cloudStatus,workerStatus,!!subject,!!current?.aiDraft)?'':' · unavailable'}</option>)}</select></label><button type="button" onClick={()=>void checkAgain()} disabled={checkingModels}>Check availability</button></div>}
        <div className="website-status">
          <p id="talk-disclosure">{disclosure}{automatic&&selection&&pendingBrief?' · Brief estimate: ~'+Math.ceil(new TextEncoder().encode(brief.text).length/4)+' tokens (brief only; not measured usage).':''}{pendingBrief?' · No publishing':current?.project?'':' · Export before leaving'}</p>
          {AI_ENABLED&&!pendingBrief&&!aiPanel&&!busy&&<button type="button" className="model-trigger" data-open-setup="" onClick={chooseModel}>{'More AI options'}</button>}
        </div>
        {current?.project&&!aiPanel&&<BrowserProjectControls {...storageControls} current={current.project} save={()=>void project.save(history,true)}/>}
      </footer>
    </dialog>
  </section>
}
