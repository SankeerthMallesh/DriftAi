import {Suspense, lazy, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUp, ArrowUpRight, Check, ChevronDown, Download, Pencil, X, Undo2, Redo2, Square, Maximize2, Minimize2, Monitor, Smartphone, Tablet, MessageCircle, Eye, Laptop, ExternalLink} from 'lucide-react'
import {fields, siteHTML, templates, thumbnail} from './siteTemplates'
import {respond, type Page} from './siteChat'
import DriftLogo from './DriftLogo'
import SiteBoundary from './sites/SiteBoundary'
import './template-studio.css'

// The server-backed builder is separate from the local templates and off unless this build opts in.
// Even then it appears only when the server says it is ready; it never replaces or silently backs up the local flow.
const SiteBuilder = import.meta.env.VITE_SITE_BUILDER_ENABLED === 'true' ? lazy(() => import('./sites/SiteBuilder')) : null
// Drift Intelligence: free on-device AI for this chat. Off (and not even bundled) unless the build opts in.
// The person turns it on and downloads the model explicitly; until then the local templates answer as before.
const AI_ENABLED = import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED === 'true'
const loadBridge = AI_ENABLED ? () => import('./intelligence/templateBridge') : null
const TemplateAiPanel = AI_ENABLED ? lazy(() => import('./intelligence/ui/TemplateAiPanel')) : null

type Question={ask:string,options:string[]}
type Line={key:number,user:boolean,text:string,version?:number,questions?:Question[]}
const SKIP='Just build it with what I gave you.'
/** Drift's questions before the first draft: tap answers (several allowed), or type one. */
function Questions({questions,active,send}:{questions:Question[],active:boolean,send:(text:string)=>void}){
  const [picked,setPicked]=useState<string[][]>(()=>questions.map(()=>[]))
  const [typed,setTyped]=useState<string[]>(()=>questions.map(()=>''))
  const toggle=(q:number,o:string)=>setPicked(p=>p.map((a,i)=>i!==q?a:a.includes(o)?a.filter(x=>x!==o):[...a,o]))
  const answers=questions.map((q,i)=>[...picked[i],typed[i].trim()].filter(Boolean)).map((a,i)=>a.length?`- ${questions[i].ask} ${a.join(', ')}`:'').filter(Boolean)
  return <div className="talk-questions">
    {questions.map((q,i)=><fieldset key={i} disabled={!active}>
      <legend>{q.ask}</legend>
      <div className="talk-chips">{q.options.map(o=><button type="button" key={o} aria-pressed={picked[i].includes(o)} onClick={()=>toggle(i,o)}>{picked[i].includes(o)&&<Check size={13}/>}{o}</button>)}</div>
      <input aria-label={`Your own answer: ${q.ask}`} placeholder="Or type your own" value={typed[i]} maxLength={160} onChange={e=>{const v=e.target.value;setTyped(t=>t.map((x,j)=>j===i?v:x))}}/>
    </fieldset>)}
    {active&&<div className="talk-q-actions">
      <button type="button" className="talk-q-build" onClick={()=>send(answers.length?`My answers:\n${answers.join('\n')}\nNow build the site.`:SKIP)}>{answers.length?'Build my site':'Build with what I said'}</button>
      {answers.length>0&&<button type="button" className="talk-q-skip" onClick={()=>send(SKIP)}>Skip questions</button>}
    </div>}
  </div>
}
type Revision={page?:Page,id:number,anchor:string,ai?:{html:string,name:string,engine?:string}}
const nameOf=(r?:Revision)=>r?.ai?.name||r?.page?.copy.name||'website'
// Only built-in fragments can scroll a preview. No user text goes into a URL.
function sectionForEdit(before:Page|undefined,after:Page){
  if(!before||before.id!==after.id||before.genre!==after.genre)return ''
  const changed=fields.find(([k])=>before.copy[k]!==after.copy[k])?.[0]
  if(changed==='details')return '#visit'
  if(changed==='story')return '#story'
  return changed&&/^(item|body)/.test(changed)?'#offer':''
}
type Timeline={pages:Revision[],index:number}
type Job={history:Timeline,reply:string}
type View='preview'|'chat'|'large'
type Field=typeof fields[number]
const cards=templates.map(t=>({...t,image:thumbnail(t.id)}))
const empty:Timeline={pages:[],index:-1}
const units=['Coffee shop','Ceramics','Photography']


