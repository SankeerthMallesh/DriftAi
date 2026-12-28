// Controls the owner asked to remove from the landing page, and the ones that must stay.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {test} from 'node:test'
const dir=new URL('../src/',import.meta.url)
const read=name=>readFileSync(new URL(name,dir),'utf8')
const all=readdirSync(dir,{recursive:true}).filter(f=>f.endsWith('.tsx')).map(f=>[f,read(f)])
test('no chat bubble on the character, no Replay flight and no pause control',()=>{
  for(const [file,text] of all)assert.doesNotMatch(text,/guide-bubble|home-replay|Replay flight/i,file)
  assert.doesNotMatch(read('LandingPage.tsx'),/\bPause\b|\bPlay\b|aria-label="(Pause|Play|Resume)/)
})
test('Try chat, the advisor button and the reduced-motion switch stay',()=>{
  const page=read('LandingPage.tsx')
  assert.match(page,/onClick=\{\(\) => openTeam\('auto'\)\}><MessageCircle [^>]*\/> Try chat/)
  assert.match(page,/onClick=\{\(\) => openTeam\(bot\.bot_id\)\}/)
  assert.match(page,/<AdvisorChat .*target=\{chatting\}/)
  assert.equal(page.match(/<Transit [^>]*reduced=\{reduced\}/g).length,2)
})
test('the header reaches every live page and a settings menu, and has no Methodology entry',()=>{
  const page=read('LandingPage.tsx')
  const pages=/const pages = <>([\s\S]*?)<\/>/.exec(page)[1]
  assert.equal(page.match(/<nav [^>]*aria-label="(?:Main|Mobile) navigation"/g).length,2)
  assert.match(page,/const PLACES = \[\['Websites', '#websites'\], \['Numbers', '#numbers'\], \['Advisors', '#advisors'\]\]/)
  assert.match(pages,/PLACES\.map/)
  for(const [view,name] of [['skills','Skills'],['dashboard','Dashboard'],['questions','Questions']])assert.match(pages,new RegExp("open\\('"+view+"'\\)\\}>"+name))
  assert.doesNotMatch(pages,/Methodology/)
  assert.match(page,/<SettingsMenu [^>]*onToggleTheme=\{onToggleTheme\}/)
  assert.match(page,/onConnections=\{\(\) => open\('connections'\)\}/)
  assert.doesNotMatch(page,/<(Moon|Sun)\b/)
  assert.ok([...page.matchAll(/open\('how-it-works'\)/g)].length>=2,'the methodology page is still reachable')
  assert.match(page,/<Socials \/>/);assert.match(page,/<ShareDrift \/>/)
})
