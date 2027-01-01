// The characters: their stories, and the ways to change them.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {ADVISORS} from '../src/advisors.ts'
import {BOTS} from '../src/fallbackBots.ts'
import {EYES,EYEWEAR,HATS,NECKWEAR,SHAPES,TEXTURES} from '../src/botArt.ts'
import {originals,randomLook,shuffled} from '../src/lookTools.ts'
const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8'),ids=BOTS.map(b=>b.bot_id)
test('each character has its own short story that stays true after a new name or look',()=>{
  assert.equal(new Set(ids.map(id=>ADVISORS[id].story)).size,8)
  for(const id of ids){const s=ADVISORS[id].story;assert.ok(s.length>90&&s.length<230,id);assert.doesNotMatch(s,/—|\b(he|she|his|her)\b|glasses|beanie|headset|pencil|\bcap\b|lily|Penny|Quill|Poppy|Otis|Sage|Miles|Joy|Max\b/i,id)}
})
test('a shuffled look uses only what Drift can draw, and names are kept',()=>{
  for(let i=0;i<600;i++){const r=i/600,l=randomLook('Pip',()=>r);for(const [list,v] of [[SHAPES,l.shape],[TEXTURES,l.texture],[EYES,l.eyes],[EYEWEAR,l.eyewear],[HATS,l.hat],[NECKWEAR,l.neck]])assert.ok(list.includes(v));assert.equal(l.name,'Pip')}
  const before={finance_bot:{hue:12,accessory:'none',hat:'cap',name:'Pip'}}
  assert.deepEqual(Object.keys(shuffled(ids,before)),ids);assert.equal(shuffled(ids,before).finance_bot.name,'Pip')
  assert.deepEqual(originals(ids,before).finance_bot,{hue:null,accessory:'none',name:'Pip'})
})
test('the line-up needs no choice, has no row of Chat buttons, and works from the keyboard',()=>{
  const crew=read('Crew.tsx')
  assert.match(crew,/You don’t have to choose one/)
  assert.equal(crew.match(/onTalk\(/g).length,1,'one way in, not one button per card')
  for(const key of ['ArrowRight','ArrowLeft','Home','End'])assert.match(crew,new RegExp(key))
  assert.match(crew,/role="tablist"/);assert.match(crew,/role="tabpanel"/)
})
test('Settings can open one character, shuffle all of them, go back, and undo',()=>{
  const s=read('SettingsMenu.tsx')
  for(const w of ['Shuffle looks','Original looks','Undo','Couldn’t save'])assert.ok(s.includes(w),w)
  assert.match(read('Appearance.tsx'),/Surprise me/)
})
test('websites are built by the little builders, and other waits are a race. Neither shows made-up progress',()=>{
  assert.equal(read('TemplateStudio.tsx').match(/<BotBuilders /g).length,2)
  for(const f of ['App.tsx','PublicTour.tsx','TemplateStudio.tsx'])assert.match(read(f),/<BotRace /,f)
  assert.doesNotMatch(read('BotLoader.tsx'),/%|progressbar|Math\.random/)
  assert.match(read('bot-loader.css'),/prefers-reduced-motion/)
})
test('customers see Spark, Flow and Deep, never a model name',()=>{
  for(const f of ['AdvisorChat.tsx','intelligence/chat/ChatSheet.tsx','intelligence/chat/Composer.tsx','intelligence/chat/Thread.tsx','intelligence/chat/say.ts'])
    assert.doesNotMatch(read(f),/modelLabel|\bgemma\b|gpt-oss|\bglm\b|whisper|llama/i,f)
})
