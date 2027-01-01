// In the dark, what is in front is lighter: page, card, pop-up.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {test} from 'node:test'
import {PALETTE,resolvePalette} from '../src/intelligence/site/theme.ts'
const dir=new URL('../src/',import.meta.url),read=name=>readFileSync(new URL(name,dir),'utf8')
const css=read('theme.css'),rule=css.match(/\[data-theme=dark\] :is\(([^{]*)\)\{\s*(--bg[^}]*)\}/)
const light=(text,name)=>Number(text.match(new RegExp(`--${name}:oklch\\(([.\\d]+)`))[1])
test('each step towards the reader is lighter, and a pop-up starts above the cards',()=>{
  const page=css.slice(0,css.indexOf('[data-theme=light]')),up=rule[2]
  for(const t of [page,up])assert.ok(light(t,'bg')<light(t,'panel')&&light(t,'panel')<light(t,'raised'))
  assert.ok(light(up,'panel')>light(page,'raised'))
})
test('every window in the app is either a full screen or gets the lighter surface',()=>{
  const full=['advisor-chat','sb','dcam','dcall','talk'],lifted=rule[1]
  const files=readdirSync(dir,{recursive:true}).filter(f=>f.endsWith('.tsx'))
  let seen=0
  for(const f of files)for(const [tag] of read(f).matchAll(/<dialog\b.*/g)){
    const name=tag.match(/className="([\w-]+)/)?.[1];seen++
    if(!name){assert.equal(f,'CalendarView.tsx');continue}
    assert.ok(full.includes(name)||lifted.includes('.'+name),`${f}: add .${name} to the pop-up rule in theme.css`)
  }
  assert.ok(seen>10)
  for(const name of ['.dmenu','.settings-panel','.ac-pop','.drift-cal dialog'])assert.ok(lifted.includes(name),name)
})
test('dark sites Drift makes follow it too: cards are lighter than the page',()=>{
  const lum=h=>{const [r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b}
  const dark=Object.keys(PALETTE).filter(k=>lum(PALETTE[k].bg)<.2);assert.ok(dark.length)
  for(const palette of dark)for(const accent of [undefined,'#4f7cff','#ffd84d']){const c=resolvePalette({palette,accent});assert.ok(lum(c.surface)>lum(c.bg),palette)}
})
