// Run after an offline build. Uses a fresh profile, a synthetic session, and no remote requests.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'
import { TEMPLATES } from '../../src/fallbackEngine.ts'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/drift-ai/playwright/node_modules/playwright'))
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const errors = []
const blocked = []
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  for (const width of [1440, 820, 400]) for (const signedIn of [false, true]) {
    const height = width < 600 ? 844 : 900
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion:'reduce', serviceWorkers:'block' })
    const profile = { id:'fixture', name:'Demo' }
    const api = []
    await ctx.route('**/*', async route => {
      const { origin: host, pathname } = new URL(route.request().url())
      if (host !== origin) { blocked.push('remote request blocked'); return route.abort() }
      if (pathname === '/api/auth-session') return route.fulfill({ json: signedIn ? {verified:true, user:profile} : {verified:false} })
      if (pathname.startsWith('/api/')) { api.push(pathname); return route.fulfill({status:404, json:{}}) }
      return route.continue()
    })
    if (signedIn) await ctx.addInitScript(inputs => {
      const key = 'drift-plans:google:fixture'
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, JSON.stringify({name:'Demo café', type:'cafe', plans:{A:inputs, B:inputs}, comparing:false, active:'A'}))
      localStorage.setItem('drift-threads:google:fixture', JSON.stringify({auto:[{from:'owner', text:'Old question', id:1}]}))
    }, TEMPLATES[0].inputs)
    const page = await ctx.newPage()
    page.setDefaultTimeout(7000)
    page.on('pageerror', err => errors.push(err.name))
    await page.goto(origin)
    const log = page.locator(signedIn ? '.workspace-chat-log' : '.advisor-log')
    const input = page.getByLabel(signedIn ? 'Your question' : 'Business question', {exact:true})
    const selector = page.getByLabel('Who answers', {exact:true})
    const pressed = () => page.locator('.advisor-chat .workspace-rail [aria-pressed=true]').getAttribute('data-recipient')
    const choose = async (value, label) => {
      if (!signedIn) return page.locator('.advisor-chat [data-recipient="'+value+'"]').click()
      if (width < 1024) return selector.selectOption(value)
      await page.locator('aside').getByRole('button', {name:label}).click()
    }
    const send = async (question, response) => {
      await input.fill(question)
      await input.press('Enter')
      await log.getByText(response).last().waitFor({state:'visible'})
    }
    if (signedIn) {
      const field = page.getByLabel('Ask the advisory team')
      await field.fill('What should I work on first?')
      await page.locator('.team-launch .team-auto').click()
      assert.equal(await input.inputValue(), 'What should I work on first?')
      await input.press('Enter')
      await log.getByText(/Max/).first().waitFor()
      assert.equal(await log.getByText('Old question').count(), 0)
      await page.getByText('Earlier conversations', {exact:true}).click()
      await page.getByText('Earlier conversations', {exact:true}).click()
    } else {
      const brief='  Website for a bike shop  '
      const hero=page.locator('#site-request')
      await hero.fill(brief)
      await hero.press('Enter')
      const builder=page.locator('dialog.talk[open]')
      const rail=builder.locator('.workspace-rail')
      await builder.waitFor({state:'visible'})
      assert.equal(await rail.locator('[aria-pressed=true]').getAttribute('data-recipient'),'website')
      assert.equal(await rail.locator('button').count(),10)
      assert.deepEqual(await builder.locator('.talk-me').evaluateAll(items=>items.map(el=>{
        const body=el.querySelector('div').cloneNode(true)
        body.querySelector('.sr-only')?.remove()
        return body.textContent
      })),[brief])
      await builder.getByRole('button',{name:'Check again'}).click()
      await builder.getByText(/Still unavailable/).waitFor()
      assert.equal(await builder.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
      await rail.locator('[data-recipient="finance_bot"]').click()
      await input.fill('Unsaved business draft')
      await page.locator('dialog.advisor-chat [data-recipient="website"]').click()
      assert.equal(await builder.locator('.talk-me').count(),1)
      await builder.getByRole('button',{name:'Close conversation'}).click()
      await hero.fill('Website for a bike shop')
      await page.locator('.team-link').press('Enter')
      await page.getByRole('dialog', {name:'Business chat'}).waitFor()
      assert.equal(await pressed(),'auto')
    }
    await send('How could I improve customer retention without changing prices?',/Keep prices fixed/)
    await log.getByText(/Joy/).first().waitFor()
    await input.fill('How do I measure that?')
    await choose('finance_bot', /Financial Advisor/)
    assert.equal(await input.inputValue(), 'How do I measure that?')
    await input.press('Enter')
    await log.getByText(/Penny/).first().waitFor()
    await log.getByText(/Divide first-time/).first().waitFor()
    await choose('auto', /^Auto$/)
    await send('12 of 40 customers returned within 30 days','Your reported 30-day return rate is 30.0%')
    await choose('cfo_bot', /^Team ·/)
    await send('Who are you?', /your team lead/)
    await choose('auto', /^Auto$/)
    await send('Draft a customer follow-up email', /Draft for review/)
    await log.getByText(/Poppy/).first().waitFor()
    await send('Send it', /No action was taken/)
    await log.getByText(/How could I improve customer retention/).waitFor()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true)
    const box = await input.boundingBox()
    assert.ok(box && box.width > 90 && box.x >= 0 && box.x+box.width <= width+1 && box.y >= 0 && box.y+box.height <= height+1)
    await page.screenshot({ path: 'business-' + (signedIn ? 'workspace-' : 'public-') + width + '.png' })
    await send('Build a website for my shop', /separate website chat/)
    await input.fill('Keep the business draft here')
    await log.getByRole('button',{name:'Open website chat'}).click()
    if(!signedIn){
      await page.locator('dialog.talk[open] .talk-close').click()
    }
    const site = page.locator('#site-request')
    await site.waitFor({state:'visible'})
    assert.equal(await site.inputValue(), signedIn ? '' : 'Website for a bike shop')
    if (signedIn) await site.fill('Separate website request')
    await page.locator('.team-link').click()
    assert.equal(await input.inputValue(), 'Keep the business draft here')
    await log.getByText(/No action was taken/).waitFor()
    if (!signedIn) {
      await input.press('Escape')
      assert.equal(await page.locator('#site-request').inputValue(), 'Website for a bike shop')
      await page.getByRole('button', {name:'Chat with Penny',exact:true}).click()
      assert.equal(await pressed(), 'finance_bot')
      await log.getByText(/No action was taken/).waitFor()
      page.once('dialog', d => d.accept())
      await page.getByRole('button',{name:'New chat'}).click()
      await log.getByText('What’s on your mind?').waitFor()
      assert.equal(await pressed(),'auto')
    } else {
      await page.reload()
      await page.locator('.team-launch .team-auto').click()
      await log.getByText(/No action was taken/).waitFor()
    }
    assert.equal(api.some(path => /bots\/chat|intelligence\/chat|decision-brief/.test(path)), false)
    await ctx.close()
    console.log('PASS',width,signedIn ? 'workspace' : 'visitor')
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
} finally {
  await browser?.close()
  await server.close()
}
