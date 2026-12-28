import './setup-host.cjs'
import {createRequire,registerHooks} from 'node:module'
import {readFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const require=createRequire(process.cwd()+'/package.json')
const ts=require('typescript'),React=require('react'),{act}=React,{createRoot}=require('react-dom/client')
const [mode]=process.argv.slice(2)
const scenario=mode.split('-')[0], cloud=mode.includes('cloud'), disabled=mode.includes('disabled')
if(mode.includes('desktop'))window.innerWidth=1440
const env={VITE_DRIFT_INTELLIGENCE_ENABLED:'true',VITE_DRIFT_LOCAL_AI:disabled?'false':'true',VITE_DRIFT_FREE_CLOUD_ENABLED:String(cloud),VITE_OFFLINE_MODE:'true'}
let loads=0,external=0
globalThis.fetch=async(input)=>{if(!String(input).startsWith('/api/intelligence/'))external++;throw Error('test has no service')}
globalThis.Worker=class {constructor(){external++;throw Error('No worker in this test')}}
if(scenario==='storage')Object.defineProperty(navigator,'storage',{get(){throw new DOMException('denied','SecurityError')}})
if(scenario==='estimate')Object.defineProperty(navigator,'storage',{value:{estimate(){throw new Error('synchronous estimate failure')}}})
if(scenario==='reject')Object.defineProperty(navigator,'storage',{value:{estimate:async()=>{throw new Error('rejected estimate')}}})
if(scenario==='locks')Object.defineProperty(navigator,'locks',{get(){throw new DOMException('locks denied','SecurityError')}})
const mod=source=>({format:'module',source,shortCircuit:true})
const hook=registerHooks({
 resolve(spec,ctx,next){
  if(spec.startsWith('.')&&ctx.parentURL?.includes('/src/')&&!/\.[a-z]+$/.test(spec)){
    for(const ext of ['.tsx','.ts']){const u=new URL(spec+ext,ctx.parentURL);if(existsSync(u))return {shortCircuit:true,url:u.href}}
  }return next(spec,ctx)
 },
 load(url,ctx,next){
  if(url.endsWith('.css'))return mod('')
  if(url.endsWith('/auth.tsx'))return mod('export const useAuth=()=>({user:null,restoring:false,verifying:false,leaving:false})')
  if(url.endsWith('/WorkspaceRail.tsx'))return mod('export default function WorkspaceRail(){return null}')
  if(url.endsWith('/TeamModelPanel.tsx')||url.endsWith('/TemplateAiPanel.tsx')){
   loads++
   if(scenario==='chunk')throw Error('Synthetic chunk unavailable')
   if(scenario==='render')return mod("export default function BrokenPanel(){if(!globalThis.retrying)throw Error('setup crashed');return 'Recovered setup'}")
  }
  if(!url.includes('/src/')||!url.match(/\.tsx?$/))return next(url,ctx)
  let source=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env',JSON.stringify(env))
  return mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)
 }
})
const get=async file=>(await import(pathToFileURL(process.cwd()+'/src/'+file))).default
const Studio=await get('TemplateStudio.tsx'),Boundary=await get('ErrorBoundary.tsx')
const parent=document.body.appendChild(document.createElement('div')), root=createRoot(parent)
const brief='  A mobile bicycle repair workshop.\nFix flats, tune brakes, and explain the service area.  '
const change=(n,value)=>n.props.onChange({target:{value}})
const buttons=()=>parent.querySelectorAll('button')
const find=re=>buttons().find(b=>re.test(b.textContent))
const step=async fn=>{await act(async()=>{fn();await new Promise(r=>setTimeout(r,10))});await act(async()=>{await new Promise(r=>setTimeout(r,10))})}
const click=async re=>{const b=find(re); assert.ok(b,'button '+re+' missing in '+parent.textContent.slice(-350));await step(()=>b.props.onClick({currentTarget:b}))}
await step(()=>root.render(React.createElement(Boundary,null,React.createElement(Studio,{paused:true,bots:[],onVisibility:()=>{},onBusiness:()=>{},resumeBuilder:{current:null}}))))
const input=parent.querySelector('#site-request');assert.ok(input,'landing prompt')
await step(()=>change(input,brief))
await step(()=>input.props.onKeyDown({key:'Enter',preventDefault(){},nativeEvent:{}}))
assert.ok(parent.textContent.includes(brief))
if (scenario==='intake') {
 const entry = parent.querySelector('.brief-actions').querySelectorAll('button').find(b=>b.textContent==='More AI options')
 await step(()=>entry.props.onClick({currentTarget:entry}))
 assert.match(parent.textContent,/Check this device/)
 await click(/^Back to chat$/)
 assert.equal(document.activeElement?.textContent,'More AI options')
 assert.ok(parent.textContent.includes(brief))
}
await click(/^Build by hand$/)
const manual=parent.querySelector('.blank-site'), name=manual.querySelector('input')
await step(()=>change(name,'Wheel & Spoke'))
assert.equal(name.props.value,'Wheel & Spoke')
const setup=manual.parentNode.parentNode.querySelectorAll('button').find(b=>/Set up local AI|More AI options|Choose AI|Local AI options/.test(b.textContent))
assert.ok(setup,'setup control')
console.log('Action:',setup.textContent,mode)
await step(()=>setup.props.onClick({currentTarget:setup}))
assert.ok(parent.textContent.includes(brief))
assert.ok(!parent.textContent.includes('Something went wrong rendering this view'))
if(disabled){
 assert.doesNotMatch(parent.textContent,/Check this device|Download and start/)
 if(!cloud)assert.match(parent.textContent,/Local AI is disabled/)
 else assert.match(parent.textContent,/Cloud models are unavailable/)
}else if(scenario==='chunk'||scenario==='render'){
 assert.match(parent.textContent,/AI setup could not open/)
 assert.equal(find(/Retry setup/)===document.activeElement,true,'retry receives focus')
 globalThis.retrying=true
 await click(/Retry setup/)
 assert.ok(parent.textContent.includes(brief))
 assert.match(parent.textContent,scenario==='chunk'?/AI setup could not open/:/Recovered setup/)
}else assert.match(parent.textContent,/Check this device/)
if(scenario==='locks'){
 const {createLeaseManager}=await import(pathToFileURL(process.cwd()+'/src/intelligence/localProvider.ts'))
 await assert.rejects(createLeaseManager().acquire('test'),/blocks model locks/)
}
assert.equal(loads>=1,true)
if(mode.includes('escape')){
 let prevented=false
 await step(()=>parent.querySelector('dialog').props.onCancel({preventDefault(){prevented=true}}))
 assert.ok(prevented)
}else await click(/Back to editor/)
assert.equal(document.activeElement===setup,true,'focus returns to trigger')
assert.equal(parent.querySelector('.blank-site')===manual,true,'manual form remains mounted')
assert.equal(name.props.value,'Wheel & Spoke')
assert.equal(parent.textContent.split(brief).length,2)
assert.equal(parent.querySelector('dialog').open,true)
assert.equal(external,0)
console.log('PASS: same open dialog, exact brief once, same manual form and typed name, focus returned, no worker or external call')
await step(()=>root.unmount());hook.deregister()
