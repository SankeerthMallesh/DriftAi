// The browser side of saving to an account. No network: every reply here is written in the test.
import assert from 'node:assert/strict'
import {afterEach,beforeEach,test} from 'node:test'
import {isAccountId,listEvents,loadPlan,mergeEvents,mergeTabs,readDeleted,setDeleted,withoutDeleted,placeSaved,planKey,readBasis,readGone,removeEvent,saveEvent,savePlan,setGone,waiting,writeBasis} from '../src/account.ts'
import {TEMPLATES} from '../src/fallbackEngine.ts'
const real=globalThis.fetch,ME='google:42'
beforeEach(()=>{const m=new Map();globalThis.localStorage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}})
afterEach(()=>{globalThis.fetch=real;delete globalThis.localStorage})
const reply=(...answers)=>{const calls=[];globalThis.fetch=async(url,init)=>{const [status,body]=answers[Math.min(calls.length,answers.length-1)];calls.push({url,...init,body:init.body&&JSON.parse(init.body)});return new Response(status===204?null:typeof body==='string'?body:JSON.stringify(body),{status})};return calls}
const RENT={id:'local-1234-5678',date:'2026-12-30',title:'Rent',category:'rent',amount:-1200,notes:'',source:'manual',syncState:'unconfirmed'}
const {syncState:_,...ROW}={...RENT,id:'ev-'+'a'.repeat(32),client_id:RENT.id}
const SAVED={...ROW,syncState:'confirmed'}
const PLAN={type:'cafe',plans:{A:TEMPLATES[0].inputs,B:TEMPLATES[0].inputs},comparing:false,active:'A'}

