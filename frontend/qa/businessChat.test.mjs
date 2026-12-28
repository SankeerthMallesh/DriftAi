import test from 'node:test'
import assert from 'node:assert/strict'
import { businessTurn, chooseAdvisor, wantsNotes } from '../src/businessChat.ts'
import { ADVISORS } from '../src/advisors.ts'
import { BOTS } from '../src/fallbackBots.ts'
import { TEMPLATES } from '../src/fallbackEngine.ts'

const examples = [
  ['What should I work on first?', 'cfo_bot'],
  ['Hi!', 'cfo_bot'],
  ['How can I improve my profit margin?', 'finance_bot'],
  ['Compare two plans', 'analyst_bot'],
  ['Write a newsletter for my customers', 'marketing_bot'],
  ['Do the ads pay for themselves?', 'marketing_bot'],
  ['Help me plan shifts for my busy hours', 'ops_bot'],
  ['What if my supplier raises prices?', 'supply_chain_bot'],
  ['How much cash flow do I need?', 'risk_bot'],
  ['Can we survive a slow month?', 'risk_bot'],
  ['How do I keep customers without changing prices?', 'cx_bot'],
  ['How do I answer a bad review by email?', 'cx_bot'],
  ['Draft an email to my supplier', 'supply_chain_bot'],
  ['Where do we start?', 'cfo_bot'],
  ['Give me the big picture', 'cfo_bot'],
  ['Help me with customer retention without changing prices.', 'cx_bot']
]

test('Auto matches each topic and manual selection always wins', () => {
  for (const [text, expected] of examples) {
    assert.equal(chooseAdvisor('auto', text), expected, text)
    for (const {bot_id} of BOTS) assert.equal(chooseAdvisor(bot_id, text), bot_id)
  }
  assert.equal(chooseAdvisor('auto','Tell me more','marketing_bot'), 'marketing_bot')
  assert.equal(chooseAdvisor('auto','What should I do first?','cx_bot'), 'cfo_bot')
})

test('the team lead keeps the custom name and gives general help', () => {
  const turn = businessTurn({text:'Who are you?', target:'cfo_bot', nameOf: () => 'Nova'})
  assert.match(turn.reply.reply, /Nova/)
  assert.equal(turn.reply.bot_id,'cfo_bot')
})

test('drafts stay local and unsupported actions have no permission or execution path', () => {
  const draft = businessTurn({text:'Draft a customer follow-up email', target:'auto'})
  assert.match(draft.reply.reply, /Draft for review/)
  assert.equal(draft.reply.bot_id, 'marketing_bot')
  for (const text of ['Send it', 'Go ahead', 'Open my inbox', 'Publish this campaign', 'Post it on Instagram', 'Email all customers', 'Schedule this email']) {
    for (const target of ['auto', 'cfo_bot', 'finance_bot']) {
      const turn = businessTurn({ text, target, previousBot:draft.reply.bot_id, previousQuestion:draft.question })
      assert.match(turn.reply.reply, /No action was taken/, text)
      assert.deepEqual(turn.reply.quick_actions, [])
      assert.equal(turn.allowModel, false)
    }
  }
})

test('site requests are directed to the separate builder and cannot start a build here', () => {
  const result = businessTurn({text:'Build a website for a shop', target:'auto'})
  assert.match(result.reply.reply, /separate website chat/)
  assert.equal(result.reply.destination, 'website')
  assert.deepEqual(result.reply.quick_actions, [])
  assert.equal(result.allowModel, false)
})

test('shared constraints and aggregate follow-ups work through manual selection and Auto', () => {
  for (const inputs of [undefined,TEMPLATES[0].inputs]) {
    const first = businessTurn({text:'Help me improve customer retention without changing prices', target:'auto', inputs})
    assert.equal(first.reply.bot_id,'cx_bot')
    assert.deepEqual(first.reply.quick_actions, [])
    const second = businessTurn({text:'How do I measure that?', target:'finance_bot', previousQuestion:first.question, previousBot:first.reply.bot_id, inputs})
    assert.equal(second.reply.bot_id,'finance_bot')
    assert.match(second.reply.reply, /Keep prices fixed/)
    assert.match(second.reply.reply, /30 days/)
    assert.deepEqual(second.reply.quick_actions, [])
    const third = businessTurn({text:'12 of 40 customers returned within 30 days',target:'auto', previousQuestion:second.question, previousBot:second.reply.bot_id, inputs})
    assert.equal(third.reply.bot_id, 'cx_bot')
    assert.match(third.reply.reply, /30\.0%/)
    assert.equal(third.reply.source,'reported')
    const other = businessTurn({text:'How do I schedule shifts?', target:'auto', previousQuestion:first.question, inputs})
    assert.equal(other.reply.bot_id, 'ops_bot')
    assert.doesNotMatch(other.question, /retention/i)
    assert.deepEqual(other.reply.quick_actions, [])
  }
})

