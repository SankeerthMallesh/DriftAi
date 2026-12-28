// Render the production picker with server-shaped mocks, then exercise its actual controls.
import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MODELS } from '../server/intelligence/workersAi/models.js'
import { workersAiLine, workersAiOn, setWorkersAiOn } from '../src/intelligence/workersAiTurn.ts'
import { mapEngineError } from '../src/intelligence/localProvider.ts'
import { SITE_SYSTEM_PROMPT } from '../src/intelligence/site/prompt.ts'
import { MODEL_REGISTRY } from '../src/intelligence/modelRegistry.ts'
import { SITE_TIERS, resolveSiteTier } from '../src/intelligence/site/websiteTiers.ts'
import { picturesOn } from '../src/intelligence/shared.ts'
const hook=registerHooks({
  load(url,ctx,next){
    if(!url.endsWith('.tsx'))return next(url,ctx)
    const source=ts.transpileModule(readFileSync(new URL(url),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}
    }).outputText
    return {format:'module',shortCircuit:true,source}
  }
})
const {ModelChoices}=await import('../src/intelligence/ui/TemplateAiPanel.tsx').finally(()=>hook.deregister())
const status={
  ready:true,signedIn:true,signInCheckFailed:false,shortReply:1,
  credits:{remaining:50,grant:60,expired:false},
  shared:{state:'ok'},
  autoCredits:{site:{medium:{usual:10,most:13}}},
  models:Object.entries(MODELS).map(([id,m])=>({id,label:m.label,note:m.note,available:true,tasks:m.chatOnly?['advisor']:['advisor','site'],credits:{site:{easy:6,medium:10,hard:13}}}))
}
function render(p={}){
  const controls=[]
  const visit=node=>{
    if(!React.isValidElement(node))return
    if(['input','button'].includes(node.type))controls.push(node.props)
    React.Children.forEach(node.props.children,visit)
  }
  let selected,confirmed=false
  function Probe(){
    const tree=ModelChoices({status,model:'auto',hasDraft:true,aiDraft:false,setModel:m=>selected=m,onTurnOn:()=>confirmed=true,...p})
    visit(tree)
    return tree
  }
  const html=renderToStaticMarkup(React.createElement(Probe))
  return {html,controls,selected:()=>selected,confirmed:()=>confirmed,confirm:controls.at(-1)}
}
test('Auto plus four catalog entries require separate confirmation with disclosed cap, no image consent',()=>{
  const view=render()
  const radios=view.controls.filter(c=>c.type==='radio')
  assert.deepEqual(radios.map(x=>x.value),['auto','gpt-oss-120b','qwen2.5-coder-32b','gpt-oss-20b','llama-3.3-70b'])
  assert.deepEqual([...radios.map(x=>x.value)].sort(),['auto',...Object.keys(MODELS).filter(id=>!MODELS[id].chatOnly)].sort(),'nothing the server offers for websites is left out')
  assert.ok(Object.values(MODELS).some(m=>m.chatOnly),'the chat-only models are in the list being checked')
  assert.deepEqual([...view.html.matchAll(/<strong>([^<]+)<\/strong> <em>/g)].map(x=>x[1]),['Auto','Spark','Flow','Deep','Alternative'])
  assert.equal(radios.length,5)
  assert.match(view.html,/current site and recent website conversation/)
  assert.match(view.html,/14 credits/)
  for(const radio of radios){
    radio.onChange()
    assert.equal(view.selected(),radio.value)
    assert.equal(workersAiOn(),null)
    const chosen=render({model:view.selected()})
    assert.equal(chosen.confirm.disabled,false)
    chosen.confirm.onClick()
    assert.equal(chosen.confirmed(),true)
    assert.equal(workersAiOn().model,radio.value)
    assert.equal(workersAiOn().maxCredits,14)
    assert.equal(picturesOn(),false)
    setWorkersAiOn(null)
  }
})
test('signed out, failed sign-in check and unavailable status never offer activation',()=>{
  const out=render({status:{...status,signedIn:false}})
  assert.match(out.html,/Export it first/)
  assert.match(out.html,/href="\/signin"/)
  assert.equal(out.controls.length,0)
  assert.match(render({status:{...status,signInCheckFailed:true}}).html,/Check again/)
  assert.equal(render({status:{...status,ready:false}}).html,'')
})
test('missing, expired, stale, shared-limit or insufficient credits fail closed even if invoked directly',()=>{
  for(const patch of [{checking:true},{stillDown:true},{model:'missing'},...[
    {credits:null},{credits:{...status.credits,remaining:0}},{credits:{...status.credits,expired:true}},
    {credits:{...status.credits,remaining:10}},{shared:{state:'used_up'}}
  ].map(extra=>({status:{...status,...extra}}))]){
    const view=render(patch)
    assert.equal(view.confirm.disabled,true)
    view.confirm.onClick()
    assert.equal(view.confirmed(),false)
    assert.equal(workersAiOn(),null)
  }
  assert.equal(render({status:{...status,credits:{...status.credits,remaining:10}},aiDraft:true}).confirm.disabled,false)
})