function Composer({busy,send,stop,initial=false,current,engine,changeAi}:{
  busy:boolean,send:(text:string,field?:Field)=>void,stop:()=>void,initial?:boolean,current?:Revision,engine?:string,changeAi?:()=>void
}){
  const [draft,write]=useState('')
  const [edit,setEdit]=useState<{field:Field,version:number,value:string}>()
  const box=useRef<HTMLTextAreaElement>(null)
  const label=initial?'Describe your website':'Message Drift'
  const target=edit?.version===current?.id?edit:undefined
  const text=target?target.value:draft
  const max=target?target.field[2]:650
  const invalid=!text.trim()||text.length>max
  useLayoutEffect(()=>{
    const el=box.current
    if(!el)return
    el.style.height='auto'
    if(el.scrollHeight)el.style.height=el.scrollHeight+'px'
  },[text])
  useEffect(()=>{setEdit(undefined)},[current?.id])
  function post(){
    if(invalid||busy)return
    send(text.trim(),target?.field)
    setEdit(undefined)
    if(!target)write('')
    if(!initial){
      if(window.innerWidth<=860)box.current?.blur()
      else box.current?.focus({preventScroll:true})
    }
  }
  function cancel(){
    setEdit(undefined)
    box.current?.focus({preventScroll:true})
  }
  return <div className="talk-box">
    {target&&<button type="button" className="talk-target" onClick={cancel} aria-label="Cancel field selection">{target.field[1]}<X size={14}/></button>}
    <textarea ref={box} id={initial?'site-request':'site-followup'} rows={initial?2:1} aria-label={target?.field[1]||label}
      aria-describedby={initial?'site-disclosure':'talk-disclosure'} aria-invalid={text.length>max}
      placeholder={target?'Type the replacement text…':initial?'Make a website for a café called Juniper…':current&&(!engine||current.ai)?'Ask for a change…':'Describe a website…'}
      onChange={e=>target?setEdit({...target,value:e.currentTarget.value}):write(e.currentTarget.value)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
        if(e.key==='Escape'&&target){e.preventDefault();e.stopPropagation();cancel()}
        if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!e.repeat)post()}
      }} value={text}/>
    <div className="talk-sendrow">
      <span className="talk-left">{initial?<span className="talk-free"><DriftLogo size={18} showWordmark={false}/> Start free</span>:current?.page?<label className="talk-fields"><Pencil size={14}/> Edit by message <ChevronDown size={14}/>
        <select disabled={busy} aria-label="Edit by message" value="" onChange={e=>{
          const field=fields.find(f=>f[1]===e.currentTarget.value)
          if(!field)return
          setEdit({field,value:current.page!.copy[field[0]],version:current.id})
          box.current?.focus({preventScroll:true})
          requestAnimationFrame(()=>box.current?.select())
        }}>
          <option value="">Choose text to replace</option>
          {fields.map(([key,name])=><option key={key} value={name}>{name}</option>)}
        </select></label>:<span>{engine??'Local templates'}</span>}
        {!initial&&current?.page&&engine&&<span>{engine}</span>}
        {!initial&&engine&&changeAi&&!busy&&<button type="button" className="drift-ai-link" id="talk-change-ai" onClick={changeAi}>Change AI</button>}</span>
      {text.length>=max-30&&<span className="talk-count" role="status">{text.length>max?(text.length-max)+' over':max-text.length+' left'}</span>}
      {busy?<button type="button" className="talk-send" aria-label="Stop preview" title="Stop preview" onClick={stop}><Square size={16}/></button>:
        <button type="button" className="talk-send" aria-label={initial?'Send website request':'Send message'} disabled={invalid} onClick={post}><ArrowUp size={21}/></button>}
    </div>
  </div>
}

