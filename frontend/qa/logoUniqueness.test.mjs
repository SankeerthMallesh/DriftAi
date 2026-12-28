// Each brand logo is drawn at most once in any frame. Runs the real Branches drawing code on a recorded canvas.
// provider, browser profile, persisted account, network or local engine.
import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {createRequire} from 'node:module'
import {readdirSync,readFileSync} from 'node:fs'
import ts from 'typescript'
import {galaxyMarks} from '../src/galaxyMarks.ts'
import {BRANDS,markPositions} from '../src/markPositions.ts'
import {BOTS} from '../src/fallbackBots.ts'
import {branchLogos} from '../src/landing/logos.ts'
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
    {hidden:false,activeElement:null,addEventListener(){},removeEventListener(){},createElement:()=>browser.canvases?.()??browser.layer},browser.raf??(()=>0),...Object.values(browser))
  return exports
}

const SIZES=[[320,650],[360,740],[390,844],[430,932],[768,1024],[820,1180],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]]
const middle=(w,h)=>({left:Math.max(16,w/2-348),right:Math.min(w-16,w/2+348),top:h*.36,bottom:h*.76})

test('every logo in the set is a different brand and has exactly one place',()=>{
  for(const light of [true,false]){
    const marks=galaxyMarks(light)
    assert.equal(marks.length,BRANDS)
    assert.equal(new Set(marks.map(m=>m.name)).size,BRANDS)
    assert.equal(new Set(marks.map(m=>m.svg)).size,BRANDS)
  }
})

test('no brand repeats at any size, with or without the hero in the way',()=>{
  for(const [w,h] of SIZES)for(const area of [[],[middle(w,h)]]){
    const icons=markPositions(w,h,area).map(m=>m.icon)
    assert.equal(new Set(icons).size,icons.length,w+' x '+h)
    assert.ok(icons.length>=7&&icons.length<=BRANDS,w+' x '+h+' shows '+icons.length)
  }
})

test('every brand the owner named has a place in the older saved layout, once, even with the hero in the way',()=>{
  const names=galaxyMarks(true).map(m=>m.name)
  assert.deepEqual(galaxyMarks(false).map(m=>m.name),names)
  for(const [w,h] of [[320,568],[375,667],...SIZES])for(const area of [[],[middle(w,h)]]){
    const shown=markPositions(w,h,area).map(m=>names[m.icon])
    for(const n of ['Google','YouTube','GitHub','Shopify','Wix','Amazon','Netflix','Google Flow','ChatGPT','Claude','Gemini'])
      assert.equal(shown.filter(s=>s===n).length,1,n+' at '+w+' x '+h)
  }
})

test('brands live only in the sky: no page links out to search results or shows a company as a tile',()=>{
  const files=readdirSync(new URL('../src/',import.meta.url),{recursive:true}).filter(f=>/\.(tsx|css)$/.test(f))
  assert.ok(files.length>60)
  for(const f of files)assert.doesNotMatch(source(f),/google\.com\/search|youtube\.com\/(results|watch)|Opens (Google|YouTube)|brand-(google|youtube)/i,f)
})

test('the canvas draws each logo once per frame on desktop and phones, in both themes and while moving',()=>{
  assert.ok(branchLogos(true).length>=44)
  const order=branchLogos(true).map(l=>l.name), shown={}
  class Picture{set src(v){this.svg=v}}
  for(const [w,h] of SIZES)for(const light of [true,false])for(const still of [true,false])for(const from of [0,36]){
    const env=host(), area=middle(w,h)
    let raf,painted=[],at=[0,0],count=0
    const ctx=new Proxy({
      createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),
      fillRect:(x,y,width)=>{if(width===w)painted=[]},
      translate:(x,y)=>{at=[x,y]},
      drawImage:art=>painted.push({art,x:at[0],y:at[1]})
    },{get:(obj,key)=>obj[key]??(()=>{})})
    class Observer{constructor(f){this.f=f}observe(){this.f([{isIntersecting:true}])}disconnect(){}}
    const {Network}=compile('landing/Branches',env,{'./logos':{branchLogos}},
      {canvases:()=>({getContext:()=>null,n:count++}),Image:Picture,devicePixelRatio:2,ResizeObserver:Observer,IntersectionObserver:Observer,
        cancelAnimationFrame(){},raf:f=>{raf=f;return 1}})
    const canvas=env.render(Network,{light,paused:false,reduced:still,from})
    assert.equal(canvas.props['aria-hidden'],'true')
    const words={getBoundingClientRect:()=>({...area,width:area.right-area.left,height:area.bottom-area.top})}
    canvas.ref.current={getContext:()=>ctx,clientWidth:w,clientHeight:h,isConnected:false,getBoundingClientRect:()=>({left:0,top:0}),
      parentElement:{parentElement:{getBoundingClientRect:()=>({top:0}),querySelectorAll:()=>[words],querySelector:()=>words}}}
    const cleanup=env.effects[0]()
    const once=()=>{
      assert.ok(painted.length>=7,w+' x '+h+' drew '+painted.length)
      assert.equal(new Set(painted.map(p=>p.art)).size,painted.length,w+' x '+h)
      for(const {x,y} of painted)assert.ok(x<area.left||x>area.right||y<area.top||y>area.bottom,'a logo is under the words at '+w+' x '+h)
    }
    once()
    if(still)for(const {art} of painted)(shown[w+' x '+h+(light?' light':' dark')]??=new Set()).add(order[art.n])
    const first=painted
    if(still)assert.equal(raf,undefined)
    else{
      for(let k=1;k<=5;k++){raf(performance.now()+k*700);once()}
      assert.notDeepEqual(painted,first)
    }
    cleanup()
  }
  // The homepage has two networks, at the top and near the end. Between them they show every brand the owner named.
  for(const [size,names] of Object.entries(shown))
    for(const n of ['Google','YouTube','GitHub','Shopify','Wix','Amazon','Netflix','Google Flow','ChatGPT','Claude','Gemini'])assert.ok(names.has(n),n+' at '+size)
})
test('a theme or motion change while the logos are still loading leaves one drawing running',async()=>{
  const env=host(), waiting=new Set()
  let next=0
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})},{get:(obj,key)=>obj[key]??(()=>{})})
  class Observer{constructor(f){this.f=f}observe(){this.f([{isIntersecting:true}])}disconnect(){}}
  const pictures=[]
  class Picture{set src(v){pictures.push(this)}}
  const {Network}=compile('landing/Branches',env,{'./logos':{branchLogos}},
    {canvases:()=>({getContext:()=>null}),Image:Picture,devicePixelRatio:1,ResizeObserver:Observer,IntersectionObserver:Observer,
      cancelAnimationFrame:n=>waiting.delete(n),raf:()=>{waiting.add(++next);return next}})
  const parent={parentElement:{getBoundingClientRect:()=>({top:0}),querySelectorAll:()=>[],querySelector:()=>null}}
  const element={getContext:()=>ctx,clientWidth:400,clientHeight:780,isConnected:true,getBoundingClientRect:()=>({left:0,top:0}),parentElement:parent}
  env.render(Network,{light:false,paused:false,reduced:false}).ref.current=element
  env.effects[0]()()
  env.render(Network,{light:false,paused:true,reduced:false})
  const cleanup=env.effects[0]()
  for(const p of pictures)p.onload()
  await new Promise(done=>setImmediate(done))
  assert.equal(waiting.size,0,'paused, so nothing may keep drawing')
  cleanup()
})
