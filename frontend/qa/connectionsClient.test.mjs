// The browser side of Connections and the business profile. No network: every reply here is written in the test.
import assert from 'node:assert/strict'
import {afterEach,test} from 'node:test'
import {arrival,forgetArrival,connect,disconnect,loadStatus,readItems,resultFrom} from '../src/connections.ts'
import {ACCOUNTS,fit,handleFor,NO_PROFILE,readProfile,saveProfile} from '../src/profile.ts'
const real=globalThis.fetch
afterEach(()=>{globalThis.fetch=real;delete globalThis.localStorage})
const reply=(status,body)=>{const calls=[];globalThis.fetch=async(url,init)=>{calls.push([init.method,url]);return new Response(typeof body==='string'?body:JSON.stringify(body),{status})};return calls}

test('a site with no connection server says it could not check, never that something is connected',async()=>{
  for(const [status,body] of [[404,'<html>'],[503,{error:'backend unavailable'}],[200,{ok:true}],[200,'']]){reply(status,body);assert.deepEqual(await loadStatus(),{state:'offline',why:'missing'})}
  globalThis.fetch=async()=>{throw new Error('offline')}
  assert.deepEqual(await loadStatus(),{state:'offline',why:'unreachable'})
  reply(200,{ok:true,signedIn:'yes',services:[{id:'notion'},{id:'bank'}]})
  const s=await loadStatus()
  assert.equal(s.signedIn,false)
  assert.deepEqual(s.services.map(x=>x.id),['notion'])
})
test('Connect only ever opens the service’s own sign-in page',async()=>{
  const went=[],go=u=>went.push(u)
  for(const url of ['https://evil.example/','https://accounts.google.com.evil.example/o/oauth2/v2/auth?x','https://accounts.google.com/o/oauth2/v2/auth?x','javascript:alert(1)',undefined]){
    reply(200,{ok:true,url}); assert.match(await connect('notion',go),/unexpected address/)
  }
  assert.deepEqual(went,[])
  const calls=reply(200,{ok:true,url:'https://api.notion.com/v1/oauth/authorize?state=1'})
  assert.equal(await connect('notion',go),null)
  assert.deepEqual(calls,[['POST','/api/connect/notion']])
  assert.equal(went.length,1)
  reply(409,{error:'not_set_up'});assert.match(await connect('notion',go),/not set up/)
  assert.equal(went.length,1)
})
test('disconnect admits when the service did not confirm, and a failed read shows no items',async()=>{
  reply(200,{ok:true,revoked:true});assert.match((await disconnect('notion')).text,/access is removed/)
  reply(200,{ok:true,revoked:false});assert.match((await disconnect('notion')).text,/did not confirm/)
  reply(502,{error:'service_error',items:[{title:'x'}]});assert.equal((await readItems('notion')).items,null)
})
test('only known words in the address become a message',()=>{
  assert.deepEqual(resultFrom('#connections=connected:notion'),{good:true,text:'Notion is connected.'})
  assert.equal(resultFrom('#connections=declined:google-calendar').good,false)
  for(const h of ['','#connections','#connections=<b>hi','#connections=constructor','#connections=connected:notion&x=1','#connections=you_won'])assert.equal(resultFrom(h),null,h)
})
test('the profile stays under its own person, survives bad storage and is removed when emptied',()=>{
  const box=new Map();globalThis.localStorage={getItem:k=>box.get(k)??null,setItem:(k,v)=>box.set(k,v),removeItem:k=>box.delete(k)}
  assert.equal(saveProfile('a',{...NO_PROFILE,business:'Willow'}),true)
  assert.equal(readProfile('a').business,'Willow');assert.equal(readProfile('b').business,'')
  saveProfile('a',NO_PROFILE);assert.equal(box.size,0)
  box.set('drift-profile:a','{"business":5,"about":"'+'x'.repeat(900)+'"}');assert.equal(readProfile('a').business,'');assert.equal(readProfile('a').about.length,400)
  box.set('drift-profile:a','{');assert.deepEqual(readProfile('a'),NO_PROFILE)
  globalThis.localStorage={getItem(){throw 1},setItem(){throw 1},removeItem(){throw 1}}
  assert.equal(saveProfile('a',{...NO_PROFILE,business:'W'}),false);assert.deepEqual(readProfile('a'),NO_PROFILE)
})
test('prepared text fits each account, invents nothing and links only to official pages',()=>{
  const p={...NO_PROFILE,business:'Café Zoë & Sons Bakery of Greater Portland',about:'Fresh sourdough '.repeat(24),place:'Portland',email:'hello@example.com'}
  assert.equal(handleFor('Café Zoë & Sons',15),'cafezoeandsons')
  assert.equal(fit('one two three',8),'one two')
  const limits={instagram:{Name:30,Bio:150},tiktok:{Name:30,Bio:80},x:{Name:50,Bio:160},google:{Description:750}}
  for(const a of ACCOUNTS){
    const rows=Object.fromEntries(a.make(p))
    for(const [k,max] of Object.entries(limits[a.id]))assert.ok(rows[k].length<=max,a.id+' '+k+' '+rows[k].length)
    assert.ok(['business.google.com','www.instagram.com','www.tiktok.com','x.com'].includes(new URL(a.url).hostname))
    assert.ok(a.make(NO_PROFILE).every(([,v])=>!v),a.id+' must stay empty')
  }
})

test('coming back from a provider opens the Connections page for every signed-in visitor, plan or no plan', async () => {
  const { addressAfter, deskAt } = await import('../src/deskAddress.ts')
  assert.equal(addressAfter('#connections','simulator'),'/'); assert.equal(addressAfter('#connections','dashboard'),'/#dashboard')
  assert.equal(addressAfter('#connections=connected:notion','connections'),null); assert.equal(addressAfter('#example','simulator'),null)
  for (const h of ['#connections', '#connections=connected:notion', '#connections=cancelled']) assert.equal(deskAt(h), 'connections')
  assert.equal(deskAt('#dashboard'), 'dashboard'); assert.equal(deskAt('#skills'), 'skills')
  for (const h of ['', '#main', '#connectionsx', '#constructor']) assert.equal(deskAt(h), null)
})

test('the result of connecting survives the page being rebuilt while sign-in is confirmed, then is forgotten',()=>{
  forgetArrival(); assert.equal(arrival('#connections',1000),null)
  assert.equal(arrival('#connections=connected:notion',1000).good,true)
  assert.equal(arrival('#connections',3000).text,'Notion is connected.')
  assert.equal(arrival('#connections',30000),null)
  arrival('#connections=expired',40000); assert.equal(arrival('#connections',41000).good,false)
  forgetArrival(); assert.equal(arrival('#connections',41000),null)
  assert.equal(arrival('#connections=<b>x',42000),null)
})
