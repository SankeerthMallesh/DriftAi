import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BOT_ART_IDS, botSvg, DEFAULT_PARTS, EYES, EYEWEAR, HATS, NECKWEAR, SHAPES, TEXTURES, tonesFor } from '../src/botArt.ts'
import { lookAt } from '../src/botLook.ts'
import { BOTS } from '../src/fallbackBots.ts'

const ids = svg => [...svg.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])
const refs = svg => [...svg.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1])

test('every advisor has a drawing of its own', () => {
  assert.deepEqual([...BOT_ART_IDS].sort(), BOTS.map(b => b.bot_id).sort())
  const drawings = BOT_ART_IDS.map(id => botSvg(id, 'x'))
  assert.equal(new Set(drawings).size, 8)
  for (const svg of drawings) {
    assert.match(svg, /^<svg class="ba" data-bot="[a-z_]+" viewBox="0 0 200 200"/)
    assert.ok(svg.endsWith('</svg>'))
  }
})

test('a drawing is self-contained: no pictures, scripts, filters or outside addresses', () => {
  for (const id of BOT_ART_IDS) {
    const svg = botSvg(id, 'x', 200)
    assert.doesNotMatch(svg, /<(image|script|foreignObject|filter|use|a)\b/i, id)
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''), /href|https?:|data:|javascript:|\son[a-z]+=/i, id)
  }
})

test('every tag is closed and every gradient a shape points at exists', () => {
  for (const id of BOT_ART_IDS) {
    const svg = botSvg(id, 'x')
    const open = []
    for (const [, close, name, selfClosing] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
      if (selfClosing) continue
      if (close) assert.equal(open.pop(), name, id)
      else open.push(name)
    }
    assert.deepEqual(open, [], id)
    const made = ids(svg)
    assert.equal(new Set(made).size, made.length, id + ' repeats an id')
    for (const ref of refs(svg)) assert.ok(made.includes(ref), `${id} points at missing #${ref}`)
  }
})

test('two copies of one character on a page do not share gradient names', () => {
  const first = new Set(ids(botSvg('cx_bot', ':r1:')))
  for (const id of ids(botSvg('cx_bot', ':r2:'))) assert.ok(!first.has(id), id)
})

test('the instance id cannot carry markup into the drawing', () => {
  const svg = botSvg('ops_bot', '"><script>alert(1)</script>')
  assert.doesNotMatch(svg, /<script|"">/)
  for (const id of ids(svg)) assert.match(id, /^ba[a-zA-Z0-9]+$/)
})

test('a chosen colour repaints the body and leaves the glasses and hat black', () => {
  for (const id of BOT_ART_IDS) {
    const plain = botSvg(id, 'x')
    const tinted = botSvg(id, 'x', 300)
    for (const tone of tonesFor(id, null)) {
      assert.ok(plain.includes(tone), id)
      assert.ok(!tinted.includes(`"${tone}"`), `${id} keeps ${tone}`)
    }
    assert.ok(tinted.includes('hsl(300 80% 60%)'), id)
    assert.equal(tinted.includes('#2c2c30'), plain.includes('#2c2c30'), id)
  }
})

test('each character has the parts its movement needs', () => {
  const part = (id, name) => assert.ok(botSvg(id, 'x').includes(`class="${name}`), `${id} has no ${name}`)
  for (const id of BOT_ART_IDS) for (const name of ['ba-shadow', 'ba-float', 'ba-rig', 'ba-lean']) part(id, name)
  for (const id of ['cfo_bot', 'marketing_bot', 'ops_bot']) part(id, 'ba-glint')
  for (const id of ['supply_chain_bot', 'analyst_bot', 'risk_bot', 'finance_bot', 'cx_bot']) part(id, 'ba-eye')
  for (const id of ['supply_chain_bot', 'analyst_bot', 'marketing_bot', 'finance_bot']) part(id, 'ba-hat')
  part('cx_bot', 'ba-phones')
})

test('each advisor is its own character from the sheet, and the characters it replaced cannot come back', () => {
  assert.equal(new Set(BOT_ART_IDS.map(id => DEFAULT_PARTS[id].shape)).size, 8)
  assert.deepEqual(BOT_ART_IDS.map(id => DEFAULT_PARTS[id].shape).sort(), [...SHAPES].sort())
  // A look saved before the change keeps its colour. Any part that is not in these lists is dropped when it is read.
  const all = [...SHAPES, ...TEXTURES, ...EYES, ...EYEWEAR, ...HATS, ...NECKWEAR]
  for (const old of ['triangle', 'peak', 'cloud', 'heart', 'cookie', 'frog', 'bunny', 'pebble', 'block', 'drop', 'matte', 'googly', 'glasses', 'monocle', 'round-shades', 'shades', 'beret', 'top-hat', 'headphones', 'bow-tie'])
    assert.ok(!all.includes(old), old)
  assert.match(readFileSync(new URL('../src/BotAvatar.tsx', import.meta.url), 'utf8'), /if\(\(list as readonly unknown\[\]\)\.includes\(item\[key\]\)\)look\[key\]=item\[key\]/)
})

test('everything fits every body: one drawing, whole tags, no missing gradient', () => {
  for (const shape of SHAPES) for (const look of [...EYEWEAR.map(eyewear => ({ eyewear })), ...HATS.map(hat => ({ hat })), ...EYES.map(eyes => ({ eyes, eyewear: 'none' })), ...TEXTURES.map(texture => ({ texture })), { neck: 'strap', trim: 345 }]) {
    const svg = botSvg('ops_bot', 'x', null, { shape, ...look }), made = ids(svg), what = shape + JSON.stringify(look)
    assert.equal(new Set(made).size, made.length, what)
    for (const r of refs(svg)) assert.ok(made.includes(r), what + r)
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/, what)
  }
})

test('the styles name every moving part and switch all motion off when asked', () => {
  const css = readFileSync(new URL('../src/bot-avatar.css', import.meta.url), 'utf8')
  const used = new Set(BOT_ART_IDS.flatMap(id => [...botSvg(id, 'x').matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(' '))))
  for (const name of used) if (name !== 'ba') assert.ok(css.includes('.' + name), `${name} is not styled`)
  for (const [, name] of css.matchAll(/animation:(ba-[a-z]+)/g)) assert.ok(css.includes('@keyframes ' + name + ' '), name)
  assert.match(css, /@media \(prefers-reduced-motion:reduce\) \{\s*\.drift-photo, \.drift-photo \.ba \* \{transition:none!important; animation:none!important\}/)
  assert.doesNotMatch(css, /transition:\s*all|ease-in\b(?!-out)|scale\(0\)/)
  assert.doesNotMatch(css, /url\(|@import/)
})

test('eyes turn toward the pointer and never further than their limit', () => {
  const box = { left: 100, top: 100, width: 80, height: 80 }
  assert.deepEqual(lookAt(box, 140, 140), [0, 0])
  assert.deepEqual(lookAt(box, 2000, 140), [1, 0])
  assert.deepEqual(lookAt(box, 140, -2000), [0, -1])
  const [nearX] = lookAt(box, 172, 140)
  assert.ok(nearX > 0 && nearX < 0.5, 'a pointer close by pulls only a little')
  for (const [x, y] of [[0, 0], [5000, 5000], [-300, 90], [141, 140]]) {
    const [lx, ly] = lookAt(box, x, y)
    assert.ok(Math.hypot(lx, ly) <= 1.001)
  }
  assert.deepEqual(lookAt({ left: 0, top: 0, width: 0, height: 0 }, 50, 50), [0, 0])
})
