// Exercise the same React components without a server, credentials or a browser.
// A DOM/viewport test remains separate in qa/browser/business-chat.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { BOTS } from '../src/fallbackBots.ts'
import { TEMPLATES } from '../src/fallbackEngine.ts'
import { businessTurn } from '../src/businessChat.ts'

const result = await build({
  configFile:false, envDir:false, publicDir:false, logLevel:'error',
  plugins:[react(), {
    name:'team-test',
    resolveId(id) { if (id === 'team-test') return '\0team-test' },
    load(id) {
      if (id === '\0team-test') return [
        "export {default as Sheet} from '/src/AdvisorChat.tsx'",
        "export {default as Dock, BotSelector, MobileRecipient} from '/src/BotBoardDock.tsx'",
        "export {default as Composer} from '/src/Composer.tsx'",
        "export {AuthProvider} from '/src/auth.tsx'",
      ].join('\n')
    }
  }],
  define:{'import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED':'"false"'},
  build:{
    write:false, minify:false, cssMinify:false, modulePreload:false,
    rolldownOptions:{input:'team-test', preserveEntrySignatures:'strict',
      external:['react','react-dom','react/jsx-runtime'],
      output:{format:'cjs',codeSplitting:false}}
  }
})
const require = createRequire(import.meta.url)
const module = {exports:{}}
// Portals render inline and the browser-only avatar store provides its initial snapshot.
const load = id => id === 'react' ? {...React, useLayoutEffect:React.useEffect, useSyncExternalStore:(_sub,get) => get()}
  : id === 'react-dom' ? {...require(id), createPortal:child => child} : require(id)
const code = result.output.find(o=>o.type==='chunk' && o.isEntry).code
new Function('require','module','exports','document',code)(load,module,module.exports,{getElementById:()=>null})
const { Sheet, Dock, MobileRecipient, BotSelector, Composer, AuthProvider } = module.exports
const element = React.createElement
const render = (Component, props) => renderToStaticMarkup(
  element(AuthProvider, {}, element(Component, {bots:BOTS, ...props})))

test('visitor sheet and mobile picker offer the same choices and selected advisor', () => {
  for (const target of ['auto', ...BOTS.map(b => b.bot_id)]) {
    const html = render(MobileRecipient, {target})
    assert.match(html, /<select aria-label="Who answers"/)
    assert.equal(html.match(/<option /g).length, BOTS.length + 1)
    assert.equal(html.match(/selected=""/g).length, 1)
    assert.ok(html.includes('value="' + target + '" selected=""'))
    assert.match(html, /Team · Max/)
    const rail = render(Sheet,{target}).split('</nav>')[0]
    assert.equal(rail.match(/data-recipient="/g).length, BOTS.length+3)
    assert.equal(rail.match(/aria-pressed="true"/g).length, 1)
    assert.ok(rail.includes('data-recipient="'+target+'" aria-pressed="true"') ||
      (target==='auto' && /data-recipient="auto"[^>]*aria-pressed="true"/.test(rail)))
    // Team is its own place now, so Max is listed as one advisor among the others.
    assert.match(rail,/data-recipient="team"/)
    assert.match(rail,/Max[\s\S]{0,80}General advisor/i)
    assert.match(rail,/Website Builder/)
    assert.match(rail,/Free chat/)
  }
  assert.equal(render(Sheet,{target:null}), '')
  const auto = render(Sheet,{target:'auto'})
  assert.match(auto, /<dialog [^>]*aria-labelledby=/)
  assert.match(auto, /role="log" aria-label="Business conversation"/)
  assert.match(auto, /aria-label="Business question"/)
  assert.doesNotMatch(auto, /site-request/)
})

test('desktop team has a single pressed button, with an explicit general advisor', () => {
  for (const target of ['auto', 'cfo_bot', 'marketing_bot']) {
    const html = render(BotSelector,{target})
    assert.equal(html.match(/aria-pressed="true"/g).length, 1)
    assert.equal(html.match(/<button /g).length, BOTS.length+1)
    assert.match(html, /aria-label="Team · Max, general advisor"/)
    if (target === 'cfo_bot') assert.match(html, /Team · Max, general advisor" aria-pressed="true"/)
  }
})

test('one workspace log attributes each reply and keeps the earlier archive out of context', () => {
  const inputs = TEMPLATES[0].inputs
  const questions = ['Who are you?', 'Draft a follow-up email', 'Send it', 'Build my website']
  const log = questions.flatMap((text,i)=>[
    {id:2*i,from:'owner',text},
    {id:2*i+1,from:'bot',reply:businessTurn({text,target:'auto',inputs}).reply}
  ])
  const archives = [{target:'auto',lines:[{id:1,from:'owner',text:'Older message'}]}]
  const html = render(Dock,{target:'finance_bot', inputs, archives, log})
  const [before, after] = html.split('role="log"')
  assert.match(before, /Older message/)
  assert.doesNotMatch(after, /Older message|Review: /)
  assert.match(after, /Max · Team.*Poppy · .*Draft for review[\s\S]+No action was taken/s)
  assert.equal(after.match(/Open website chat/g).length, 1)
  assert.match(render(Composer,{text:'Unsent question',busy:false,placeholder:'Ask'}), /Unsent question<\/textarea>/)
})
