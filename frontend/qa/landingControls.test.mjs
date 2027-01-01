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
test('Try chat, the characters and the reduced-motion switch stay',()=>{
  const page=read('LandingPage.tsx')
  assert.match(page,/className="team-link[^"]*"[\s\S]{0,200}Try chat/)
  // The owner took the eight off the message box. They live in their own section, where pressing one and then Talk opens a chat.
  assert.doesNotMatch(page.slice(page.indexOf('className="hero'),page.indexOf('<Film')),/BotAvatar/)
  assert.match(page.slice(page.indexOf('id="advisors"')),/bots\.map\([^\n]*<BotAvatar[\s\S]*openTeam\(bot\.bot_id\)/)
  assert.equal([...page.matchAll(/<Transit [^>]*reduced=\{reduceMotion\}/g)].length,2)
})
test('the header has six working tabs, Pricing when plans are on, and a settings menu, and no Methodology entry',()=>{
  const page=read('LandingPage.tsx')
  // The desktop and phone menus draw the same list.
  assert.equal([...page.matchAll(/<nav (?=[^>]*aria-label="(?:Main|Mobile) navigation")[\s\S]*?\{pages\}[\s\S]*?<\/nav>/g)].length,2)
  const pages=page.slice(page.indexOf('const pages = <>'),page.indexOf('</>',page.indexOf('const pages = <>')))
  const places=[...page.match(/const PLACES = \[(.*)\]/)[1].matchAll(/\['([^']+)', '#([^']+)'\]/g)]
  const names=[...places.map(m=>m[1]),...[...pages.matchAll(/>([A-Z][a-z ]+)<\//g)].map(m=>m[1])]
  assert.deepEqual(names,['Websites','Numbers','Advisors','Skills','Dashboard','Pricing','Questions'])
  // Pricing is left out of the live site until plans are switched on.
  assert.match(pages,/\{PLANS_ON && <button [^\n]*>Pricing<\/button>\}/)
  assert.match(page,/'Start for free'/)
  const sections=page+read('landing/Showcase.tsx')+read('landing/WhereItGoes.tsx')
  for(const [,,id] of places)assert.match(sections,new RegExp('<section id="'+id+'"'))
  // What Drift does, asks for and can't do is still on the page, and each advisor can still be talked to.
  assert.match(sections,/id="promise"/)
  assert.match(page,/<SettingsMenu [^\n]*onCustomize=\{setEditing\}/)
  assert.match(page,/<SettingsMenu [^>]*onToggleTheme=\{onToggleTheme\}/)
  assert.match(page,/onConnections=\{\(\) => open\('connections'\)\}/)
  assert.doesNotMatch(page,/<(Moon|Sun)\b/)
  assert.match(page,/<Socials \/>/);assert.match(page,/<ShareDrift \/>/)
  assert.match(page,/onClick=\{\(\) => openTeam\(bot\.bot_id\)\}>Talk to/)
  assert.ok([...page.matchAll(/open\('how-it-works'\)/g)].length>=2,'the methodology page is still reachable')
})

test('Dashboard, Skills, Connections and Pricing follow the chosen theme',()=>{
  const css=read('desk.css'),names=at=>{const i=css.indexOf(at);assert.ok(i>=0,at);return new Set([...css.slice(i,css.indexOf('}',i)).matchAll(/--([\w-]+):/g)].map(m=>m[1]))}
  const dark=names('#root .desk-page{--bg'),light=names(':root[data-theme=light] #root .desk-page{')
  // The rest are the same in both: the ink on a pastel, the easing, and no shadow.
  assert.deepEqual([...dark].filter(n=>!light.has(n)),['shade','dark','out'])
  // A grey written straight into these files would stay dark in the light theme.
  for(const file of ['dashboard/dashboard.css','skills/skills.css','billing/plans.css'])for(const [,hex] of read(file).matchAll(/background[^;{}]*#([0-9a-f]{6})\b/g)){ const rgb=hex.match(/../g).map(v=>parseInt(v,16));assert.ok(Math.max(...rgb)-Math.min(...rgb)>12,`${file}: #${hex}`) }
  for(const file of ['App.tsx','PublicTour.tsx'])assert.match(read(file),/<Desk [^\n]*light=\{light\} onToggleTheme=/)
})
