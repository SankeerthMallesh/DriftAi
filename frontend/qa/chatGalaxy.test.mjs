import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CHAT_MARKS, COLUMN, chatMarks, exposure } from '../src/chatGalaxyMap.ts'

const SIZES = [[320, 568], [360, 740], [390, 844], [768, 1024], [756, 768], [972, 800], [1172, 900], [1652, 990], [2292, 1300]]

test('objects stay on screen, apart from each other, and never sit behind the words', () => {
  for (const [w, h] of SIZES) {
    const marks = chatMarks(w, h), reach = m => m.size / 2 + m.drift
    for (const m of marks) {
      assert.ok(CHAT_MARKS[m.icon], 'every place has a picture')
      assert.ok(m.x - reach(m) >= 0 && m.x + reach(m) <= w && m.y - reach(m) >= 0 && m.y + reach(m) <= h, `${w}x${h} icon ${m.icon} is cut off`)
      if (m.y > 170) assert.ok(Math.abs(m.x - w / 2) - reach(m) >= COLUMN / 2, `${w}x${h} icon ${m.icon} is behind the words`)
    }
    for (const [i, a] of marks.entries()) for (const b of marks.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > reach(a) + reach(b))
    assert.equal(new Set(marks.map(m => m.icon)).size, marks.length, 'no object twice')
  }
  assert.equal(chatMarks(1172, 900).length, 8)
  assert.equal(chatMarks(390, 844).length, 4)
  assert.equal(chatMarks(390, 844, false).length, 0, 'none peeks out from behind a message')
  assert.equal(chatMarks(1172, 900, false).length, 8)
})
test('the net is faint behind the words and full in the margins', () => {
  for (const [w, h] of SIZES) assert.ok(exposure(w / 2, h * .5, w, h) <= .08)
  assert.equal(exposure(20, 450, 1172, 900), 1)
})
test('it is a galaxy of its own: no brand logo, no link, no outside picture, and it can hold still', () => {
  const code = readFileSync(new URL('../src/ChatGalaxy.tsx', import.meta.url), 'utf8'), map = readFileSync(new URL('../src/chatGalaxyMap.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(code + map, /galaxyMarks|brandMarks|href|https?:\/\/(?!www\.w3\.org\/2000\/svg)/)
  const css=readFileSync(new URL('../src/chat-galaxy.css',import.meta.url),'utf8')
  assert.doesNotMatch(code+css,/requestAnimationFrame|animation:|<canvas|CHAT_MARKS/)
  assert.match(code,/aria-hidden="true"/)
  assert.match(css,/pointer-events:none/)
})
