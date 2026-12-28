// Skills are written instructions for the AI. They add method and tone, never facts or powers.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {asRequest,choose,clean,fits,fromFile,LIBRARY,MAX_MINE,MAX_TEXT,MAX_USED,toFile} from '../src/skills/library.ts'
import {readSkills,saveSkills,switchedOn} from '../src/skills/store.ts'
const box=new Map();let full=false
globalThis.localStorage={getItem:k=>box.get(k)??null,setItem:(k,v)=>{if(full)throw new Error('full');box.set(k,v)}}
globalThis.dispatchEvent=()=>true
test('every built-in skill is complete, short enough and works offline',()=>{
  assert.equal(new Set(LIBRARY.map(s=>s.id)).size,LIBRARY.length)
  for(const s of LIBRARY){assert.ok(s.name&&s.about&&s.text.length<=MAX_TEXT&&s.places.length,s.id);assert.doesNotMatch(s.text+s.about,/—|https?:|colour/,s.id)}
})
test('a skill is used only when switched on, in its place, and when the words match',()=>{
  const menu=LIBRARY.find(s=>s.id==='menu-first')
  assert.ok(fits(menu,'A page for my CAFÉ.'));assert.ok(!fits(menu,'A page for a barber'),'“bar” is not inside “barber”')
  assert.deepEqual(choose([],'site','cafe menu'),[])
  assert.ok(choose(LIBRARY,'site','cafe menu').every(s=>s.places.includes('site')))
  const picked=choose(LIBRARY,'site','a simple cafe page with a menu, prices and booking')
  assert.equal(picked.length,MAX_USED);assert.ok(picked[0].cues.length,'the ones that match go first')
  assert.ok(choose(LIBRARY,'site','cafe',500).reduce((n,s)=>n+s.text.length,0)<=500)
})
test('the AI is told that skills hold no facts and come after the rules',()=>{
  assert.equal(asRequest([]),'')
  assert.match(asRequest([{name:'Calm',text:'Be calm.'}]),/no facts about the business, and the rules above win\.\n\[Calm\]\nBe calm\./)
})
test('a skill file survives a round trip, and a bad file says why',()=>{
  const mine=clean({name:'My "voice": warm',about:'Two\nlines',text:'Say hello.\n- Always.',places:['chat'],cues:['Hello','hello']})
  const back=fromFile(toFile(mine))
  assert.deepEqual({...back.skill,id:''},{...mine,id:''});assert.equal(back.cut,false)
  assert.match(fromFile('hello').error,/no name at the top/);assert.match(fromFile('---\nname: x\n---\n').error,/needs a name and some instructions/)
  assert.equal(fromFile(`---\nname: long\n---\n${'a'.repeat(MAX_TEXT+5)}`).cut,true)
  assert.equal(clean({name:'a',text:'x\u202Ey\u200Bz'}).text,'xyz','hidden characters are removed')
})
test('saving keeps accounts apart, refuses quietly broken data, and says when the browser is full',()=>{
  assert.equal(saveSkills('a',s=>({...s,on:['plain-words']})),true)
  assert.deepEqual(switchedOn(readSkills('a')).map(s=>s.id),['plain-words']);assert.deepEqual(readSkills('b').on,[])
  full=true;assert.equal(saveSkills('a',s=>({...s,on:[]})),false);full=false
  assert.deepEqual(readSkills('a').on,['plain-words'])
  for(const bad of ['{','[]','{"on":["made-up"],"mine":[{"id":"plain-words","name":"x","text":"y"},null,3]}']){box.set('drift-skills:a',bad);assert.deepEqual(readSkills('a'),{on:[],mine:[]})}
  box.set('drift-skills:a',JSON.stringify({on:[],mine:Array.from({length:99},(_,i)=>({id:'mine-'+i,name:'n'+i,text:'t'}))}));assert.equal(readSkills('a').mine.length,MAX_MINE)
})
test('the page installs nothing and calls no one',()=>{
  for(const f of ['SkillsPage.tsx','store.ts','library.ts'])assert.doesNotMatch(readFileSync(new URL('../src/skills/'+f,import.meta.url),'utf8'),/\bfetch\(|\beval\(|new Function|importScripts/)
})
