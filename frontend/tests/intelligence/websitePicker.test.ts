// Exercise the visible website bridge with controlled HTTP responses. No provider runs.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { aiEngine, aiTurn, pickedModelLine, turnOffPickedModel } from '../../src/intelligence/localSiteBridge.ts'
import { workersAiStatus, localProvider, turnOnWorkersAi } from '../../src/intelligence/shared.ts'
import { WORKERS_AI_CONSENT } from '../../src/intelligence/workersAi.ts'
import { bikeDoc, create } from './helpers.ts'

const original = globalThis.fetch
const sent: any[] = []
const run = (text = 'Build my mobile bike shop. Just build it.', ctrl = new AbortController()) => aiTurn(text, ctrl.signal, true, null, 'blue')
function select() {
  turnOnWorkersAi({ model:'gpt-oss-120b', label:'Spark', maxCredits:14 }, null)
}
function mock(...answers: any[]) {
  globalThis.fetch = async (url, init) => {
    sent.push({url, ...JSON.parse(String(init?.body))})
    const next = answers.shift()
    if (typeof next==='function')return next(init)
    return Response.json(next, {status:next.ok?200:400})
  }
}
const ok = (text:string, charged = 10, price = charged) => ({ok:true,text,modelLabel:'Spark',credits:{grant:60,remaining:50,charged,price}})
afterEach(() => {
  globalThis.fetch=original
  turnOffPickedModel()
  delete (localProvider() as any).readyModelId
  sent.length=0
})

test('off by default, no status fetch, selecting or disabling never submits a prompt',async()=>{
  mock()
  assert.equal((await workersAiStatus(true)).ready,false)
  select()
  assert.equal(aiEngine(),'workers')
  assert.match(pickedModelLine(), /14 credits/)
  turnOffPickedModel()
  assert.equal((await run()).kind,'failed')
  assert.equal(sent.length,0)
})

test('picked creation, follow-up and restored revision preserve supplied palette and exclude receipts',async()=>{
  const edit = (value:string)=>JSON.stringify({kind:'edit',operations:[{op:'replaceText',targetId:'intro',field:'heading',value}],assumptions:[]})
  mock(ok(create(bikeDoc())),ok(edit('Repair at home')),ok(edit('Better bikes')))
  select()
  const first=await run()
  assert.equal(first.kind,'site',first.reply)
  assert.equal(first.engine,'Drift AI · Spark')
  assert.equal(first.doc.theme.accent,'#3368bd')
  assert.match(first.receipt!,/Used 10 trial credits.*50 of 60/)
  assert.equal(sent[0].consentVersion,WORKERS_AI_CONSENT)
  for(const v of ['Repair at home','Better bikes']){
    const result=await aiTurn('Change the headline to '+v,new AbortController().signal,false,first.doc)
    assert.equal(result.kind,'site',result.reply)
    assert.equal(result.doc.page.sections[0].heading,v)
  }
  assert.equal(sent.length,3)
  assert.deepEqual(sent.map(s=>s.hasSite),[false,true,true])
  for(const s of sent){
    assert.deepEqual([s.url,s.task,s.model,s.maxCredits],['/api/intelligence/ai','site','gpt-oss-120b',14])
    assert.doesNotMatch(JSON.stringify(s.messages),/trial credits|50 of 60/)
  }
  assert.doesNotMatch(JSON.stringify(sent[2].messages),/Repair at home/)
})

test('invalid draft gets only its linked correction with the remaining price ceiling',async()=>{
  mock(ok('invalid draft'),ok(create(bikeDoc()),0,10))
  select()
  const result=await run()
  assert.equal(result.kind,'site',result.reply)
  assert.equal(sent.length,2)
  assert.equal(sent[1].repairOf,sent[0].requestId)
  assert.equal(sent[1].maxCredits,4)
  assert.match(result.receipt!,/Used 10 trial credits/)
})

test('plain pre-draft replies remain invalid and the failed repair retains credit disclosure',async()=>{
  const bad=JSON.stringify({kind:'answer',reply:'Here it is.',evidenceNodeIds:[]})
  mock(ok(bad,1,10),ok(bad,1,10))
  select()
  const result=await run()
  assert.equal(result.kind,'failed')
  assert.equal(sent.length,2)
  assert.equal(sent[1].maxCredits,13)
  assert.equal(sent[1].repairOf,undefined)
  assert.match(result.receipt!,/Used 2 trial credits/)
})

for(const error of ['sign_in_required','price_changed','credits_used_up','not_configured','shared_limit']){
  test(error+' clears approval, requests another choice and makes no fallback request',async()=>{
    mock({ok:false,error,message:'Request blocked.'})
    Object.defineProperty(localProvider(),'readyModelId',{value:'mock-local',configurable:true})
    select()
    const result=await run()
    assert.equal(result.kind,'failed')
    assert.equal(result.pickAgain,true)
    assert.equal(aiEngine(),'local')
    assert.equal(sent.length,1)
  })
}
test('stopping in flight warns that credits may still count and preserves the choice',async()=>{
  const ctrl=new AbortController()
  mock(()=>{ctrl.abort();throw new Error('stopped')})
  select()
  const result=await run('Build a bike shop',ctrl)
  assert.equal(result.kind,'failed')
  assert.match(result.reply,/may still use trial credits/)
  assert.equal(result.receipt,undefined)
  assert.equal(aiEngine(),'workers')
  assert.equal(sent.length,1)
})

