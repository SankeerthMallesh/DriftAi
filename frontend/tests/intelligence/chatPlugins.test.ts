/** The advisor chat's plugins: exact results, honest refusals, and which ones a message sets off. */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { TEMPLATES, simulate, summary } from '../../src/fallbackEngine.ts'
import { PLUGIN_IDS, type PluginId } from '../../src/intelligence/chat/contract.ts'
import { choosePlugins, PLUGINS, PluginProblem, runPlugin, showFigure } from '../../src/intelligence/chat/plugins.ts'
import { repeatsBreakEven } from '../../src/intelligence/chat/say.ts'

const plan = TEMPLATES[0].inputs
const all = Object.fromEntries(PLUGIN_IDS.map(id => [id, true])) as Record<PluginId, boolean>
const value = (card: ReturnType<typeof runPlugin>, key: string) => card.figures.find(f => f.key === key)?.value
const refuses = (fn: () => unknown, words: RegExp) => assert.throws(fn, (e: unknown) => e instanceof PluginProblem && words.test(e.message))

describe('chat plugins', () => {
  test('every plugin has a spec, and plan plugins refuse to run without a plan', () => {
    assert.deepEqual(PLUGINS.map(p => p.id).sort(), [...PLUGIN_IDS].sort())
    for (const p of PLUGINS.filter(p => p.needsPlan)) refuses(() => runPlugin(p.id, {}, null, 'picked', 'c'), /workspace/)
  })
  test('my numbers and what if agree with the workspace engine', () => {
    const mine = runPlugin('my_numbers', {}, plan, 'auto', 'c')
    assert.equal(value(mine, 'net_daily_profit'), summary(simulate(plan)).net_daily_profit)
    const what = runPlugin('what_if', { avg_price: 6.05 }, plan, 'picked', 'c')
    const after = summary(simulate({ ...plan, avg_price: 6.05 })).net_daily_profit
    assert.equal(value(what, 'net_daily_profit_after'), after)
    assert.equal(value(what, 'net_daily_profit_change'), Math.round((after - value(mine, 'net_daily_profit')!) * 100) / 100)
    assert.deepEqual(what.inputs, { avg_price: 6.05 })
  })
  test('break-even rounds up, and says so when no number of sales is enough', () => {
    assert.equal(value(runPlugin('break_even', { price: 5, unit_cost: 2, fixed_costs: 100 }, null, 'picked', 'c'), 'break_even_units'), 34)
    assert.equal(value(runPlugin('break_even', { price: 0.3, unit_cost: 0.1, fixed_costs: 0.6 }, null, 'picked', 'c'), 'break_even_units'), 3)
    const never = runPlugin('break_even', { price: 2, unit_cost: 3, fixed_costs: 100 }, null, 'picked', 'c')
    assert.equal(value(never, 'break_even_units'), undefined)
    assert.match(never.note!, /no number of sales/)
  })
  test('adding up is exact in cents, and a change from zero has no percent', () => {
    assert.equal(value(runPlugin('add_up', { amounts: [0.1, 0.2, 19.99] }, null, 'picked', 'c'), 'total'), 20.29)
    assert.equal(value(runPlugin('compare', { a: 80, b: 100 }, null, 'picked', 'c'), 'percent_change'), 25)
    assert.equal(value(runPlugin('compare', { a: 0, b: 5 }, null, 'picked', 'c'), 'percent_change'), undefined)
  })
  test('best price is never worse than the price they charge', () => {
    for (const t of TEMPLATES) {
      const card = runPlugin('best_price', {}, t.inputs, 'picked', 'c')
      assert.ok(value(card, 'profit_at_best')! >= value(card, 'profit_now')!)
    }
  })
  test('arguments a model or a person gets wrong are refused, not guessed', () => {
    refuses(() => runPlugin('what_if', {}, plan, 'asked', 'c'), /Change at least one/)
    refuses(() => runPlugin('what_if', { avg_price: '6' }, plan, 'asked', 'c'), /needs a number/)
    refuses(() => runPlugin('what_if', { avg_price: 9e9 }, plan, 'asked', 'c'), /between/)
    refuses(() => runPlugin('what_if', { avg_price: 6, secret: 1 }, plan, 'asked', 'c'), /Change/)
    refuses(() => runPlugin('what_if', { capacity_per_worker: 2.5 }, plan, 'asked', 'c'), /whole number/)
    refuses(() => runPlugin('add_up', { amounts: [1] }, null, 'asked', 'c'), /between 2 and 12/)
    refuses(() => runPlugin('compare', { a: NaN, b: 1 }, null, 'asked', 'c'), /number/)
  })
  test('a message sets off only the plugins it calls for', () => {
    // A plan the owner has edited: an untouched sample is left out on purpose (see below).
    const plan = { ...TEMPLATES[0].inputs, monthly_rent: TEMPLATES[0].inputs.monthly_rent + 10 }
    const ids = (text: string, on = all, p: typeof plan | null = plan) => choosePlugins(text, p, on).map(c => c.plugin)
    assert.deepEqual(ids('hello'), ['my_numbers'])
    assert.deepEqual(choosePlugins('What if I raise prices by 10%?', plan, all)[1], { plugin: 'what_if', args: { avg_price: 6.05 } })
    assert.deepEqual(choosePlugins('lower my price to $5', plan, all)[1], { plugin: 'what_if', args: { avg_price: 5 } })
    assert.deepEqual(ids('Should I raise my price?'), ['my_numbers', 'best_price'])
    assert.deepEqual(ids('Is my ad spend paying off?'), ['my_numbers', 'ad_spend'])
    assert.deepEqual(ids('My supplier raises prices by 10%'), ['my_numbers'], 'a supplier price is not theirs')
    assert.deepEqual(ids('Is my ad spend paying off?', { ...all, ad_spend: false, my_numbers: false }), [], 'one that is off never runs')
    assert.deepEqual(ids('raise prices by 10%', all, null), [], 'nothing runs without a plan')
  })
  test('figures read the way a person writes them', () => {
    assert.equal(showFigure({ value: -72, unit: 'money' }), '-$72.00')
    assert.equal(showFigure({ value: 80, unit: 'percent' }), '80%')
    assert.equal(showFigure({ value: 1234, unit: 'count' }), '1,234')
  })
})