test('supplied profit and a quantity follow-up survive a specialist switch', () => {
  const text = 'For a fictional business: 120 units sold at $10 each, $4 variable cost per unit, and $200 fixed cost. What is profit? Show the arithmetic and use only these numbers.'
  const first = businessTurn({text, target:'auto'})
  assert.equal(first.reply.source, 'supplied')
  assert.equal(first.reply.bot_id, 'finance_bot')
  assert.match(first.reply.reply, /\$520\.00/)
  const next = businessTurn({ text:'What about 150 units?', target:'analyst_bot', previousQuestion:first.question, previousBot:first.reply.bot_id, evidence:first.reply.source })
  assert.equal(next.reply.bot_id,'analyst_bot')
  assert.match(next.reply.reply,/\$700\.00/)
  assert.deepEqual(next.reply.quick_actions, [])
})

test('only a workspace gets plan actions, and review still precedes any change', () => {
  const text = 'What if I raise prices by 10%?'
  const inputs = structuredClone(TEMPLATES[0].inputs)
  const original = structuredClone(inputs)
  assert.deepEqual(businessTurn({text, target:'auto'}).reply.quick_actions, [])
  const turn = businessTurn({text, target:'auto', inputs})
  assert.equal(turn.reply.bot_id, 'analyst_bot')
  assert.ok(turn.reply.quick_actions.length)
  assert.deepEqual(inputs, original)
})

test('all advisor starters and review requests match the intended topic in Auto', () => {
  for (const [id, advisor] of Object.entries(ADVISORS)) {
    for (const text of advisor.ask) {
      assert.equal(businessTurn({ text, target:'auto' }).reply.bot_id, id, text)
    }
  }
  for (const [text, id] of [
    ['Review my profits', 'finance_bot'], ['Review my cash flow', 'risk_bot'],
    ['Review my ad spend', 'marketing_bot'], ['Review my pricing strategy', 'analyst_bot'],
    ['How do I respond to a bad review?', 'cx_bot']
  ]) assert.equal(chooseAdvisor('auto', text), id, text)
})

test('net margin, repricing and volume use only supplied figures even with a saved plan', () => {
  for (const inputs of [undefined, TEMPLATES[0].inputs]) {
    let previous
    for (const [text, expected, target] of [
      [ADVISORS.finance_bot.ask[0], /\$520\.00/, 'auto'],
      ['What is the profit margin?', /43\.33%/, 'analyst_bot'],
      ['What if my price was $12?', /\$760\.00/, 'auto'],
      ['What about 150 units?', /\$1,000\.00/, 'finance_bot'],
      ['What if sales rose 20%?', /still using the numbers/, 'auto']
    ]) {
      const turn = businessTurn({ text, target, inputs, previousQuestion:previous?.question,
        previousBot:previous?.reply.bot_id, evidence:previous?.reply.source })
      assert.match(turn.reply.reply, expected, text)
      assert.equal(turn.reply.bot_id, target === 'auto' ? 'finance_bot' : target)
      assert.equal(turn.reply.source, text.includes('20%') ? 'clarify' : 'supplied')
      assert.deepEqual(turn.reply.quick_actions, [])
      previous = turn
    }
  }
})

test('a change of subject leaves the price constraint intact without repeating retention advice', () => {
  const base = {target:'auto', inputs:TEMPLATES[0].inputs, previousQuestion:'Improve retention without changing prices'}
  const profit = businessTurn({...base, text:'What is my profit?'})
  assert.equal(profit.reply.source, 'device-model')
  assert.match(profit.reply.reply, /Net daily profit/)
  assert.deepEqual(profit.reply.quick_actions, [])
  const ads = businessTurn({...base, text:'Tell me more about our ad budget'})
  assert.equal(ads.reply.bot_id, 'marketing_bot')
  assert.doesNotMatch(ads.question, /retention/i)
  assert.match(ads.reply.reply, /prices fixed/)
})

