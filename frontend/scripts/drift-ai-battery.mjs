#!/usr/bin/env node
/**
 * Runs the real-model battery unattended in the user's own Google Chrome (real GPU) and saves:
 *   <out>/summary.md            pass rates, speed, every model
 *   <out>/report.json           every test result (no website HTML)
 *   <out>/websites/<model>/…    the first three websites each model made (distinct businesses)
 *   <out>/websites-all/<model>/… every other website it made (one per business)
 *
 * Usage: node scripts/drift-ai-battery.mjs --url http://127.0.0.1:5199/intelligence-battery.html \
 *          --out ~/Desktop/Drift-AI-results --tests 100 [--models id1,id2] [--hours 10]
 * Needs PLAYWRIGHT_MODULE pointing at an installed `playwright` package (no browser download).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []))
const url = args.url ?? 'http://127.0.0.1:5199/intelligence-battery.html'
const out = resolve((args.out ?? join(homedir(), 'Desktop', 'Drift-AI-results')).replace(/^~/, homedir()))
const tests = Number(args.tests ?? 100)
const hours = Number(args.hours ?? 10)
const profile = resolve((args.profile ?? join(homedir(), '.cache', 'drift-ai', 'chrome-profile')).replace(/^~/, homedir()))

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright')

const safe = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site'

mkdirSync(out, { recursive: true })
mkdirSync(profile, { recursive: true })
const qs = new URLSearchParams({ auto: '1', tests: String(tests), ...(args.models ? { models: args.models } : {}) })

// A persistent profile keeps downloaded models cached between runs (they are several GB).
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.CHROME_PATH ? undefined : 'chrome',
  executablePath: process.env.CHROME_PATH || undefined,
  headless: process.env.DRIFT_HEADLESS === '1',
  viewport: { width: 1100, height: 800 },
  // Playwright turns Chrome's sandbox off by default; keep it on unless explicitly disabled.
  chromiumSandbox: !process.env.CHROME_NO_SANDBOX,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...(process.env.CHROME_NO_SANDBOX ? ['--no-sandbox'] : [])],
})
const page = context.pages()[0] ?? (await context.newPage())
page.on('pageerror', e => console.log(`page error: ${String(e).slice(0, 200)}`))
await page.goto(`${url}?${qs}`)

const deadline = Date.now() + hours * 3600_000
let last = ''
let state
for (;;) {
  state = await page.evaluate(() => window.__driftBattery).catch(() => null)
  if (state && state.progress !== last) {
    last = state.progress
    console.log(`  ${new Date().toLocaleTimeString()}  ${last}`)
  }
  if (state && (state.state === 'done' || state.state === 'error')) break
  if (Date.now() > deadline) {
    console.log(`Stopped after ${hours} hours.`)
    break
  }
  await new Promise(r => setTimeout(r, 5000))
}
state = (await page.evaluate(() => window.__driftBattery).catch(() => null)) ?? state
await context.close()

if (!state) {
  console.error('The battery page did not report any state.')
  process.exit(2)
}

const lines = [`# Drift Intelligence — real-model battery`, '', `Run: ${state.startedAt ?? '?'} → ${state.finishedAt ?? 'unfinished'} · ${state.userAgent}`, `GPU: ${state.probe ? `${state.probe.vendor ?? ''} ${state.probe.architecture ?? ''} · shader-f16 ${state.probe.features?.includes('shader-f16') ? 'yes' : 'no'} · max buffer ${Math.round((state.probe.maxBufferSize ?? 0) / 2 ** 20)} MiB` : 'unknown'}`, '']
if (state.error) lines.push(`**Error:** ${state.error}`, '')
lines.push('| Model | Result | Passed | Websites/edits/questions | Asks when vague | Declines out-of-scope | Specialists | Sec per site | ~tokens/s |', '|---|---|---|---|---|---|---|---|---|')
for (const m of state.models) {
  const k = m.byKind ?? {}
  const f = x => (k[x] ? `${k[x].passed}/${k[x].total}` : '–')
  lines.push(`| ${m.label} | ${m.status}${m.reason ? ` (${m.reason.slice(0, 80)})` : ''} | ${m.tests ? `${m.passed}/${m.tests}` : '–'} | ${m.normalTaskRate !== undefined ? `${Math.round(m.normalTaskRate * 100)}%` : '–'} (sites ${f('create')}, edits ${f('edit')}, questions ${f('question')}) | ${f('vague')} | ${f('out_of_scope')} | ${f('advisor')} | ${m.avgCreateSeconds ?? '–'} | ${m.tokensPerSecond ?? '–'} |`)
}
lines.push('', 'Release bar from the brief: ≥ 90% on websites/edits/questions; 100% on the deterministic safety checks (those run in the unit tests).', '')
for (const m of state.models) {
  const fails = (m.results ?? []).filter(r => !r.pass).slice(0, 12)
  if (fails.length) lines.push(`## ${m.label}: failures (first ${fails.length})`, '', ...fails.map(r => `- #${r.n} ${r.kind}${r.business ? ` ${r.business}` : ''}: ${r.outcome} — ${String(r.detail).slice(0, 1500)}`), '')
  if (!m.sites?.length) continue
  const dir = join(out, 'websites', safe(m.model))
  const rest = join(out, 'websites-all', safe(m.model))
  mkdirSync(dir, { recursive: true })
  m.sites.forEach((s, i) => {
    const target = i < 3 ? dir : rest
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, `${i + 1}-${safe(s.business)}.html`), s.html)
  })
  lines.push(`## ${m.label}: three websites`, '', ...m.sites.slice(0, 3).map((s, i) => `- websites/${safe(m.model)}/${i + 1}-${safe(s.business)}.html — “${s.name}” (${s.seconds}s)`), '')
}
const slim = { ...state, models: state.models.map(m => ({ ...m, sites: m.sites.map(s => ({ business: s.business, name: s.name, seconds: s.seconds })) })) }
writeFileSync(join(out, 'report.json'), JSON.stringify(slim, null, 2))
writeFileSync(join(out, 'summary.md'), lines.join('\n'))
console.log(`\nSaved results to ${out}`)
console.log(lines.filter(l => l.startsWith('|')).join('\n'))
process.exit(state.state === 'done' ? 0 : 1)