describe('numbers typed in the message', () => {
  const all = Object.fromEntries(PLUGINS.map(p => [p.id, true])) as Parameters<typeof choosePlugins>[2]
  const own = { ...TEMPLATES[0].inputs, avg_price: TEMPLATES[0].inputs.avg_price + 0.37 }
  test('a first line that only repeats the big number is spotted, and one that adds anything is kept', () => {
    for (const same of ['You need to sell 82 candles a month to break even.', 'You need to sell 82 candles a month.', 'To break even, you need to sell 82 candles each month.', 'You break even at 82 candles a month.', 'Your break-even is 82 candles.']) assert.equal(repeatsBreakEven(same, 82), true, same)
    assert.equal(repeatsBreakEven('You need to sell 1,200 candles to break even.', 1200), true)
    for (const more of ['You need to sell 82 candles a month to break even, so raise your price first.', 'You need to sell 82 candles, not 95.', 'You need to sell 82 candles, or about 3 a day.', 'You need to sell 95 candles to break even.', 'If you sell 82 candles a month you break even.', 'Your price is what most decides whether you break even.', '82 is a lot for one market stall.']) assert.equal(repeatsBreakEven(more, 82), false, more)
  })
  test('a break-even question with its own numbers runs the calculator on those', () => {
    for (const q of [
      'I sell candles for $18. Each costs me $7 to make and my fixed costs are $900 a month. How many do I need to sell to break even?',
      'My fixed costs are $900. I charge $18 and it costs me $7 each. When do I break even?',
      'What is my break-even if my price is 18, each costs 7 and rent is 900?',
    ]) for (const plan of [null, own, TEMPLATES[0].inputs]) {
      const picked = choosePlugins(q, plan, all)
      assert.deepEqual(picked, [{ plugin: 'break_even', args: { price: 18, unit_cost: 7, fixed_costs: 900 } }], q)
      assert.equal(runPlugin('break_even', picked[0].args, null, 'auto', 'c').figures[0].value, 82)
    }
  })
  test('it never guesses: a missing or extra amount leaves it to the advisor', () => {
    for (const q of ['I sell candles for $18. How many to break even?', 'I sell for $18, each costs $7, rent is $900 and wages are $400. Break even?', 'I sell candles for $18, each costs $7 and rent is $900.'])
      assert.ok(!choosePlugins(q, own, all).some(p => p.plugin === 'break_even'), q)
  })
  test('an untouched sample plan is not presented as the owner’s business', () => {
    for (const t of TEMPLATES) assert.deepEqual(choosePlugins('How is my profit?', t.inputs, all), [], t.name)
    assert.equal(choosePlugins('How is my profit?', own, all)[0].plugin, 'my_numbers')
  })
})
