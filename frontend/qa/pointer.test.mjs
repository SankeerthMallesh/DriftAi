// The real pointer is never hidden, and moving it only restyles characters you can see.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {test} from 'node:test'
const src=new URL('../src/',import.meta.url)
const files=readdirSync(src,{recursive:true}).filter(f=>/\.(css|tsx?)$/.test(f))
test('nothing in the site hides the computer’s own pointer',()=>{
  for(const f of files)assert.doesNotMatch(readFileSync(new URL(f,src),'utf8'),/cursor\s*:\s*['"]?none/,f)
})
test('characters off the screen or already looking the right way are not written to',async()=>{
  const saved={window:globalThis.window,document:globalThis.document,raf:globalThis.requestAnimationFrame,IO:globalThis.IntersectionObserver}
  let run,seen;const on={}
  globalThis.window={matchMedia:q=>({matches:!q.includes('reduce')}),addEventListener:(n,f)=>{on[n]=f},removeEventListener(){}}
  globalThis.document={documentElement:{addEventListener(){},removeEventListener(){}}}
  globalThis.requestAnimationFrame=f=>{run=f;return 1}
  globalThis.IntersectionObserver=class{constructor(f){seen=f}observe(){}unobserve(){}}
  try{
    const {follow}=await import('../src/botLook.ts?pointer')
    const bot=left=>({writes:0,style:{setProperty(){bot.count.set(me(left),(bot.count.get(me(left))??0)+1)},removeProperty(){}},getBoundingClientRect:()=>({left,top:0,width:50,height:50})})
    const me=l=>l;bot.count=new Map()
    const near=bot(0),far=bot(5000)
    follow(near);follow(far)
    seen([{target:near,isIntersecting:true},{target:far,isIntersecting:false}])
    const move=(x,y)=>{on.pointermove({pointerType:'mouse',clientX:x,clientY:y});run()}
    move(500,200)
    const first=bot.count.get(0)
    assert.ok(first>0);assert.equal(bot.count.get(5000),undefined)
    move(501,200);move(502,200)
    assert.equal(bot.count.get(0),first)
    move(-400,-300);assert.ok(bot.count.get(0)>first)
  }finally{globalThis.window=saved.window;globalThis.document=saved.document;globalThis.requestAnimationFrame=saved.raf;globalThis.IntersectionObserver=saved.IO}
})
