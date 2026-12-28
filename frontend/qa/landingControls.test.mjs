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
test('Try chat, the character button and the reduced-motion switch stay',()=>{
  const page=read('LandingPage.tsx')
  assert.match(page,/className="team-link"[\s\S]{0,200}Try chat/)
  assert.match(page,/className="hero-guide" onClick=\{\(\) => openTeam\('auto'\)\}/)
  assert.match(page,/<Transit [^>]*reduced=\{reduceMotion\}/)
})
test('the header has five working tabs and a settings menu, and no Methodology entry',()=>{
  const page=read('LandingPage.tsx')
  const navs=[...page.matchAll(/<nav (?:aria-label="(?:Main|Mobile) navigation"|className="home-mobile-nav")[\s\S]*?<\/nav>/g)].map(m=>m[0])
  assert.equal(navs.length,2)
  for(const nav of navs){
    assert.doesNotMatch(nav,/Methodology/)
    const names=[...nav.matchAll(/>([A-Z][a-z ]+)<\//g)].map(m=>m[1]).filter(n=>!['Workspace','Sign in'].includes(n))
    assert.deepEqual(names,['Build a site','Advisors','Skills','Dashboard','Questions'])
  }
  // The café calculator was replaced, at the owner's request, by what Drift does, asks for and can't do.
  assert.match(read('Promise.tsx'),/id="promise"/)
  assert.match(read('Crew.tsx'),/id="advisors"/)
  assert.match(page,/<Crew [^>]*onTalk=\{openTeam\}/);assert.match(page,/<OurPromise /)
  assert.match(page,/<SettingsMenu [^>]*onToggleTheme=\{onToggleTheme\}/)
  assert.doesNotMatch(page,/<(Moon|Sun)\b/)
  assert.ok([...page.matchAll(/onNavigate\('how-it-works'\)|onNavigate=\{onNavigate\}/g)].length>=2,'the methodology page is still reachable')
})