test('a new entry is added with its own id, a known one is changed, and only its fields are sent',async()=>{
  const calls=reply([201,ROW])
  assert.deepEqual(await saveEvent(ME,RENT),{event:SAVED})
  await saveEvent(ME,{...SAVED,title:'New'})
  assert.deepEqual(calls.map(c=>[c.method,c.url]),[['POST','/api/calendar'],['PATCH','/api/calendar/'+SAVED.id]])
  assert.deepEqual(Object.keys(calls[0].body).sort(),['amount','category','client_id','date','notes','source','title'])
  assert.equal(calls[0].body.client_id,RENT.id)
})
test('every request names the account the page was opened for',async()=>{
  const calls=reply([503,{}])
  await saveEvent(ME,RENT);await saveEvent(ME,SAVED);await removeEvent(ME,SAVED.id);await listEvents(ME);await loadPlan(ME);await savePlan(ME,PLAN,0)
  // Six calls, and the list that is read when a deletion got no clear answer.
  assert.deepEqual(calls.map(c=>c.headers['x-drift-account']),Array(7).fill('42'))
})
test('nothing is called saved unless the server said so, and it is clear what else can still be sent',async()=>{
  for(const [status,body,said,one] of [[503,{error:'saving_unavailable'},/couldn’t save/],[401,{error:'sign_in'},/sign-in has run out/],[409,{error:'other_account'},/different account/],[429,{error:'daily_limit'},/tomorrow/],[409,{error:'calendar_full'},/500/,true],[404,{error:'not_found'},/another device/,true],[400,{error:'not_valid'},/date, title and amount/,true],[200,'<html>',/couldn’t save/],[201,{id:'ev-1'},/couldn’t save/]]){
    reply([status,body]);const r=await saveEvent(ME,RENT)
    assert.equal(r.event.syncState,'unconfirmed');assert.match(r.problem.text,said);assert.equal(!!r.problem.one,!!one)
  }
  globalThis.fetch=async()=>{throw new Error('offline')}
  assert.equal((await saveEvent(ME,RENT)).event.syncState,'unconfirmed')
  assert.equal((await removeEvent(ME,SAVED.id)).ok,false)
  assert.ok((await listEvents(ME)).problem)
  assert.equal((await savePlan(ME,PLAN,0)).state,'failed')
  reply([204]);assert.deepEqual(await removeEvent(ME,SAVED.id),{ok:true})
})
test('a refused deletion says why, and what to do about it',async()=>{
  for(const [status,error,said] of [[401,'sign_in',/Sign in again to delete/],[429,'daily_limit',/tomorrow/],[409,'other_account',/Reload/],[503,'saving_unavailable',/Try again in a moment/]]){
    reply([status,{error}]);const r=await removeEvent(ME,SAVED.id)
    assert.equal(r.ok,false);assert.match(r.problem.text,said);assert.match(r.problem.text,/back in the list/)
  }
})
test('the list shows the account’s entries plus what only this device has, and an unsaved change here wins',()=>{
  const gone={...SAVED,id:'ev-'+'c'.repeat(32),client_id:''},edited={...SAVED,title:'Edited here',syncState:'unconfirmed'},mine={...RENT,id:'local-other-1'},seed={...RENT,id:'seed-1',syncState:undefined},two='ev-'+'b'.repeat(32)
  const all=mergeEvents([ROW,{...ROW,id:two,client_id:''}],[gone,edited,mine,seed])
  assert.deepEqual(all.map(e=>[e.id,e.title,e.syncState]),[[SAVED.id,'Edited here','unconfirmed'],[two,'Rent','confirmed'],[mine.id,'Rent','unconfirmed'],['seed-1','Rent','device']])
  assert.deepEqual(waiting(all).map(e=>e.id),[SAVED.id,mine.id])
})
test('entries an earlier version marked as saved are kept and can be saved, not erased',async()=>{
  const old={...SAVED,id:'ev-0123456789ab'},[kept]=mergeEvents([],[old])
  assert.equal(isAccountId(old.id),false)
  assert.deepEqual(kept,{...old,syncState:'unconfirmed'})
  const calls=reply([201,{...ROW,client_id:old.id}])
  assert.equal((await saveEvent(ME,kept)).event.syncState,'confirmed')
  assert.deepEqual([calls[0].method,calls[0].body.client_id],['POST',old.id])
})
test('a save whose answer was lost shows once, and never replaces a newer edit from another device',async()=>{
  assert.deepEqual(mergeEvents([ROW],[RENT]),[SAVED])
  assert.deepEqual(mergeEvents([{...ROW,title:'Edited on the phone'}],[RENT]),[{...SAVED,title:'Edited on the phone'}])
  const typed={...RENT,title:'Typed since',edited:true},[one,...rest]=mergeEvents([ROW],[typed])
  assert.deepEqual([one.id,one.title,one.syncState,rest.length],[SAVED.id,'Typed since','unconfirmed',0])
  // Without a reload: the add is sent again, the account answers with its older copy, and the edit follows as a change.
  const calls=reply([201,ROW],[200,{...ROW,title:'Typed since'}])
  assert.deepEqual(await saveEvent(ME,typed),{event:{...SAVED,title:'Typed since'}})
  assert.deepEqual(calls.map(c=>c.method),['POST','PATCH'])
  const again=reply([201,{...ROW,title:'Edited on the phone'}])
  assert.equal((await saveEvent(ME,RENT)).event.title,'Edited on the phone');assert.equal(again.length,1)
  reply([201,ROW],[503,{}]);const half=await saveEvent(ME,typed)
  assert.deepEqual([half.event.id,half.event.title,half.event.syncState],[SAVED.id,'Typed since','unconfirmed'])
})
test('a deletion that got no answer is remembered, and the entry stays hidden',()=>{
  setGone(ME,RENT.id,true);setGone(ME,RENT.id,true)
  assert.deepEqual([readGone(ME),readGone('google:7')],[[RENT.id],[]])
  assert.deepEqual(mergeEvents([ROW],[],readGone(ME)),[])
  setGone(ME,RENT.id,false);assert.deepEqual(readGone(ME),[])
})
test('a finished save lands once, and a change made meanwhile is not marked as saved',()=>{
  assert.deepEqual(placeSaved([RENT],RENT,SAVED),[SAVED])
  assert.deepEqual(placeSaved([SAVED,RENT],RENT,SAVED),[SAVED],'an earlier try had reached the account')
  const newer={...RENT,title:'Typed since'}
  assert.deepEqual(placeSaved([newer],RENT,SAVED),[{...newer,id:SAVED.id,client_id:RENT.id}])
  const first={...SAVED,title:'1',syncState:'unconfirmed'},second={...first,title:'2'},after=placeSaved([second],first,{...SAVED,title:'1'})
  assert.equal(after[0],second,'the second save can still find it')
  assert.equal(placeSaved(after,second,{...SAVED,title:'2'})[0].syncState,'confirmed')
  assert.deepEqual(placeSaved([],RENT,SAVED),[],'deleted meanwhile')
})
test('a plan goes without the business name, and a clash brings back the other plan',async()=>{
  const calls=reply([200,{version:4}])
  assert.deepEqual(await savePlan(ME,{...PLAN,name:'Secret Beans'},3),{state:'saved',version:4})
  assert.deepEqual(calls[0].body,{plan:PLAN,base:3})
  reply([409,{error:'newer_plan',version:5,plan:{...PLAN,active:'B'}}])
  assert.deepEqual(await savePlan(ME,PLAN,3),{state:'conflict',version:5,plan:{...PLAN,active:'B'}})
})
test('no plan, a plan and not being able to look are three different answers',async()=>{
  reply([200,{version:0,plan:null}]);assert.deepEqual(await loadPlan(ME),{state:'none'})
  reply([200,{version:2,plan:PLAN}]);assert.deepEqual(await loadPlan(ME),{state:'found',version:2,plan:PLAN})
  for(const bad of [[503,{error:'saving_unavailable'}],[401,{error:'sign_in'}],[200,'<html>'],[200,{version:2,plan:{...PLAN,plans:{A:{},B:{}}}}]]){reply(bad);assert.equal((await loadPlan(ME)).state,'failed')}
  globalThis.fetch=async()=>{throw new Error('offline')};assert.equal((await loadPlan(ME)).state,'failed')
})
test('a plan saved before a number was added, or before a limit was tightened, still opens',async()=>{
  const {avg_price:_,...older}=PLAN.plans.A
  reply([200,{version:2,plan:{...PLAN,plans:{A:older,B:{...PLAN.plans.B,avg_price:1e9}}}}]);const r=await loadPlan(ME)
  assert.equal(r.state,'found');assert.equal(r.plan.plans.A.avg_price,TEMPLATES.find(t=>t.business_type==='cafe').inputs.avg_price);assert.ok(r.plan.plans.B.avg_price<1e9)
})
test('everything that is saved counts as a change, the name doesn’t, and the account version is remembered per person',()=>{
  const k=planKey(PLAN)
  for(const other of [{...PLAN,type:'retail'},{...PLAN,comparing:true},{...PLAN,active:'B'},{...PLAN,plans:{...PLAN.plans,B:{...PLAN.plans.B,avg_price:9}}}])assert.notEqual(planKey(other),k)
  assert.equal(planKey({...PLAN,name:'Secret Beans'}),k)
  assert.deepEqual(readBasis(ME),{version:0,of:'',tried:[]})
  writeBasis(ME,{version:3,of:k,tried:[]});assert.deepEqual([readBasis(ME).version,readBasis('google:7').version],[3,0])
  localStorage.setItem('drift-plan-saved:'+ME,'nope');assert.equal(readBasis(ME).version,0)
})

