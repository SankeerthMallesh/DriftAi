import assert from 'node:assert/strict'
import test from 'node:test'
import { browserSlot, ManualProject, projectScope, rebuild, snapshot } from '../../src/intelligence/site/manualProject.ts'
import { composePage } from '../../src/intelligence/site/blankPage.ts'
import { applyEdits } from '../../src/intelligence/site/editor.ts'

const {doc} = composePage({name:'Studio North', headline:'Meet the makers', intro:'Made by hand.', color:'blue',layout:'centered',
  sections:[{heading:'Our workshop',body:'Small batch ceramics.',layout:'editorial'},{heading:'Process',body:'From clay to glaze.',layout:'centered'}]})
function page(id:number, project=1) {
  return {id,project,aiDraft:false,doc:{...doc,name:'Studio '+id},html:'DO NOT PERSIST',src:'blob:private',brief:'not public',credential:'mock context'}
}
const first = {pages:[page(1)],index:0}
const edits = {pages:[page(1),page(2),page(3)],index:1}

// FIFO transactions with staged writes. Exercise the production IDB adapter,
// including an abort after put success, without reading or writing browser data.
function database() {
  const records = new Map<string,string>()
  let queue = Promise.resolve()
  const faults = { quota:false, denied:false, blocked:false, version:false, failClear:false }
  const factory = {
    open() {
      if (faults.denied) throw Error('Storage disabled')
      const request:any = {result:{
        close(){},
        transaction(name:string,mode:string){
          assert.equal(name,'drafts')
          let read:any, key='', next:string|null|undefined, aborted=false
          const tx:any = {
            abort(){aborted=true},
            objectStore:()=>({
              get(k:string){key=k;read={};return read},
              put(v:string,k:string){assert.equal(mode,'readwrite');assert.equal(k,key);next=v},
              delete(k:string){assert.equal(mode,'readwrite');assert.equal(k,key);next=null}
            })
          }
          queue=queue.then(()=>{
            read.result=records.get(key)
            read.onsuccess()
            if (next===null && faults.failClear) aborted=true
            if (next && faults.quota) {aborted=true;tx.error=new DOMException('full','QuotaExceededError')}
            if (aborted) return tx.onabort()
            if (next===null) records.delete(key)
            else if (next) records.set(key,next)
            tx.oncomplete()
          })
          return tx
        }
      }}
      queueMicrotask(()=>{
        if (faults.version) {request.error=new Error('VersionError');request.onerror();return}
        if (faults.blocked) request.onblocked()
        request.onsuccess()
      })
      return request
    }
  }
  async function tab(key='guest') {
    const editor = new ManualProject()
    await editor.load(browserSlot(key,factory as unknown as IDBFactory))
    return editor
  }
  return {faults,records,tab,raw:()=>records.get('guest')!}
}