function Preview({url,pending,loaded,failed,busy,large,toggle,stop,current,upcoming}:{
  url:string,pending:string,loaded:()=>void,failed:()=>void,busy:boolean,large:boolean,toggle:()=>void,stop:()=>void,current?:Revision,upcoming?:Revision
}){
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
  const sandbox=current?.ai?'allow-scripts':''
  const [full,setFull]=useState('')
  useEffect(()=>{
    if(!url){setFull('');return}
    const title=(nameOf(current)||'Website').replace(/[<>&"]/g,'')
    const src=(url+(current?.anchor||'')).replace(/"/g,'%22')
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
        {full&&!busy&&<a className="talk-open" href={full} target="_blank" rel="noopener noreferrer" aria-label="Open full site in a new tab" title="See the whole site full size in a new tab"><ExternalLink size={16}/><span>Open full site</span></a>}
        {url&&!busy&&<a download={'drift-'+file+'-v'+current?.id+'.html'} href={url} aria-label="Export HTML" title="Download this draft as an HTML file"><Download size={16}/><span>Export HTML</span></a>}
        <button className="talk-expand" onClick={toggle} aria-label={large?'Shrink preview':'Enlarge preview'} title={large?'Shrink preview':'Enlarge preview'}>
          {large?<Minimize2 size={17}/>:<Maximize2 size={17}/>}
        </button>
      </div>
    </div>
    <div ref={frame} className="talk-frame" aria-busy={busy}>
      {[url,pending].filter(Boolean).map(u=><iframe key={u} sandbox={(u===pending?upcoming:current)?.ai?'allow-scripts':''} title="Website draft" src={u+((u===pending?upcoming:current)?.anchor||'')}
        hidden={u!==url||busy} onLoad={u===pending?loaded:undefined} onError={u===pending?failed:undefined}
        style={{width:width||'100%',height:100/scale+'%',transform:'scale('+scale+')'}}/>)}
      {busy&&<div className="talk-loading">
        <DriftLogo showWordmark={false} size={36}/>
        <span role="status">{pending?'Opening preview…':'Preparing your page…'}</span>
        <div aria-hidden="true"/>
        <button type="button" onClick={stop}>Stop</button>
      </div>}
    </div>
  </section>
}

export default function TemplateStudio({onVisibility,onSignIn}:{onVisibility:(active:boolean)=>void,onSignIn?:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const opener=useRef<HTMLElement|null>(null)
  const feed=useRef<HTMLDivElement>(null)
  const [history,setHistory]=useState(empty)
  const [lines,log]=useState<Line[]>([])
  const [job,setJob]=useState<Job|null>(null)
  const [url,setURL]=useState('')
  const [pending,prepare]=useState('')
  const [retry,setRetry]=useState<Job|null>(null)
  const [view,show]=useState<View>('chat')
  const current=history.pages[history.index]
  const sequence=useRef(0)
  const versions=useRef(0)
  const messages=useRef(0)
  const pool=useRef(new Set<string>())
  const latest=lines.at(-1)
  const [aiOn,setAiOn]=useState(false)
  const [aiKind,setAiKind]=useState<'workers'|'cloud'|'local'|null>(null)
  const [aiLine,setAiLine]=useState('')
  const [aiName,setAiName]=useState('')
  const [aiPanel,setAiPanel]=useState(false)
  // The person asked to choose again while an AI is on.
  const [aiPick,setAiPick]=useState(false)
  const aiWas=useRef<string|null>(null)
  const aiCloud=aiKind==='cloud'||aiKind==='workers'
  const [aiBusy,setAiBusy]=useState(false)
  const [aiNote,setAiNote]=useState('')
  const aiCtrl=useRef<AbortController|null>(null)
  // Once the choices have been opened, keep following AI changes even while they are hidden
  // (an on-device download can finish in the background).
  const [aiLive,setAiLive]=useState(false)
  useEffect(()=>{if(aiPanel)setAiLive(true)},[aiPanel])
  useEffect(()=>{
    if(!aiLive||!loadBridge)return
    let live=true,off=()=>{}
    loadBridge().then(b=>{if(!live)return;const sync=()=>{const kind=b.aiEngine();setAiOn(b.aiReady());setAiKind(kind);setAiLine(b.aiLine());setAiName(b.aiName());if(kind!==aiWas.current){aiWas.current=kind;setAiPick(false)}};sync();off=b.onAiChange(sync)}).catch(()=>undefined)
    return ()=>{live=false;off()}
  },[aiLive])
  useEffect(()=>()=>aiCtrl.current?.abort(),[])
  const busy=!!job||aiBusy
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
  function open(){
    if(dialog.current?.open)return
    opener.current=document.activeElement as HTMLElement
    dialog.current!.showModal()
    onVisibility(true)
    requestAnimationFrame(()=>{
      if(!dialog.current?.open)return
      if(feed.current)feed.current.scrollTop=feed.current.scrollHeight
      if(window.innerWidth>860)focusChat()
      else dialog.current.querySelector<HTMLButtonElement>('.talk-close')?.focus({preventScroll:true})
    })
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
    say(job.reply,false,job.history.pages[job.history.index].id);setJob(null)
  }
  useEffect(()=>{
    if(!job)return
    const token=++sequence.current
    const frame=requestAnimationFrame(()=>{
      if(token!==sequence.current)return
      try{
        const r=job.history.pages[job.history.index]
        const p=r.page
        const html=r.ai?r.ai.html:p?siteHTML(p.id,p.copy,p.shade,p.general,p.genre):''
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
    if(feed.current)feed.current.scrollTop=feed.current.scrollHeight
  },[lines,job,view])
  // The AI options open under the messages and take room: keep the newest message in view.
  useEffect(()=>{
    const el=feed.current
    if(!el||typeof ResizeObserver==='undefined')return
    let atEnd=true
    const where=()=>{atEnd=el.scrollHeight-el.scrollTop-el.clientHeight<8}
    const pin=new ResizeObserver(()=>{if(atEnd)el.scrollTop=el.scrollHeight})
    el.addEventListener('scroll',where,{passive:true})
    pin.observe(el)
    return ()=>{pin.disconnect();el.removeEventListener('scroll',where)}
  },[])
  function render(next:Job){
    setRetry(null);show('preview');setJob(next)
  }
  function selectRevision(index:number){
    if(job||!history.pages[index])return
    if(index!==history.index)render({history:{...history,index},reply:'Showing version '+history.pages[index].id+'.'})
    else {
      show('preview')
      requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>('.talk-expand')?.focus({preventScroll:true}))
    }
  }
  async function sendAi(request:string,fresh:boolean){
    const bridge=await loadBridge!()
    let again=false
    const ctrl=new AbortController()
    aiCtrl.current=ctrl;setAiBusy(true);show('chat')
    try{
      const r=await bridge.aiTurn(request,ctrl.signal,fresh)
      // The picked AI switched itself off (no credits, signed out): show the choices again.
      again=r.kind==='failed'&&!!r.pickAgain
      if(r.kind==='site'){
        const pages=[...history.pages.slice(0,history.index+1),{ai:{html:r.html,name:r.name,engine:r.engine},id:++versions.current,anchor:''}].slice(-16)
        render({history:{pages,index:pages.length-1},reply:r.reply})
        // Then real pictures, as their own version (undo goes back to the illustrations).
        const pics=await bridge.aiPictures(ctrl.signal,(d,t)=>setAiNote(`Making pictures… ${d} of ${t}`)).catch(()=>null)
        setAiNote('')
        if(pics&&pics.html&&!ctrl.signal.aborted){
          const more=[...pages,{ai:{html:pics.html,name:pics.name,engine:r.engine+' + free image AI'},id:++versions.current,anchor:''}].slice(-16)
          render({history:{pages:more,index:more.length-1},reply:pics.reply})
        }else if(pics&&pics.reply)say(pics.reply)
      }else if(r.kind==='questions')say(r.reply,false,undefined,r.questions)
      else say(r.reply)
    }catch{say('Drift AI stopped unexpectedly. Nothing was changed.')}
    finally{aiCtrl.current=null;setAiBusy(false);setAiOn(bridge.aiReady());setAiKind(bridge.aiEngine());setAiLine(bridge.aiLine());setAiName(bridge.aiName());if(again){setAiPanel(true);setAiPick(true)}}
  }
  // Keyboard focus follows the choices: into them when they open, back to the message box when they close.
  const focusChoices=()=>requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('.drift-ai-now button, .drift-ai-panel input:not(:disabled), .drift-ai-panel button')?.focus({preventScroll:true}))
  const closeChoices=()=>{setAiPick(false);requestAnimationFrame(()=>focusChat())}
  // Opens the choices. Nothing changes until the person turns another AI on, or this one off.
  function chooseAi(){
    show('chat');setAiPanel(true);setAiPick(true);focusChoices()
  }
  async function cloudsOff(){
    const bridge=await loadBridge!()
    bridge.aiCloudsOff()
    setAiOn(bridge.aiReady());setAiKind(bridge.aiEngine());setAiLine(bridge.aiLine());setAiName(bridge.aiName())
    // With the on-device model loaded the choices close; otherwise they stay, with no AI on.
    if(bridge.aiReady())closeChoices();else focusChoices()
  }
  function send(request:string,field?:Field,fresh=false){
    if(job||aiBusy)return
    if(!field&&aiOn&&loadBridge){
      open();setRetry(null);setAiPick(false);say(request,true)
      // A template draft can't be edited by the AI, so the first AI message starts a new site.
      void sendAi(request,fresh||!current?.ai)
      return
    }
    open();setRetry(null);say(field?field[1]+': '+request:request,true)
    // A homepage request never inherits a previous site's copy or palette.
    // The last 16 completed versions remain reachable with undo and redo.
    if(field&&current?.page&&request===current.page.copy[field[0]]){
      show('chat');return say('That’s already in the preview.')
    }
    const {page,step,reply}=field&&current?.page
      ?{page:{...current.page,copy:{...current.page.copy,[field[0]]:request}},step:undefined,reply:field[1]+' updated.'}
      :respond(request,fresh?undefined:current?.page)
    if(step){
      const index=history.index+step
      if(!history.pages[index]){show('chat');return say('No more changes in that direction.')}
      render({history:{...history,index},reply})
    }else if(page){
      const anchor=fresh?'':sectionForEdit(current?.page,page)
      const pages=[...history.pages.slice(0,history.index+1),{page,id:++versions.current,anchor}].slice(-16)
      render({history:{pages,index:pages.length-1},reply})
    }else {show('chat');say(reply)}
  }
  function switchView(next:View){
    show(next)
    if(next==='chat')requestAnimationFrame(()=>focusChat())
  }
  const hasPreview=!!(url||job)
  return <section id="example" className="tpl-picker" tabIndex={-1} aria-label="Start free">
    <Composer initial busy={false} send={text=>send(text,undefined,true)} stop={()=>{}}/>
    <div className="talk-prompts" role="group" aria-label="Start with a fictional example">
      {cards.map((t,i)=><button key={t.id} aria-haspopup="dialog" aria-label={t.name+' · '+units[i]} title={t.prompt} onClick={()=>send(t.prompt,undefined,true)}>
        <img alt="" src={t.image} width="36" height="30"/>{units[i]}<ArrowUpRight size={14}/></button>)}
    </div>
    <p className="talk-note" id="site-disclosure">{aiOn?(aiKind==='workers'?'Drift AI · Your messages go to Cloudflare’s AI and use trial credits · No publishing':aiKind==='cloud'?'Drift Cloud AI (free) · Your messages go to the cloud model · No publishing':'On-device AI · Your words stay on this device · No publishing'):'No account needed. Pages are made in your browser and nothing goes online.'}</p>
    {TemplateAiPanel&&!aiOn&&<button type="button" className="talk-return drift-ai-open" onClick={()=>{setAiPanel(true);open()}}>Use free Drift AI →</button>}
    {SiteBuilder&&<SiteBoundary><Suspense fallback={null}><SiteBuilder/></Suspense></SiteBoundary>}
    {!!lines.length&&<button className="talk-return" onClick={open}>Continue conversation →</button>}
    <dialog ref={dialog} className="talk" data-view={view} data-preview={hasPreview} aria-label="Drift website conversation" aria-describedby="talk-disclosure"
      onCancel={e=>{if(job){e.preventDefault();abort()}else if(view==='large'){e.preventDefault();show('preview')}}}
      onClose={()=>{abort();show('chat');onVisibility(false);opener.current?.focus({preventScroll:true})}}>
      <header>
        <div className="talk-title"><DriftLogo size={24}/>{current&&<span>{nameOf(current)}</span>}</div>
        {hasPreview&&<div className="talk-switch" role="group" aria-label="Conversation view">
          <button aria-pressed={view==='chat'} onClick={()=>switchView('chat')}><MessageCircle size={14}/>Chat</button>
          <button aria-pressed={view!=='chat'} onClick={()=>switchView('preview')}><Eye size={15}/>Preview</button>
        </div>}
        <div className="talk-tools">
          {current&&<span className="talk-version">v{current.id}</span>}
          <button aria-label="Undo" title="Undo" onClick={()=>selectRevision(history.index-1)} disabled={busy||history.index<1}><Undo2 size={17}/></button>
          <button aria-label="Redo" title="Redo" onClick={()=>selectRevision(history.index+1)} disabled={busy||history.index+1>=history.pages.length}><Redo2 size={17}/></button>
          <button className="talk-close" aria-label="Close conversation" onClick={()=>dialog.current?.close()}><X size={21}/></button>
        </div>
      </header>
      <div className="talk-feed" ref={feed} tabIndex={0} role="region" aria-label="Messages">
        <div role="log" aria-label="Conversation" aria-live="polite">
          {lines.map(l=>{
            const index=l.version?history.pages.findIndex(v=>v.id===l.version):-1
            return <div className={l.user?'talk-me':'talk-drift'} key={l.key}>
              {!l.user&&<DriftLogo size={21} showWordmark={false}/>}<div><span className="sr-only">{l.user?'You':'Drift'} · </span>{l.text}
                {l.questions&&<Questions questions={l.questions} active={l.key===latest?.key&&!busy} send={t=>send(t)}/>}
                {index>=0&&<button className="talk-restore" disabled={!!job} onClick={()=>selectRevision(index)}>
                  {index===history.index?<Check size={14}/>:<Eye size={14}/>}
                  {index===history.index?'Preview':'View'} v{l.version} · {nameOf(history.pages[index])}
                </button>}
              </div></div>
          })}
        </div>
        {retry&&<button className="talk-retry" onClick={()=>render(retry)}>Try again</button>}
        {job&&<p role="status" className="talk-working">Preparing your preview…</p>}
        {aiBusy&&<p role="status" className="talk-working">{aiCloud?'Writing your site…':'Writing your site on this device… this can take a minute.'}</p>}
      </div>
      {hasPreview&&<Preview url={url} current={current} upcoming={job?.history.pages[job.history.index]} pending={pending} busy={!!job} loaded={()=>commit(pending)} failed={()=>abort(true)} stop={()=>abort()}
        large={view==='large'} toggle={()=>show(view==='large'?'preview':'large')}/>}
      <footer>
        {view==='preview'&&latest&&!latest.user&&<button className="talk-latest" aria-live="polite" onClick={()=>switchView('chat')}><DriftLogo showWordmark={false} size={18}/><span>{latest.text}</span></button>}
        {current?.page&&!busy&&!retry&&history.pages.length===1&&aiKind!=='workers'&&<div className="talk-hints"><button onClick={()=>send(current.page!.shade==='dark'?'Make it light':'Make it dark')}>{current.page.shade==='dark'?'Make it light':'Make it dark'}</button><button onClick={()=>send('What are the colors?')}>Show colors</button></div>}
        {TemplateAiPanel&&aiPanel&&aiOn&&aiPick&&!aiBusy&&<p className="drift-ai-now"><span id="drift-ai-now-name">{aiName} is on.</span> <button type="button" className="drift-ai-link" aria-describedby="drift-ai-now-name" onClick={closeChoices}>Keep it</button>{aiCloud&&<> · <button type="button" className="drift-ai-link" aria-describedby="drift-ai-now-name" onClick={()=>void cloudsOff()}>Turn it off</button></>}</p>}
        {TemplateAiPanel&&aiPanel&&!aiOn&&!aiBusy&&<p className="drift-ai-now"><span id="drift-ai-now-name">No AI is on.</span> <button type="button" className="drift-ai-link" aria-describedby="drift-ai-now-name" onClick={()=>{setAiPanel(false);requestAnimationFrame(()=>focusChat())}}>Hide the AI choices</button></p>}
        {TemplateAiPanel&&aiPanel&&(!aiOn||aiPick)&&!aiBusy&&<Suspense fallback={null}><TemplateAiPanel hasDraft={history.pages.length>0} aiDraft={!!current?.ai} cloudOn={aiCloud?aiName:''} onTurnOn={closeChoices} onSignIn={onSignIn&&(()=>{dialog.current?.close();onSignIn()})}/></Suspense>}
        <Composer current={current} busy={busy} send={send} stop={stopAll} engine={aiOn?(aiName||'Drift AI'):undefined} changeAi={TemplateAiPanel&&aiOn&&!aiPick?chooseAi:undefined}/>
        <p id="talk-disclosure">{aiNote?aiNote:aiOn?(aiKind==='workers'?(aiLine||'Drift AI on Cloudflare')+' · Export before leaving':aiKind==='cloud'?'Drift Cloud AI · Messages go to the cloud model · Export before leaving':'On-device AI · Nothing leaves this device · Export before leaving'):'Local templates · No AI or publishing · Export before leaving'}
          {TemplateAiPanel&&!aiOn&&!aiPanel&&<> · <button type="button" className="drift-ai-link" onClick={()=>setAiPanel(true)}>Use free Drift AI</button></>}</p>
      </footer>
    </dialog>
  </section>
}