test('only notes searches reach notes, and requests to act never reach the model or plan controls', () => {
  assert.equal(wantsNotes('Find my notes about rent'), true)
  assert.equal(wantsNotes('How much profit did I make last week?'), false)
  for (const text of [
    'Schedule a marketing email tomorrow', 'Launch our campaign now', 'Post our ad on Instagram',
    'Reply to my last email', 'Run my Facebook ads', 'Add this to my calendar', 'Send my meeting notes'
  ]) {
    assert.equal(wantsNotes(text), false)
    for (const inputs of [undefined, TEMPLATES[0].inputs]) {
      const turn = businessTurn({text, target:'auto', inputs})
      assert.equal(turn.allowModel, false)
      assert.deepEqual(turn.reply.quick_actions, [])
      assert.match(turn.reply.reply, /No action was taken/, text)
    }
  }
})

test('a draft can be shortened without sending or publishing', () => {
  for (const text of ['Draft an email to send to my customers', 'Write an email to customers, don’t send it']) {
    const first = businessTurn({text, target:'auto'})
    assert.match(first.reply.reply, /Draft for review[\s\S]*No action was taken/)
    const next = businessTurn({text:'Make it shorter', target:'auto', previousQuestion:first.question})
    assert.equal(next.reply.bot_id, 'marketing_bot')
    assert.match(next.reply.reply, /Short draft for review[\s\S]*Subject:/)
    assert.ok(next.reply.reply.length < first.reply.reply.length)
    assert.equal(next.allowModel, false)
    assert.deepEqual(next.reply.quick_actions, [])
  }
})

test('a no-discounts constraint follows retention questions to a different specialist', () => {
  const first = businessTurn({text:'Improve retention with no discounts', target:'auto'})
  const follow = businessTurn({text:'How do I track that?', previousQuestion:first.question, target:'analyst_bot', inputs:TEMPLATES[0].inputs})
  assert.match(follow.reply.reply, /Keep prices fixed/)
  assert.match(follow.reply.reply, /30 days/)
  assert.deepEqual(follow.reply.quick_actions, [])
})

test('team introductions, campaign planning and drafts stay relevant without plan actions', () => {
  for (const inputs of [undefined, TEMPLATES[0].inputs]) {
    for (const [text, expected, id] of [
      ['What can the team help with?', /team lead/, 'cfo_bot'],
      ['How do I send a newsletter?', /your own sending tool/, 'marketing_bot'],
      ['Can you manage my social media?', /No action was taken/, 'marketing_bot'],
      ['Write a launch email for our new product', /Introducing/, 'marketing_bot'],
      ['Draft a welcome newsletter', /Welcome to/, 'marketing_bot'],
      ['Create an email campaign for a holiday sale', /terms/, 'marketing_bot'],
      ['Draft a reply to a bad review', /sorry about/, 'cx_bot'],
    ]) {
      const turn = businessTurn({text, target:'auto',inputs})
      assert.equal(turn.reply.bot_id, id, text)
      assert.match(turn.reply.reply, expected)
      assert.equal(turn.allowModel,false)
      assert.deepEqual(turn.reply.quick_actions, [])
    }
  }
})

test('a guest who gives the price, cost and fixed costs gets the break-even number, not a request for them', () => {
  const candles = 'I sell candles for $18. Each costs me $7 to make and my fixed costs are $900 a month. How many do I need to sell to break even?'
  for (const target of ['auto', 'finance_bot']) {
    const { reply, allowModel } = businessTurn({ text: candles, target })
    assert.match(reply.reply, /^You need to sell 82 to break even\.\n/)
    assert.match(reply.reply, /leaves \$11\b.*\$900 of fixed costs/s)
    assert.doesNotMatch(reply.reply, /I need one set of figures|\bAI\b|\*\*/)
    assert.equal(reply.source, 'supplied', 'shown as worked out from the figures, never as an AI answer')
    assert.equal(allowModel, false)
  }
  assert.equal(businessTurn({ text: candles, target: 'auto' }).reply.bot_id, 'risk_bot')
})
test('break-even for a guest never guesses a missing figure and says when no sales are enough', () => {
  assert.match(businessTurn({ text: 'I charge $5, each costs $6 and rent is $100. When do I break even?', target: 'auto' }).reply.reply, /never break even/)
  for (const text of ['I sell candles for $18. How many to break even?', 'I sell for $18, each costs $7, rent is $900 and wages are $400. Break even?'])
    assert.doesNotMatch(businessTurn({ text, target: 'auto' }).reply.reply, /You need to sell|never break even/, text)
  assert.match(businessTurn({ text: '120 units sold at $10 each, $4 variable cost per unit, $300 fixed costs.', target: 'auto' }).reply.reply, /Profit of \$420\.00/, 'the profit sum still works')
  assert.equal(businessTurn({ text: 'Build a website that says I sell for $18, each costs $7, rent is $900, break even', target: 'auto' }).reply.destination, 'website')
})
