import test from 'node:test'
import assert from 'node:assert/strict'
import { appendTurn, loadArchives, loadTeamHistory, previousTurn, saveTeamHistory } from '../src/teamHistory.ts'

const owner = (id, text) => ({id, from: 'owner', text})
const reply = (id, bot_id) => ({ id, from: 'bot', reply: {bot_id, role: 'Advisor', reply: 'A suggestion', source: 'guidance', quick_actions: []} })
const withStorage = (t, store = new Map()) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v)}})
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : delete globalThis.localStorage)
  return store
}

test('one account log spans specialists, survives reload and reset, and leaves old chats intact', t => {
  const store = withStorage(t)
  const old = JSON.stringify({auto:[owner(1, 'old'), reply(2,'cfo_bot')], finance_bot:[owner(3, 'private')]})
  store.set('drift-threads:one', old)
  assert.deepEqual(loadTeamHistory('one'), [])
  assert.deepEqual(loadArchives('one').map(x => x.target), ['auto', 'finance_bot'])
  let log = appendTurn([], owner(1, 'Hiring?'), reply(2, 'ops_bot'))
  log = appendTurn(log, owner(3, 'What about profits?'), reply(4, 'finance_bot'))
  assert.equal(saveTeamHistory('one', log), true)
  assert.deepEqual(loadTeamHistory('one'), log)
  assert.deepEqual(loadTeamHistory('two'), [])
  assert.deepEqual(loadArchives('two'), [])
  assert.equal(saveTeamHistory('one', []), true)
  assert.deepEqual(loadTeamHistory('one'), [])
  assert.equal(store.get('drift-threads:one'), old)
})

test('follow-ups keep resolved constraints across a specialist switch and notes stay out of context', () => {
  const log = appendTurn([], {...owner(1, 'How?'), resolvedQuestion:'Keep prices fixed.'}, reply(2,'cx_bot'))
  const notes = appendTurn(log, owner(3,'Find my notes'), {id:4, from:'notes', reply:{text:'unrelated',refs:[]}})
  assert.deepEqual(previousTurn(notes), {previousQuestion:'Keep prices fixed.', previousBot:'cx_bot', evidence:'guidance'})
  assert.equal(previousTurn([]).previousQuestion, undefined)
})

test('bounded history drops entire turns and malformed entries cannot supply context', t => {
  const store = withStorage(t)
  let log = []
  for (let i=0; i<50; i++) log = appendTurn(log, owner(2*i,'Question'), reply(2*i+1,'risk_bot'))
  assert.equal(log.length, 80)
  assert.deepEqual(log[0], owner(20,'Question'))
  store.set('drift-team-chat:one', JSON.stringify([null, {...owner(1,'question'), resolvedQuestion:12}, reply(2,'unknown_bot'), {id:3, from:'notes', reply:{text:'ok', refs:[null]}}]))
  assert.deepEqual(loadTeamHistory('one'), [])
  store.set('drift-team-chat:one', '{')
  assert.deepEqual(loadTeamHistory('one'), [])
})

test('blocked history storage leaves the chat usable and reports save failure', t => {
  withStorage(t, {get(){throw Error('blocked')},set(){throw Error('blocked')}})
  assert.deepEqual(loadTeamHistory('one'), [])
  assert.deepEqual(loadArchives('one'), [])
  assert.equal(saveTeamHistory('one', []),false)
})
