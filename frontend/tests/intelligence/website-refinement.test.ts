import test from 'node:test'
import assert from 'node:assert/strict'
import {readBrief,saveBrief,consumeBrief} from '../../src/intelligence/site/briefHandoff.ts'
import {resolveSiteTier} from '../../src/intelligence/site/websiteTiers.ts'
import {AI_STATUS_OFF} from '../../src/intelligence/workersAi.ts'
import {directionFor} from '../../src/intelligence/site/direction.ts'
import {buildSiteMessages,runBuilderTurn,DRAFT_FIRST,ASK_FIRST} from '../../src/intelligence/site/builder.ts'
import {ConstraintLedger} from '../../src/intelligence/context.ts'
import {MemoryStore} from '../../src/intelligence/storage.ts'
import {bikeDoc,create,FixtureProvider} from './helpers.ts'
import {renderSite} from '../../src/intelligence/site/renderer.ts'
import {parseDocument} from '../../src/intelligence/site/document.ts'
const storage=()=>{const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)} as unknown as Storage}
test('sign-in brief is preserved exactly, expires, consumed only once, storage failure fails closed',()=>{
 const s=storage(),now=1000
 assert.equal(saveBrief('  Sourdouh Co.\nmake site  ','blue',s,now),true)
 const b=readBrief(s,now+1)!
 assert.equal(b.text,'  Sourdouh Co.\nmake site  ');assert.equal(b.color,'blue')
 assert.equal(consumeBrief({...b,text:'different'},s,now+1),false)
 assert.equal(consumeBrief(b,s,now+1),true);assert.equal(readBrief(s,now+2),null)
 assert.equal(saveBrief('X','',s,now),true);assert.equal(readBrief(s,now+31*60e3),null)
 const bad={getItem(){throw Error('blocked')},setItem(){throw Error('quota')}} as unknown as Storage
 assert.equal(saveBrief('X','',bad,now),false);assert.equal(readBrief(bad,now),null)
})
test('Flow only uses guest-ready free provider; Workers requires signed-in status, usable credits and matching catalog',()=>{
 const groq={ready:true,modelAlias:'gpt-oss-120b',provider:'groq',fallback:'google'} as const
 assert.equal(resolveSiteTier('Flow',groq,null,false,false)?.alias,'gpt-oss-120b')
 assert.match(resolveSiteTier('Flow',groq,null,false,false)!.disclosure,/Google.*free-tier/)
 assert.equal(resolveSiteTier('Spark',groq,null,false,false),null)
 assert.equal(resolveSiteTier('Deep',groq,null,false,false),null)
 assert.equal(resolveSiteTier('Flow',{ready:true,modelAlias:'x',provider:'cloudflare'},null,false,false),null)
 assert.equal(resolveSiteTier('Flow',null,AI_STATUS_OFF,true,false),null)
 const status={...AI_STATUS_OFF,ready:true,signedIn:true,credits:{remaining:60,grant:60,used:0,expired:false,expiresAt:null,resetsAt:null},shared:{state:'ok' as const,resetsAt:''},models:['gpt-oss-120b','qwen2.5-coder-32b','gpt-oss-20b'].map(id=>({id,label:id,note:'',available:true,credits:{site:{easy:2,medium:5,hard:8},advisor:{easy:1,medium:2,hard:3}}}))}
 for(const [tier,id] of [['Spark','gpt-oss-120b'],['Flow','qwen2.5-coder-32b'],['Deep','gpt-oss-20b']] as const){
  const pick=resolveSiteTier(tier,null,status,true,false)
  assert.equal(pick?.alias,id);assert.equal(pick?.kind,'workers')
 }
 assert.equal(resolveSiteTier('Flow',null,{...status,credits:{...status.credits,remaining:0}},true,false),null)
})
test('diverse briefs steer materially different content architecture; default prompt drafts and explicit quiz asks',()=>{
 const prompts=['Sourdough Co bakery, handmade bread','Photographer portfolio','Bookkeeping for freelancers','Bike repair shop','Calm yoga studio']
 const dirs=prompts.map(t=>directionFor(t,'x'))
 assert.ok(['paper','warm'].includes(dirs[0].palette));assert.match(dirs[0].order,/product|food/)
 assert.equal(new Set(dirs.map(d=>d.order)).size,5)
 for(const t of [...prompts,'make a websit for my coffe biz']){
  const msg=buildSiteMessages(null,t,'',[])[1].content
  assert.ok(msg.includes(DRAFT_FIRST));assert.ok(!msg.includes(ASK_FIRST));assert.ok(msg.includes(t))
 }
 assert.ok(buildSiteMessages(null,prompts[0],'',[],false,true)[1].content.includes(ASK_FIRST))
})
test('a direct draft rejects unsolicited questions once, validates document, omits repetitive band and supplies editable logo',async()=>{
 const store=new MemoryStore(),project=await store.createProject('test','bike')
 const doc=bikeDoc();doc.highlights=['Repairs','Your bicycle','Repair shop']
 const provider=new FixtureProvider(['{"kind":"clarify","question":"Where are you?"}',create(doc)])
 const r=await runBuilderTurn({provider,modelId:'gpt-oss-120b',store,scope:'test',projectId:project.id,userText:'make a bike repair websit',turnId:'fixture1',ledger:new ConstraintLedger(),history:[],signal:new AbortController().signal,firstIntent:'draft'})
 assert.equal(r.kind,'committed');if(r.kind!=='committed')return
 assert.equal(provider.calls.length,2);assert.equal(r.revision.document.highlights,undefined)
 assert.ok(r.revision.document.logo);assert.doesNotMatch(r.revision.html,/class="ticker"/)
})
test('new editorial/image-led hero layouts validate and render distinct compositions, old compositions unchanged in structure',()=>{
 const old=bikeDoc()
 for(const layout of ['editorial','image-led']){
  const d=structuredClone(old);d.page.sections[0].layout=layout
  const issues:string[]=[];assert.ok(parseDocument(d,issues),issues.join(';'))
  const html=renderSite(d);assert.match(html,new RegExp('hero l-'+layout));assert.match(html,/\.hero\.l-editorial \.w/)
  assert.doesNotMatch(html,/wa-stage|wa-carrier/)
 }
 assert.doesNotMatch(renderSite(old),/\.hero\.l-editorial \.w/)
})
