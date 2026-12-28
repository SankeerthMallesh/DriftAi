// Safari focuses the box around a clicked button before the click lands. Menus must not close on that.
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
class N{constructor(...kids){this.kids=kids}contains(x){return x===this||this.kids.some(k=>k.contains(x))}}
globalThis.Node=N
const {left}=await import('../src/leaving.ts')
test('focus on the menu, its button, or a box around them stays; focus elsewhere leaves',()=>{
  const violet=new N(),picker=new N(violet),trigger=new N(),other=new N(),page=new N(new N(picker,trigger),other)
  for(const at of [violet,picker,trigger,page])assert.equal(left(at,picker,trigger),false)
  assert.equal(left(other,picker,trigger),true);assert.equal(left(null,picker),false);assert.equal(left(other,null),true)
})
test('every menu that closes on a focus change uses it',()=>{
  for(const f of ['WebsitePrompt.tsx','SettingsMenu.tsx','motion/parts.tsx','intelligence/chat/Composer.tsx'])assert.match(readFileSync(new URL('../src/'+f,import.meta.url),'utf8'),/\bleft\(e\./,f)
})