test('what only the other tab has is taken over, and nothing deleted comes back',()=>{
  const mine=[SAVED],only={...RENT,id:'local-only-here',at:5}
  assert.deepEqual(mergeTabs(mine,[only],[]),[SAVED,only])
  assert.equal(mergeTabs(mine,[SAVED,{...RENT}],[]),mine,'nothing new: the very same list, so nothing is written back')
  assert.equal(mergeTabs(mine,[only],[only.id]),mine)
  assert.equal(mergeTabs(mine,[{...SAVED,id:'ev-'+'d'.repeat(32),client_id:''}],[]),mine,'an old saved entry this tab no longer has was deleted elsewhere')
  const edit={...SAVED,title:'Edited offline',syncState:'unconfirmed',at:9}
  assert.deepEqual(mergeTabs(mine,[edit],[]),[edit])
  assert.deepEqual(mergeTabs([{...RENT,at:5}],[{...SAVED,at:5}],[]),[{...SAVED,at:5}],'it was saved there')
  assert.deepEqual(mergeTabs([{...RENT,at:7,edited:true,title:'Newer here'}],[{...SAVED,at:5}],[]),[{...RENT,at:7,edited:true,title:'Newer here',id:SAVED.id,client_id:RENT.id}])
})
test('two tabs always settle on the same list, whatever order their writes arrive in',()=>{
  let n=7;const rnd=k=>(n=(n*1103515245+12345)%2147483648)%k
  for(let round=0;round<400;round++){
    let clock=1,tabs=[[],[]];const inbox=[[],[]],ids=['local-a-000','local-b-000','local-c-000'],ev=i=>'ev-'+'abc'[i].repeat(32)
    const put=(t,next)=>{if(next!==tabs[t]){tabs[t]=next;inbox[1-t].push(next)}}
    for(let step=0;step<14;step++){
      const t=rnd(2),i=rnd(3),has=tabs[t].find(e=>e.id===ids[i]||e.client_id===ids[i])
      if(rnd(3)===0&&inbox[t].length)put(t,mergeTabs(tabs[t],inbox[t].shift(),[]))
      else if(!has){if(!tabs[1-t].some(e=>e.id===ids[i]||e.client_id===ids[i]))put(t,[...tabs[t],{...RENT,id:ids[i],title:String(clock),at:clock++}])}
      else if(rnd(2))put(t,tabs[t].map(e=>e===has?{...e,title:String(clock),at:clock++,edited:true,syncState:'unconfirmed'}:e))
      else put(t,tabs[t].map(e=>e===has?{...e,id:ev(i),client_id:ids[i],syncState:'confirmed'}:e))
    }
    let moves=0
    while(inbox[0].length||inbox[1].length){assert.ok(++moves<200,'the tabs keep answering each other');for(const t of [0,1])if(inbox[t].length)put(t,mergeTabs(tabs[t],inbox[t].shift(),[]))}
    const say=l=>l.map(e=>[e.client_id??e.id,e.title,e.syncState]).sort().join('|')
    assert.equal(say(tabs[0]),say(tabs[1]))
  }
})