test('persistence requires opt-in and stores page documents only',async()=>{
  const db=database(), a=await db.tab()
  await a.save(first)
  assert.equal(db.records.size,0)
  await a.save(first,true)
  assert.equal(a.get().phase,'saved')
  assert.doesNotMatch(db.raw(),/DO NOT PERSIST|blob:|not public|credential|html|aiDraft|project|brief|mock context/)
  const b=await db.tab()
  assert.equal(b.get().phase,'available')
  assert.equal(b.get().draft?.pages[0].doc.name,'Studio 1')
  await b.save(first,true)
  assert.equal(b.get().phase,'available')
})
test('reload reconstructs editable HTML and redo, branch after undo survives a second reload',async()=>{
  const db=database(), a=await db.tab()
  await a.save(first,true)
  await a.save(edits)
  const b=await db.tab()
  const restored=rebuild(b.get().draft!,html=>'data:text/html,'+encodeURIComponent(html))
  assert.equal(restored.index,1)
  assert.deepEqual(restored.pages.map(r=>r.id),[1,2,3])
  assert.match(restored.pages[1].html,/Meet the makers/)
  assert.ok(restored.pages[1].src.startsWith('data:text/html,'))
  b.attach(restored.pages[0].project)
  const edit=applyEdits(restored.pages[1].doc,[{op:'replaceText',targetId:'hero',field:'heading',value:'New heading'}])
  assert.ok(edit.ok)
  await b.save({pages:[...restored.pages.slice(0,2),{...page(4),doc:edit.document}],index:2})
  const next=(await db.tab()).get().draft!
  assert.deepEqual(next.pages.map(r=>r.id),[1,2,4])
  assert.equal(next.pages[next.index].doc.page.sections[0].heading,'New heading')
})
test('failed preview does not attach the loaded save or write anything',async()=>{
  const db=database()
  await (await db.tab()).save(edits,true)
  const old=db.raw(), b=await db.tab()
  assert.throws(()=>rebuild(b.get().draft!,()=>null))
  await b.save(first)
  assert.equal(db.raw(),old)
  assert.equal(b.get().phase,'available')
})
test('automatic edits are serialized and a new project or model branch cannot replace the saved one',async()=>{
  const db=database(), a=await db.tab()
  await Promise.all([a.save(first,true),a.save({...edits,index:2}),a.save(edits)])
  assert.equal((await db.tab()).get().draft?.index,1)
  const old=db.raw()
  await a.save({pages:[page(4,4)],index:0},true)
  await a.save({pages:[{...page(4),aiDraft:true}],index:0},true)
  assert.equal(db.raw(),old)
  const only=snapshot({pages:[page(1),page(2,2),page(3,2),{...page(4,2),aiDraft:true}],index:1})
  assert.equal(only.index,0)
  assert.deepEqual(only.pages.map(r=>r.id),[2,3])
})
test('damaged data, incompatible format, bad IDs, cursor, nested content and unknown fields block overwrites',async()=>{
  const db=database()
  await (await db.tab()).save(edits,true)
  const valid=db.raw()
  const mutated=(fn:(v:any)=>void)=>{const v=JSON.parse(valid);fn(v);return JSON.stringify(v)}
  for(const raw of ['{','null',valid+'x','{'+ ' '.repeat(524288)+'}',mutated(v=>v.version=2),
    mutated(v=>v.pages[2].id=1),mutated(v=>v.pages[0].id=-2),mutated(v=>v.index=3),
    mutated(v=>v.pages[2].doc.schemaVersion=2),mutated(v=>v.pages[0].doc.page.sections[0].heading='<script>'),
    mutated(v=>v.pages[1].html='<script>'),mutated(v=>v.pages=[]),mutated(v=>v.pages=Array(17).fill(v.pages[0]))]){
    db.records.set('guest',raw)
    const a=await db.tab()
    assert.ok(['invalid','unsupported'].includes(a.get().phase))
    assert.equal(a.get().draft,undefined)
    await a.save(first,true)
    await a.clear(()=>false)
    assert.equal(db.raw(),raw)
  }
})
test('invalid new documents never replace a valid save, including oversized histories',async()=>{
  const db=database(), a=await db.tab()
  await a.save(first,true)
  const old=db.raw()
  await a.save({pages:[{...page(1),doc:{...doc,name:'<script>'}}],index:0})
  assert.equal(a.get().phase,'failed')
  await a.save({pages:Array.from({length:17},(_,i)=>page(i+1)),index:1},true)
  assert.equal(db.raw(),old)
  await a.save({pages:Array.from({length:16},(_,i)=>page(i+1)),index:15},true)
  assert.equal((await db.tab()).get().draft?.pages.length,16)
})
test('late quota abort keeps prior bytes, queued work stays in memory, retry is explicit',async()=>{
  const db=database(), a=await db.tab()
  await a.save(first,true)
  const old=db.raw()
  db.faults.quota=true
  await Promise.all([a.save(edits),a.save({...edits,index:2})])
  assert.equal(a.get().phase,'failed')
  assert.match(a.get().message!,/full/)
  assert.equal(db.raw(),old)
  db.faults.quota=false
  await a.save(edits)
  assert.equal(db.raw(),old)
  await a.save(edits,true)
  assert.equal(a.get().phase,'saved')
  assert.notEqual(db.raw(),old)
})
test('blocked, newer database, and denied storage keep previous bytes',async()=>{
  for(const fail of ['denied','blocked','version'] as const){
    const db=database()
    await (await db.tab()).save(first,true)
    const old=db.raw()
    db.faults[fail]=true
    const a=await db.tab()
    assert.equal(a.get().phase,'unavailable')
    await a.save(first,true)
    await a.clear(()=>true)
    assert.equal(db.raw(),old)
  }
})
test('two first saves race, stale writer and stale clear both fail without replacing the winner',async()=>{
  const db=database(), a=await db.tab(), b=await db.tab()
  await Promise.all([a.save(first,true),b.save(edits,true)])
  assert.equal(a.get().phase,'saved')
  assert.equal(b.get().phase,'conflict')
  const c=await db.tab(), d=await db.tab(), e=await db.tab()
  c.attach(1)
  await a.save(edits)
  const winner=db.raw()
  await c.save({...edits,index:0})
  await d.clear(()=>true)
  await e.check()
  for(const tab of [c,d,e]) assert.equal(tab.get().phase,'conflict')
  assert.equal(db.raw(),winner)
})
test('clear requires confirmation, survives failure and stops autosave including stale resurrection',async()=>{
  const db=database(), a=await db.tab()
  await a.save(first,true)
  const old=db.raw(), b=await db.tab()
  b.attach(1)
  await a.clear(()=>false)
  assert.equal(db.raw(),old)
  db.faults.failClear=true
  await a.clear(()=>true)
  assert.equal(db.raw(),old)
  db.faults.failClear=false
  await a.clear(()=>true)
  await a.save(edits)
  await b.save(edits)
  assert.equal(a.get().phase,'empty')
  assert.equal(b.get().phase,'conflict')
  assert.equal(db.records.size,0)
})
test('guest and verified scopes are isolated, clearing corrupt data is scope specific',async()=>{
  const db=database(), a=await projectScope('alice'), b=await projectScope('bob')
  assert.equal(await projectScope(null),'guest')
  assert.notEqual(a,b)
  assert.doesNotMatch(a,/alice/)
  await (await db.tab(a)).save(edits,true)
  db.records.set('guest','{bad')
  assert.equal((await db.tab(b)).get().phase,'empty')
  await (await db.tab()).clear(()=>true)
  assert.equal(db.records.size,1)
  assert.equal((await db.tab(a)).get().phase,'available')
})

test('a page with lists can be saved and read back', async () => {
  const items = [{title:'Do you slice?',body:'Yes, thick or thin.'}]
  const full = {...doc, page:{...doc.page, sections:[...doc.page.sections, {id:'questions',kind:'faq' as const,heading:'Questions',layout:'rows',items}]}}
  let kept: string|null = null
  const slot = {read:async()=>kept, replace:async(_:string|null,next:string|null)=>{kept=next}}
  const one = new ManualProject()
  await one.load(slot)
  await one.save({pages:[{id:1,project:1,aiDraft:false,doc:full}],index:0}, true)
  assert.equal(one.get().phase, 'saved')
  const two = new ManualProject()
  await two.load(slot)
  assert.equal(two.get().phase, 'available')
  assert.deepEqual(two.get().draft?.pages[0].doc.page.sections.at(-1)?.items, items)
})
