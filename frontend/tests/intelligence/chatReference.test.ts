import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendEditableText, readCsvText, MAX_CSV_BYTES } from '../../src/intelligence/chat/attachmentText.ts'
import { chooseDeviceVoice, DEVICE_VOICE_PROFILES } from '../../src/intelligence/chat/voiceProfiles.ts'
import { MAX_CHARS, TIER_NAME } from '../../src/intelligence/chat/contract.ts'
import { loadPrefs } from '../../src/intelligence/chat/store.ts'

test('CSV remains literal editable text, not executable formulas or an attachment upload', () => {
  const text = 'item,cost\r\nBread,5\r\n=SUM(1+1),2'
  const decoded = readCsvText('synthetic.csv', new TextEncoder().encode(text))
  assert.equal(decoded, 'item,cost\nBread,5\n=SUM(1+1),2')
  assert.equal(appendEditableText('Please review:', decoded), 'Please review:\n\n' + decoded)
})
test('invalid or oversized CSV fails without modifying draft', () => {
  assert.throws(() => readCsvText('synthetic.pdf', new Uint8Array([65])), /CSV/)
  assert.throws(() => readCsvText('synthetic.csv', new Uint8Array(MAX_CSV_BYTES + 1)), /16 KB/)
  assert.throws(() => readCsvText('synthetic.csv', new Uint8Array([0xff, 0x80])), /UTF-8/)
  assert.throws(() => appendEditableText('existing', '\0'), /unsupported/)
  assert.throws(() => appendEditableText('existing', 'x'.repeat(MAX_CHARS)), /nothing was removed/)
  assert.equal(appendEditableText('a', 'b'.repeat(MAX_CHARS - 3)).length, MAX_CHARS)
})
test('all eight advisor profiles are bounded and no remote voice is ever selected', () => {
  assert.equal(Object.keys(DEVICE_VOICE_PROFILES).length, 8)
  const remote = { name: 'Samantha', localService: false, default: true, lang: 'en-US' }
  const wrongLanguage = { name: 'Daniel', localService: true, default: true, lang: 'fr-FR' }
  const local = { name: 'A', localService: true, default: false, lang: 'en-GB' }
  for (const id of Object.keys(DEVICE_VOICE_PROFILES) as (keyof typeof DEVICE_VOICE_PROFILES)[]) {
    assert.equal(chooseDeviceVoice([remote, wrongLanguage], id), null)
    assert.equal(chooseDeviceVoice([remote, wrongLanguage, local], id), local)
    assert.ok(DEVICE_VOICE_PROFILES[id].rate >= .9 && DEVICE_VOICE_PROFILES[id].rate <= 1.1)
  }
})
test('preferred installed device voice wins; otherwise local English default, never remote', () => {
  const preferred = { name: 'Karen', localService: true, default: false, lang: 'en-AU' }
  const fallback = { name: 'Other', localService: true, default: true, lang: 'en-US' }
  assert.equal(chooseDeviceVoice([fallback, preferred], 'marketing_bot'), preferred)
  assert.equal(chooseDeviceVoice([fallback, preferred], 'finance_bot'), fallback)
})
test('new preferences use Flow; explicit saved Auto survives; tier identifiers remain stable', () => {
  assert.deepEqual(TIER_NAME, { quick: 'Deep', balanced: 'Flow', deep: 'Spark' })
  const store = (value: string | null) => ({getItem: () => value, setItem: () => {}, removeItem: () => {}})
  assert.equal(loadPrefs('synthetic', store(null)).intensity, 'balanced')
  assert.equal(loadPrefs('synthetic', store('{"intensity":"auto","online":false}')).intensity, 'auto')
})