test('the other tab’s older copy never undoes what the account already has, and a deleted entry stays gone',()=>{
  const early={...RENT,at:5}
  assert.deepEqual(mergeTabs([SAVED],[early],[]),[SAVED],'the copy from before the account answered is not a change')
  assert.deepEqual(mergeTabs([early],[SAVED],[]),[SAVED],'and it gives way to the account’s')
  assert.deepEqual(mergeTabs([],[{...SAVED,at:5}],[SAVED.id]),[],'deleted here: the other tab can’t bring it back')
  assert.deepEqual(mergeTabs([],[{...SAVED,at:5}],[]),[{...SAVED,at:5}],'a refused deletion comes back everywhere')
  const typed={...RENT,at:9,edited:true,title:'Typed since'}
  assert.deepEqual(mergeTabs([SAVED],[typed],[]),[{...typed,id:SAVED.id,client_id:RENT.id}])
})

test('deletions are shared between tabs, a refused one is taken back, and words typed later are never dropped',()=>{
  const box=new Map();globalThis.localStorage={getItem:k=>box.get(k)??null,setItem:(k,v)=>box.set(k,v),removeItem:k=>box.delete(k)}
  const mine={...SAVED,client_id:RENT.id,at:9}
  setDeleted('google:t',[mine],true);assert.deepEqual([...readDeleted('google:t')],[[SAVED.id,9],[RENT.id,9]]);assert.equal(readDeleted('google:other').size,0)
  const gone=readDeleted('google:t')
  assert.deepEqual(withoutDeleted([SAVED],gone),[])
  assert.deepEqual(withoutDeleted([{...SAVED,id:'ev-'+'e'.repeat(32),client_id:RENT.id}],gone),[],'also when the other tab only knew its first id')
  const copy={...SAVED,syncState:'unconfirmed',at:9},typed={...copy,title:'Typed here',at:10}
  assert.deepEqual(withoutDeleted([copy],gone),[],'an unsaved copy of the very words that were deleted goes too')
  assert.deepEqual(withoutDeleted([typed],gone),[typed])
  setDeleted('google:t',[mine],false);assert.equal(readDeleted('google:t').size,0)
  assert.equal(readDeleted('google:t','not json').size,0);assert.equal(readDeleted('google:t','[1,["a"],"b"]').size,0);assert.equal(readDeleted('google:t',null).size,0)
})

