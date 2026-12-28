// Drive the real TSX event handlers with an in-memory hook host. No DOM,
// provider, browser profile, persisted account, network or local engine.
import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import {galaxyMarks} from '../src/galaxyMarks.ts'
import {markPositions} from '../src/markPositions.ts'
import {BOTS} from '../src/fallbackBots.ts'
import * as skills from '../src/skills/library.ts'
import * as skillStore from '../src/skills/store.ts'
const require=createRequire(import.meta.url)
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const empty=()=>null
function host(){
  let index=0
  const cells=[], effects=[]
  const api={...React,
    useState(init){
      const i=index++
      if(!(i in cells))cells[i]=typeof init==='function'?init():init
      return [cells[i],v=>{cells[i]=typeof v==='function'?v(cells[i]):v}]
    },
    useRef(init){const i=index++;return cells[i]??={current:init}},
    useEffect(fn){effects.push(fn)},useLayoutEffect(){},
  }
  return {api,effects,render(component,props){index=0;effects.length=0;return component(props)}}
}
function compile(name,env,deps={},browser={}){
  const text=source(name+'.tsx')
    .replaceAll('import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED',"'true'")
    .replaceAll('import.meta.env.VITE_DRIFT_FREE_CLOUD_ENABLED',"'false'")
    .replaceAll('import.meta.env.VITE_OFFLINE_MODE',"'true'")
  const code=ts.transpileModule(text,{compilerOptions:{
    jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
  }}).outputText
  const load=id=>{
    if(id==='react')return env.api
    if(['react/jsx-runtime','lucide-react'].includes(id))return require(id)
    if(id in deps)return deps[id]
    if(id.startsWith('.'))return {default:empty}
    throw new Error('unmocked module '+id)
  }
  const exports={}
  new Function('require','exports','window','document','requestAnimationFrame',...Object.keys(browser),code)(
    load,exports,{innerWidth:400,addEventListener(){},removeEventListener(){}},
    {hidden:false,activeElement:null,addEventListener(){},removeEventListener(){},createElement:()=>browser.layer},browser.raf??(()=>0),...Object.values(browser))
  return exports
}
function all(tree){
  const nodes=[]
  function visit(el){
    if(!React.isValidElement(el)||el.props.hidden)return
    nodes.push(el)
    React.Children.forEach(el.props.children,visit)
  }
  visit(tree)
  return nodes
}
const by=(tree,fn)=>all(tree).find(el=>fn(el.props,el))
const button=(tree,label)=>by(tree,(p,e)=>e.type==='button'&&p.children===label)
const brief='  A handmade café site\nWith a ceramics class.  '
const turnCount=tree=>all(tree).filter(e=>e.props.className==='talk-me').length
function studio(fail=false,failAfter=Infinity){
  const env=host(), calls=[], recipients=[]
  let enabled=false
  const bridge={
    aiReady:()=>enabled,aiEngine:()=>enabled?'local':null,pickedModelLine:()=>'',onAiChange:()=>()=>{},
    aiTurn:async(...args)=>{calls.push(args);if(fail||calls.length>failAfter)return {kind:'failed',reply:'Test provider unavailable'};return {kind:'questions',reply:'Mock clarification',questions:[{ask:'Mock fixture',options:['Sample']}]}}
  }
  function Rail(){}
  function Prompt(){}
  const App=compile('TemplateStudio',env,{
    './auth':{useAuth:()=>({user:null})},
    './intelligence/site/briefHandoff':{readBrief:()=>null,saveBrief:()=>true,consumeBrief:()=>true},
    './intelligence/ui/BrowserProject':{useBrowserProject:()=>({project:{},state:{phase:'empty'}}),BrowserProjectControls:empty},
    './skills/library.ts':skills,'./skills/store.ts':skillStore,
    './intelligence/localSiteBridge':bridge,'./WorkspaceRail':{default:Rail},'./WebsitePrompt':{default:Prompt}
  }).default
  const props={bots:BOTS,onVisibility(){},resumeBuilder:{current:null},onBusiness:r=>recipients.push(r)}
  const root=App(props)
  const modal={open:false,showModal(){this.open=true},close(){this.open=false}}
  const render=()=>{
    const tree=env.render(root.type,root.props)
    by(tree,(_,el)=>el.type==='dialog').ref.current=modal
    return tree
  }
  const submit=text=>by(render(),(_,e)=>e.type===Prompt).props.send(text,'violet')
  return {render,modal,calls,submit,recipients,Rail,enable(){enabled=true}}
}
test('Enter passes exact whitespace once. Shift+Enter, IME, repeated keydown and rejected transition keep the request',()=>{
  const env=host(), calls=[]
  const prompt=compile('WebsitePrompt',env).default
  let accept=false
  const field=()=>by(env.render(prompt,{paused:true,send:(text,palette)=>{calls.push({text,palette});return accept}}),p=>p.id==='site-request').props
  field().onChange({target:{value:brief}})
  const enter=opts=>field().onKeyDown({key:'Enter',nativeEvent:{},preventDefault(){},...opts})
  enter({repeat:true});enter({shiftKey:true});enter({nativeEvent:{isComposing:true}});enter({nativeEvent:{keyCode:229}})
  assert.equal(calls.length,0)
  enter({})
  assert.equal(field().value,brief)
  accept=true;calls.length=0;enter({})
  assert.deepEqual(calls,[{text:brief,palette:''}])
  assert.equal(field().value,'')
})
test('Builder starts selected. Rechecking availability and switching recipients never resends the brief',async()=>{
  const a=studio()
  assert.equal(a.submit('   '),false)
  assert.equal(a.submit(brief),true)
  let tree=a.render()
  assert.equal(a.modal.open,true)
  assert.equal(by(tree,(_,el)=>el.type===a.Rail).props.current,'website')
  assert.equal(turnCount(tree),1)
  assert.ok(by(tree,p=>p.role==='status'&&/hasn’t been sent/.test(p.children)))
  button(tree,'Check again').props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  tree=a.render()
  assert.ok(by(tree,p=>p.role==='status'&&/Still unavailable/.test(p.children)))
  by(tree,(_,el)=>el.type===a.Rail).props.business('marketing_bot')
  by(tree,(_,e)=>e.type==='dialog').props.onClose()
  assert.deepEqual(a.recipients,['marketing_bot'])
  assert.equal(turnCount(a.render()),1)
  assert.equal(a.calls.length,0)
})
test('only explicit send calls the mocked enabled bridge, once with the original brief and palette',async()=>{
  const a=studio()
  a.submit(brief)
  a.enable()
  button(a.render(),'Check again').props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(a.calls.length,0)
  const send=button(a.render(),'Build my site')
  send.props.onClick();send.props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(a.calls.length,1)
  const [text,signal,fresh,doc,color,method]=a.calls[0]
  assert.equal(method,'','no skill is on, so none is added')
  assert.equal(text,brief);assert.equal(fresh,true);assert.equal(doc,null);assert.equal(color,'violet')
  assert.equal(signal.aborted,false)
  const after=a.render()
  assert.equal(turnCount(after),1)
  assert.ok(by(after,p=>p.questions?.[0]?.ask==='Mock fixture'))
})
test('rail exposes every bot, independent website and auto choices, keyboard focus without activating',()=>{
  const env=host(), chosen=[]
  const Rail=compile('WorkspaceRail',env,{'./BotAvatar':{default:empty,useTeamLooks:()=>({nameOf:id=>id})}}).default
  const props={bots:BOTS,current:'website',business:id=>chosen.push(id),website:()=>chosen.push('site')}
  const tree=env.render(Rail,props)
  const buttons=all(tree).filter(e=>e.type==='button')
  assert.deepEqual(buttons.map(b=>b.props['data-recipient']),['website','auto','team',...BOTS.map(b=>b.bot_id)])
  assert.deepEqual(buttons.filter(b=>b.props['aria-pressed']),[buttons[0]])
  let focus=0
  const items=buttons.map((_,i)=>({focus(){focus=i}}))
  for(const [key,expected] of [['ArrowLeft',10],['ArrowRight',0],['End',10],['Home',0],['ArrowDown',1]]){
    tree.props.onKeyDown({key,target:items[focus],currentTarget:{querySelectorAll:()=>items},preventDefault(){}})
    assert.equal(focus,expected)
  }
  assert.equal(chosen.length,0)
  buttons.forEach(b=>b.props.onClick())
  assert.deepEqual(chosen,['site','auto','team',...BOTS.map(b=>b.bot_id)])
  assert.ok(all(env.render(Rail,{...props,locked:true})).filter(e=>e.type==='button').every(b=>b.props.disabled))
})
test('37 local SVG marks in both themes, including every company the owner named. No links, remote image references or separate resource tiles',()=>{
  for(const light of [true,false]){
    const marks=galaxyMarks(light)
    const names=marks.map(m=>m.name)
    assert.deepEqual(names.slice(0,9),['GitHub','Google','YouTube','X','Facebook','Mistral AI','Hugging Face','Instagram','TikTok'])
    for(const n of ['Shopify','Wix','Amazon','Netflix','Google Flow','ChatGPT','Claude','Gemini'])assert.ok(names.includes(n),n)
    assert.equal(names.length,37)
    for(const {svg} of marks){
      assert.match(svg,/^<svg .*viewBox=/)
      assert.doesNotMatch(svg,/<script|<image|href=|url\((?!#)|onload=|foreignObject/i)
    }
  }
  assert.doesNotMatch(source('OrbitJourney.tsx'),/google|youtube|orbit-resources/i)
  assert.match(source('workspace-rail.css'),/prefers-reduced-motion:reduce/)
  assert.match(source('workspace-rail.css'),/hover,:focus-visible/)
})
test('original waypoints keep their identities, with adaptive density and no logo overlap throughout motion',()=>{
  for(const [w,h] of [[320,650],[375,740],[400,810],[768,940],[999,680],[1000,680],[1024,650],[1440,880],[1920,1020],[3440,1440]]){
    const marks=markPositions(w,h)
    assert.deepEqual(marks,markPositions(w,h))
    assert.deepEqual(marks.slice(0,7).map(m=>m.icon),[0,1,2,3,4,5,6])
    assert.ok(marks.length>=7 && marks.length<=54)
    if(w===400)assert.ok(marks.length>=20)
    // The owner asked for no duplicate brand logos, so the count is capped by the distinct marks.
    assert.equal(new Set(marks.map(m=>m.icon)).size,marks.length)
    if(w===1440)assert.equal(marks.length,37)
    for(const [i,{x,y,size,drift,icon}] of marks.entries()){
      assert.ok(size>=9&&size<=(w<600?12:14))
      const pad=size/2+drift
      assert.ok(x>pad&&x<w-pad&&y>pad&&y<h-pad)
      for(const b of marks.slice(i+1)){
        // Minimum distance between two centres when each can move in both axes.
        const dx=Math.max(0,Math.abs(x-b.x)-drift-b.drift)
        const dy=Math.max(0,Math.abs(y-b.y)-drift-b.drift)
        assert.ok(Math.hypot(dx,dy)>(size+b.size)/2+16)
        if(icon===b.icon)assert.ok(Math.hypot(dx,dy)>100)
      }
    }
  }
  for(const [w,h] of [[400,780],[1440,860]]){
    const side=Math.min(w*.22,(w-730)/2)
    const expected=w<1000?[
      [w*.13,58],[w*.85,79],[w*.24,h-56],[w*.89,158],[w*.1,140],[w*.72,h-80],[w*.52,h-30]
    ]:[
      [side*.88,h*.28],[w-side*.78,h*.16],[86,h*.61],[w-86,h*.43],[w-side*.93,h*.71],[w*.34,h*.08],[w*.27,h-74]
    ]
    assert.deepEqual(markPositions(w,h).slice(0,7).map(({x,y})=>[x,y]),expected)
  }
})

test('host, heading, composer and expanded restore controls have room through every frame',()=>{
  for(const w of [320,360,390,400,430,640,740,768,820,999,1000,1024,1280,1440,1920,2560]){
    for(const h of [620,720,780,860,1020])for(const extra of [0,185]){
      const rect=(width,top,height,offset=0)=>({left:(w-width)/2+offset,right:(w+width)/2+offset,top,bottom:top+height})
      const heading=h*.4
      const foreground=[rect(w<720?156:211,heading-155,138),rect(Math.min(900,w-32),heading,85),
        rect(Math.min(696,w-30),heading+96,Math.max(136,h-heading-246)+extra)]
      if(w>=740)foreground.push(rect(180,heading-110,42,180))
      const marks=markPositions(w,h+extra,foreground)
      const brands=new Set(marks.map(m=>m.icon))
      assert.ok([0,1,2,3,4,5,6].every(i=>brands.has(i)),'identities at '+w+' × '+h+' + '+extra)
      assert.equal(brands.size,marks.length,'no repeats at '+w+' × '+h+' + '+extra)
      for(const {x,y,drift,size} of marks){
        const pad=drift+size/2+12
        for(const r of foreground)assert.ok(x+pad<=r.left||x-pad>=r.right||y+pad<=r.top||y-pad>=r.bottom)
      }
    }
  }
  assert.deepEqual(markPositions(320,350,[{left:0,top:0,right:320,bottom:350}]),[])
})

test('canvas reuses its images with no discs or shadows, respects motion preferences and leaves sign-in alone',()=>{
  for(const settings of [{},{light:true},{paused:true},{reduced:true},{access:true}]){
    const env=host()
    let raf,painted=[],images=0,maxRadius=0,maxShadow=0
    const ctx=new Proxy({
      createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
      arc:(x,y,r)=>{maxRadius=Math.max(maxRadius,r)},
      set shadowBlur(blur){maxShadow=Math.max(maxShadow,blur)},
      drawImage:(img,...args)=>{
        if(img.src)painted.push([img.src,...args])
        else if(args.length===2)painted=[]
      }
    },{get:(obj,key)=>obj[key]??(()=>{})})
    const layer={getContext:()=>ctx}
    const area={left:24,right:376,top:280,bottom:593}
    const welcome={querySelectorAll:()=>[{getBoundingClientRect:()=>area}]}
    class Observer{constructor(f){this.f=f}observe(){this.f([{isIntersecting:true}])}disconnect(){}}
    const {Network}=compile('Sky',env,{'./galaxyMarks.ts':{galaxyMarks},'./markPositions.ts':{markPositions}},
      {layer,Image:class{constructor(){images++}complete=true;naturalWidth=128},devicePixelRatio:2,ResizeObserver:Observer,IntersectionObserver:Observer,
        cancelAnimationFrame(){},raf:f=>{raf=f;return 1}})
    const canvas=env.render(Network,{light:false,paused:false,reduced:false,...settings})
    assert.equal(canvas.props['aria-hidden'],'true')
    canvas.ref.current={...layer,clientWidth:400,clientHeight:780,getBoundingClientRect:()=>({left:0,top:0}),
      parentElement:{dataset:{},parentElement:{querySelector:()=>welcome}}}
    const cleanup=env.effects[0]()
    const expected=settings.access?[]:markPositions(400,780,[area])
    assert.equal(painted.length,expected.length)
    assert.equal(images,settings.access?0:37)
    if(!settings.access){
      assert.equal(new Set(painted.map(p=>p[0])).size,painted.length)
      assert.ok(maxRadius<=2)
      assert.equal(maxShadow,0)
      assert.deepEqual(painted.map(p=>p.slice(-2)),expected.map(m=>[m.size*2,m.size*2]))
    }
    if(settings.paused||settings.reduced)assert.equal(raf,undefined)
    else if(!settings.access){
      const previous=painted
      raf(performance.now()+500)
      assert.equal(painted.length,expected.length)
      assert.notDeepEqual(painted,previous)
      assert.equal(images,37)
    }
    cleanup()
  }
})

test('provider failure preserves the turn, explicit retry sends the same brief without a second user bubble',async()=>{
  const a=studio(true)
  a.submit(brief)
  a.enable()
  button(a.render(),'Check again').props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  button(a.render(),'Build my site').props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(a.calls.length,1)
  assert.equal(turnCount(a.render()),1)
  button(a.render(),'Retry brief').props.onClick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(a.calls.map(call=>call[0]),[brief,brief])
  assert.equal(turnCount(a.render()),1)
})

test('a failed build after the quiz retries with every chosen answer, more than once, and a new brief starts clean',async()=>{
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const a=studio(false,1)
  a.submit(brief);a.enable()
  button(a.render(),'Check again').props.onClick();await settle()
  button(a.render(),'Optional questions').props.onClick();await settle()
  assert.equal(a.calls.length,1);assert.equal(a.calls[0][0],brief)
  const quiz=()=>by(a.render(),p=>p.questions?.[0]?.ask==='Mock fixture')
  quiz().props.send('- Mock fixture Sample\n- Second Own words');await settle()
  const full=brief+'\n\nMy selected refinements:\n- Mock fixture Sample\n- Second Own words'
  assert.equal(a.calls[1][0],full)
  const turns=turnCount(a.render())
  button(a.render(),'Retry brief').props.onClick();await settle()
  button(a.render(),'Retry brief').props.onClick();await settle()
  assert.deepEqual(a.calls.slice(1).map(c=>c[0]),[full,full,full])
  assert.equal(turnCount(a.render()),turns,'a retry adds no second bubble')
  a.submit('A different shop')
  button(a.render(),'Check again')?.props.onClick();await settle()
  button(a.render(),'Build my site').props.onClick();await settle()
  assert.equal(a.calls.at(-1)[0],'A different shop')
})

test('skipping the quiz retries the brief as it was typed',async()=>{
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const a=studio(false,1)
  a.submit(brief);a.enable()
  button(a.render(),'Check again').props.onClick();await settle()
  button(a.render(),'Optional questions').props.onClick();await settle()
  by(a.render(),p=>p.questions?.[0]?.ask==='Mock fixture').props.send('');await settle()
  button(a.render(),'Retry brief').props.onClick();await settle()
  assert.deepEqual(a.calls.map(c=>c[0]),[brief,brief,brief])
})

test('a typed answer goes with the whole brief, is kept by every later send, and a second set of questions adds to it',async()=>{
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const a=studio(false,3), long='A pottery studio. '+'We fire twice a week. '.repeat(25)+'Always call it Clay & Cup.'
  assert.ok(long.length>500&&long.length<=650)
  a.submit(long);a.enable()
  button(a.render(),'Check again').props.onClick();await settle()
  button(a.render(),'Optional questions').props.onClick();await settle()
  const box=()=>by(a.render(),p=>typeof p.send==='function'&&'aiOn' in p)
  box().props.send('Open Tuesdays, mugs from $12');await settle()
  const first=long+'\n\nDrift asked: Mock fixture\n\nMy reply: Open Tuesdays, mugs from $12'
  assert.equal(a.calls[1][0],first);assert.equal(a.calls[1][2],true,'as a first draft, not as a later message that would be cut')
  by(a.render(),p=>p.questions?.[0]?.ask==='Mock fixture'&&p.active).props.send('- Mock fixture Sample');await settle()
  const both=first+'\n\nMy selected refinements:\n- Mock fixture Sample'
  assert.equal(a.calls[2][0],both)
  button(a.render(),'Build with what I said').props.onClick();await settle()
  button(a.render(),'Retry brief').props.onClick();await settle()
  assert.deepEqual(a.calls.slice(3).map(c=>c[0]),[both,both])
})

test('a reply that makes the request too long is not sent and says so',async()=>{
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const a=studio()
  a.submit(brief);a.enable()
  button(a.render(),'Check again').props.onClick();await settle()
  button(a.render(),'Optional questions').props.onClick();await settle()
  by(a.render(),p=>typeof p.send==='function'&&'aiOn' in p).props.send('x'.repeat(2000));await settle()
  assert.equal(a.calls.length,1)
  assert.match(all(a.render()).flatMap(e=>React.Children.toArray(e.props.children)).filter(c=>typeof c==='string').join('|'),/too long for one request/)
  button(a.render(),'Build with what I said').props.onClick();await settle()
  assert.equal(a.calls[1][0],brief)
})