// People see levels and the company that gets their words. The one exception is the credit Llama's licence asks for.
const NAMES=/gpt|\boss\b|qwen|gemma|gemini|llama|mistral|\bglm\b|whisper|kokoro/i
test('the website builder never shows a model name: picker, levels, status line, on-device choices and server messages',()=>{
  for(const model of ['auto',...Object.keys(MODELS)])for(const credits of [status.credits,{...status.credits,remaining:3},{...status.credits,remaining:8}]){
    const text=render({model,status:{...status,credits}}).html.replace(/<[^>]*>/g,' ')
    assert.match(text,/Built with Llama/);assert.match(text,/Cloudflare/)
    assert.doesNotMatch(text.replace('Built with Llama',''),NAMES)
  }
  for(const m of Object.values(MODELS))assert.doesNotMatch(m.label+' '+m.note,NAMES)
  for(const m of MODEL_REGISTRY)assert.doesNotMatch(m.label+' '+m.blurb,NAMES,m.id)
  assert.equal(new Set(MODEL_REGISTRY.map(m=>m.label)).size,MODEL_REGISTRY.length,'the on-device choices can still be told apart')
  const full={...status,credits:{...status.credits,used:0,expiresAt:null,resetsAt:null}}
  for(const tier of SITE_TIERS){
    const pick=resolveSiteTier(tier,null,full,true,false)
    assert.equal(MODELS[pick.alias].label,tier,'the level sent is the level shown');assert.equal(pick.modelLabel,tier)
    assert.match(pick.disclosure,new RegExp('^'+tier+' runs on Cloudflare'));assert.doesNotMatch(pick.disclosure,NAMES)
  }
  for(const [provider,company,modelAlias] of [['groq','Groq','gpt-oss-120b'],['google','Google','gemini-flash-lite'],['cloudflare','Cloudflare','gemma-4-26b']]){
    const said=resolveSiteTier('Flow',{ready:true,modelAlias,provider,fallback:provider==='groq'?'google':null},null,true,false).disclosure
    assert.match(said,new RegExp('^Flow runs on '+company));assert.match(said,/leave this device when you send/);assert.doesNotMatch(said,NAMES)
    if(provider!=='cloudflare')assert.match(said,/Google may use free-tier messages/)
  }
  // The free Cloudflare route can be set to Llama too, and then the credit has to be there as well.
  const llama=resolveSiteTier('Flow',{ready:true,modelAlias:'llama-3.3-70b',provider:'cloudflare',fallback:null},null,true,false).disclosure
  assert.match(llama,/^Flow runs on Cloudflare.* Built with Llama\.$/)
  setWorkersAiOn({model:'llama-3.3-70b',label:'Alternative',maxCredits:7},null);assert.equal(workersAiLine(),'Alternative on Cloudflare · Built with Llama')
  setWorkersAiOn({model:'gpt-oss-120b',label:'Spark',maxCredits:7},null);assert.equal(workersAiLine(),'Spark on Cloudflare');setWorkersAiOn(null)
  const panel=readFileSync(new URL('../src/intelligence/ui/TemplateAiPanel.tsx',import.meta.url),'utf8')
  assert.deepEqual(panel.match(/.{15}cloud\.modelAlias/g),['{licenceCredit(cloud.modelAlias','p>{licenceCredit(cloud.modelAlias','=> { setPicturesOn(pics); setCloudOn(cloud.modelAlias'].map(x=>x.slice(-(15+'cloud.modelAlias'.length))),'only for the licence credit and to switch the AI on, never printed')
})

test('an on-device failure never shows a file address or a model name',()=>{
  for(const m of MODEL_REGISTRY)for(const [say,code] of [
    [`Failed to store https://huggingface.co/mlc-ai/${m.webllmId}/resolve/abc/mlc-chat-config.json with error: TypeError: Failed to fetch`,'download_failed'],
    [`Cannot find model record in appConfig for ${m.webllmId}. Please check`,'invalid_output'],
    [`WebGPUNotAvailable for https://huggingface.co/mlc-ai/${m.webllmId}`,'unsupported_device'],
  ]){const e=mapEngineError(new Error(say));assert.equal(e.code,code);assert.doesNotMatch(e.message,NAMES);assert.doesNotMatch(e.message,/https?:|mlc-/i)}
})
test('the website AI is told not to name its model, and where to point people instead',()=>assert.match(SITE_SYSTEM_PROMPT.replace(/\s+/g,' '),/If asked which AI or model you are, say you are Drift's website builder, an AI, .* Never give a model name for yourself\./))