test('a slow save that lands on newer words from the other tab sends the newer ones again',()=>{
  const sent={...SAVED,title:'Older',syncState:'unconfirmed',at:1},done={...sent,syncState:'confirmed'},newer={...SAVED,title:'Newer',at:2}
  assert.deepEqual(placeSaved([newer],sent,done),[{...newer,syncState:'unconfirmed'}])
  assert.deepEqual(placeSaved([{...done,at:2}],sent,done),[{...done,at:2}],'the same words: nothing to send')
  const failed={...sent,syncState:'unconfirmed'}
  assert.deepEqual(placeSaved([newer],sent,failed,true),[{...newer,syncState:'unconfirmed'}],'also when the slow one got no answer')
  assert.deepEqual(placeSaved([newer],sent,failed),[newer],'a clear refusal never landed')
})
test('an unsaved change the account turns out to have is saved',()=>{
  assert.deepEqual(mergeEvents([ROW],[{...SAVED,syncState:'unconfirmed',at:3}]),[SAVED])
  const other={...SAVED,title:'Other',syncState:'unconfirmed',at:3}
  assert.deepEqual(mergeEvents([ROW],[other]),[other])
})

test('a deletion with a lost answer: gone when the account no longer has it, refused when it does, unsure when it can’t be asked',async()=>{
  const real=globalThis.fetch,run=async(list,del=()=>{throw Error('lost')})=>{
    const seen=[];globalThis.fetch=async(path,{method})=>{seen.push(method+' '+path);return method==='DELETE'?del():list()}
    try{return [await removeEvent('google:t',SAVED.id),seen.length]}finally{globalThis.fetch=real}
  }
  assert.deepEqual(await run(()=>Response.json([])),[{ok:true},2])
  const [kept]=await run(()=>Response.json([ROW]),()=>Response.json({error:'saving_unavailable'},{status:503}));assert.equal(kept.ok,false);assert.equal(kept.unsure,undefined);assert.match(kept.problem.text,/back in the list/)
  const [unsure]=await run(()=>{throw Error('offline')});assert.equal(unsure.unsure,true);assert.match(unsure.problem.text,/couldn’t reach your account/)
  const list=globalThis.fetch;globalThis.fetch=async(_,{method})=>{if(method==='DELETE')return Response.json({error:'saving_unavailable'},{status:503});return Response.json([])}
  try{assert.equal((await removeEvent('google:t',RENT.id)).ok,false,'its first save may still be on the way, so not being listed proves nothing')}finally{globalThis.fetch=list}
  const [limit,asked]=await run(()=>Response.json([]),()=>Response.json({error:'daily_limit'},{status:429}));assert.equal(limit.ok,false);assert.equal(asked,1,'a clear refusal is not asked about again')
})

test('an entry put back after an unclear deletion is not a change typed here: the account decides at the next load',()=>{
  const back={...SAVED,title:'Old words',at:1,unsure:true}
  assert.deepEqual(waiting([back]),[]);assert.deepEqual(mergeEvents([ROW],[back]),[SAVED]);assert.deepEqual(mergeEvents([],[back]),[])
})
