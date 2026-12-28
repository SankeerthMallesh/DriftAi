// The dashboard only counts what is on the page. These pages are made up for the test and checked by hand.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {bubbles,curve,ticks} from '../src/dashboard/draw.ts'
import {noteSave,readDays} from '../src/dashboard/days.ts'
import {byGroup,checksFor,pageOf,readingSeconds,scoreOf,sentenceLength,shareOf,wordsIn} from '../src/dashboard/report.ts'
const facts={title:'Marlow Street Bakery, fresh bread',description:'Sourdough and rye baked every morning on Marlow Street. Order by noon.',lang:'en',viewport:true,h1:1,images:0,noAlt:0,emptyLinks:0,actions:1,phoneOrEmail:true,bytes:20480}
const section=(id,kind,heading,body='',items)=>({id,kind,heading,body,items})
const doc=sections=>({schemaVersion:1,name:'Marlow',purpose:'',theme:{},page:{id:'p',title:'t',description:'d',sections}})
const good=doc([{...section('a','hero','Bread by eight','Baked at five every morning.'),link:{label:'See bread',targetId:'b'}},section('b','services','Bread','We bake three loaves.',[{title:'Rye',body:'Dark and sour',price:'$7'},{title:'White',body:'Soft',price:'$5'}]),section('c','faq','Good to know','',[{title:'Do you deliver?',body:'Not yet.'},{title:'Can I freeze it?',body:'Yes, sliced.'}]),section('d','contact','Visit us in Marlow','Open Mon to Sat, 8 am to 2 pm.')])
const find=(checks,id)=>checks.find(c=>c.id===id)
test('words, sentences and reading time are counted from the text',()=>{
  assert.equal(wordsIn('Rye, $7.50 & “white”'),3)
  assert.equal(sentenceLength('One two three four. One two three four five six.'),5)
  assert.equal(sentenceLength('Rye\n$7'),null,'headings and prices are not sentences')
  const p=pageOf(good,facts),words=p.parts.reduce((n,s)=>n+s.main+s.list,0)
  assert.equal(readingSeconds(p),Math.round(words/230*60))
})
test('every check follows the page, and the score is passed over judged',()=>{
  const checks=checksFor(pageOf(good,facts))
  assert.equal(new Set(checks.map(c=>c.id)).size,checks.length)
  assert.equal(find(checks,'price').ok,true);assert.equal(find(checks,'hours').ok,true);assert.equal(find(checks,'enough').ok,false)
  assert.equal(find(checks,'alt').ok,null,'no pictures means there is nothing to judge')
  const s=scoreOf(checks)
  assert.equal(s.judged,checks.length-1);assert.equal(s.percent,Math.round(s.passed/s.judged*100))
  assert.equal(byGroup(checks).reduce((n,g)=>n+g.passed+g.open,0),s.judged)
  for(const c of checks)assert.equal(!!c.fix,c.ok===false,c.id+' gives advice only when something is wrong')
})
test('each problem is found on a page that has it',()=>{
  const bad=pageOf(doc([section('a','hero','Welcome','Lorem ipsum. Call 555-0100.')]),{...facts,title:'Hi',description:'',lang:'',viewport:false,h1:2,images:3,noAlt:1,emptyLinks:2,phoneOrEmail:false,bytes:3_000_000})
  assert.deepEqual(checksFor(bad).filter(c=>c.ok===true).map(c=>c.id),['sentences','blocks'].filter(id=>find(checksFor(bad),id).ok))
  assert.match(find(checksFor(bad),'alt').say,/^1 of 3 pictures has no description\.$/)
})
test('shares are of all words and add up to 100',()=>{
  const share=shareOf(pageOf(good,facts))
  assert.equal(share.reduce((n,s)=>n+s.percent,0),100)
  assert.deepEqual(shareOf(pageOf(doc([]),facts)),[],'an empty page has no chart')
})
test('bubbles never cover each other or leave the picture, whatever the numbers',()=>{
  for(let i=0;i<3000;i++){
    const shares=Array.from({length:i%4+1},(_,n)=>1+(i*(n*37+11))%97).sort((a,b)=>b-a),out=bubbles(shares)
    assert.equal(out.length,shares.length)
    out.forEach((a,n)=>{
      assert.ok(a.x-a.r>=-1&&a.x+a.r<=251&&a.y-a.r>=-1&&a.y+a.r<=215,JSON.stringify(shares))
      out.slice(n+1).forEach(b=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=a.r+b.r-5.5,JSON.stringify(shares)))
    })
  }
})
test('the curve touches every point and never dips under zero or over the top',()=>{
  const p=[0,49,0,28,25].map((y,x)=>({x:x*10,y})),path=curve(p),n=path.match(/-?[\d.]+/g).map(Number)
  assert.doesNotMatch(path,/NaN|Infinity/)
  assert.ok(n.filter((_,i)=>i%2).every(y=>y>=-.01&&y<=49.01),path)
  for(const top of [0,1,7,80,1234])assert.ok(ticks(top).at(-1)>=top)
})
test('saved days are real dates with counts, one account each, and damage reads as nothing',()=>{
  const box=new Map();globalThis.localStorage={getItem:k=>box.get(k)??null,setItem:(k,v)=>box.set(k,v)}
  noteSave('a',new Date(2026,11,27));noteSave('a',new Date(2026,11,27));noteSave('b',new Date(2026,11,1))
  assert.deepEqual(readDays('a'),{'2026-12-27':2});assert.deepEqual(readDays('b'),{'2026-12-01':1})
  for(const bad of ['{','[]','null','{"x":1,"2026-12-01":-3}']){box.set('drift-site-days:a',bad);assert.deepEqual(readDays('a'),{})}
})
test('visitors, search and sales say they are not connected instead of showing a number',()=>{
  const page=readFileSync(new URL('../src/dashboard/Dashboard.tsx',import.meta.url),'utf8')
  assert.match(page,/Nobody is being counted/)
  assert.doesNotMatch(page,/Math\.random|visitors?\s*[:=]\s*\d/i)
  assert.doesNotMatch(page+readFileSync(new URL('../src/dashboard/source.ts',import.meta.url),'utf8'),/\bfetch\(/,'reading a site makes no network call')
})
