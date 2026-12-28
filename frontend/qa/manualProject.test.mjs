import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const hook=registerHooks({
  load(url,ctx,next){
    if(!url.endsWith('.tsx'))return next(url,ctx)
    const source=ts.transpileModule(readFileSync(new URL(url),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}
    }).outputText
    return {format:'module',shortCircuit:true,source}
  }
})
const {BrowserProjectControls}=await import('../src/intelligence/ui/BrowserProject.tsx').finally(()=>hook.deregister())
const draft={pages:[{id:1,doc:{name:'North & West'}}],index:0}
function render(state,extra={}){
  const buttons=[], events=[]
  function Probe(){
    const tree=BrowserProjectControls({guest:true,state,busy:false,restore:()=>events.push('restore'),
      save:()=>events.push('save'),clear:()=>events.push('clear'),...extra})
    React.Children.forEach(tree?.props.children,node=>{
      if(node?.type==='button')buttons.push(node.props)
    })
    return tree
  }
  const html=renderToStaticMarkup(React.createElement(Probe))
  return {buttons,html,events}
}
test('manual opt-in is a native button with a live status and guest privacy notice',()=>{
  const {html,buttons,events}=render({phase:'empty'},{current:1})
  assert.match(html,/role="group" aria-label="Browser draft"/)
  assert.match(html,/role="status" aria-live="polite" aria-atomic="true"/)
  assert.match(html,/aria-describedby="manual-save-info"/)
  assert.match(html,/id="manual-save-info"/)
  assert.match(html,/Anyone using this browser profile/)
  assert.match(html,/No sync or publishing/)
  assert.equal(buttons.length,1)
  assert.equal(buttons[0].type,'button')
  buttons[0].onClick()
  assert.deepEqual(events,['save'])
})
test('restore is explicit, labels saved page and revision, disables actions during preview',()=>{
  const state={phase:'available',draft,clearable:true}
  const v=render(state,{guest:false})
  assert.match(v.html,/North &amp; West/)
  assert.match(v.html,/v1 · 1 revision/)
  assert.match(v.html,/signed in with this account/)
  assert.match(v.html,/Restore browser draft/)
  assert.deepEqual(v.events,[])
  v.buttons[0].onClick()
  assert.deepEqual(v.events,['restore'])
  const locked=render(state,{busy:true})
  assert.ok(locked.buttons.every(b=>b.disabled))
})
test('corrupt or incompatible data offers only a confirmed clear, cancelled prompt keeps it',()=>{
  const before=globalThis.window
  try{
    for(const phase of ['invalid','unsupported']){
      const {buttons,html,events}=render({phase,clearable:true})
      assert.equal(buttons.length,1)
      assert.match(html,/Clear browser save/)
      globalThis.window={confirm:()=>false}
      buttons[0].onClick()
      assert.deepEqual(events,[])
      globalThis.window={confirm:msg=>msg.includes('cannot be undone')}
      buttons[0].onClick()
      assert.deepEqual(events,['clear'])
    }
  }finally{globalThis.window=before}
})
test('stale and unavailable states offer no unsafe mutation and identify export as recovery',()=>{
  for(const phase of ['conflict','unavailable']){
    const v=render({phase},{current:1})
    assert.equal(v.buttons.length,0)
    assert.match(v.html,/Export/)
    assert.doesNotMatch(v.html,/Saved in this browser/)
  }
  assert.match(render({phase:'failed',attached:1},{current:1}).html,/Retry save/)
  assert.doesNotMatch(render({phase:'saved',draft,attached:1},{current:2}).html,/Saved in this browser/)
})
test('restore is staged through the same sandbox and only attaches after a successful load',()=>{
  const source=readFileSync(new URL('../src/TemplateStudio.tsx',import.meta.url),'utf8')
  const restore=source.slice(source.indexOf('function restore()'),source.indexOf('const storageControls'))
  assert.match(restore,/rebuild\(state.draft,previewSource\)/)
  assert.match(restore,/render\(\{history:restored,restore:true/)
  assert.doesNotMatch(restore,/sendAi|aiTurn|\.save\(|setHistory|\.attach\(/)
  const commit=source.slice(source.indexOf('function commit('),source.indexOf('const token=++sequence'))
  assert.match(commit,/project.attach/)
  assert.match(commit,/project.save\(job.history\)/)
  assert.match(source,/loaded=\{\(\)=>commit\(pending\)\}/)
  assert.match(source,/sandbox=\{sandbox\}/)
  assert.match(source,/beforeunload/)
  const styles=readFileSync(new URL('../src/template-studio.css',import.meta.url),'utf8')
  assert.match(styles,/\.browser-project :focus-visible/)
  assert.match(styles,/\.browser-project summary [^{]*\{[^}]*min-height:44px/)
  assert.match(styles,/\.browser-project [^{]*\{[^}]*overflow-wrap:anywhere/)
})
