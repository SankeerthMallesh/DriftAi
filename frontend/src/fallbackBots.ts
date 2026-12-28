/**
 * The eight-bot board in the browser, used when there is no server. No AI here: each bot judges its own numbers with plain rules.
 * It mirrors the rules half of backend/bots.py. backend/tests/test_frontend_parity.py checks that they agree word for word.
 */
import { supplied, type Evidence } from './supplied.ts'
import { LIMITS, bestAdSpend, outcome, round, simulate, summary, type Outcome } from './fallbackEngine.ts'
import type { Bot, BotId, ChatReply, Inputs, Memo, Metrics, Opinion, QuickAction, SpecialistId, Status, Verdict } from './types.ts'

const usd = (x: number) => `${x < 0 ? '-' : ''}$${round(Math.abs(x), 2).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',')}`
const CAP_WARNING = "The modeled price range reaches the demand projection limit. Review the baseline demand, price and elasticity before relying on profit estimates or making changes."
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const nearest5c = (x: number) => round(round(x * 20) / 20, 2)

// ───────── The registry ─────────

const bot = (bot_id: BotId, name: string, role: string, color: string, icon: string, focus: string): Bot => ({ bot_id, name, role, color, icon, focus })
export const BOTS: Bot[] = [
  bot('finance_bot', 'Finance Bot', 'Financial Advisor', '#4ADE80', 'circle-dollar-sign', 'Net profit, what you keep from each sale, and the Drift Gap'),
  bot('analyst_bot', 'Analyst Bot', 'Business Analyst', '#60A5FA', 'chart-line', 'How customers react to price, and Plan A against Plan B'),
  bot('marketing_bot', 'Marketing Bot', 'Marketing Manager', '#F472B6', 'megaphone', 'Whether your ads pay for themselves'),
  bot('ops_bot', 'Ops Bot', 'Operations Manager', '#FB923C', 'hard-hat', 'Staffing, payroll and when you need one more person'),
  bot('risk_bot', 'Risk Bot', 'Risk & Cash-Flow Officer', '#FACC15', 'shield-alert', 'Break-even, rent and what happens if sales drop'),
  bot('supply_chain_bot', 'Supply Bot', 'Supply Chain & Purchasing Manager', '#2DD4BF', 'package', 'What each sale costs you, and supplier price rises'),
  bot('cx_bot', 'CX Bot', 'Customer Experience Lead', '#C084FC', 'heart-handshake', 'Loyalty, sticker shock and service quality'),
  bot('cfo_bot', 'CFO Bot', 'Virtual CFO', '#F8FAFC', 'gavel', 'The whole picture, and the final call'),
]
const roleOf = (id: BotId) => BOTS.find(b => b.bot_id === id)!.role

const KEYWORDS: Record<BotId, string> = {
  finance_bot: String.raw`profit\w*|margins?|money|earn\w*|revenue|income|making|drift gap|finance\w*|leaving`,
  analyst_bot: String.raw`pric\w*|charg\w*|elastic\w*|sensitiv\w*|compare|plan [ab]|data|demand|curve|optimal|best price|forecast|expensive|cheap\w*`,
  marketing_bot: String.raw`ads?|advert\w*|market\w*|promot\w*|campaign\w*|social|instagram|tiktok|facebook|google|flyers?|reach|awareness|new customers`,
  ops_bot: String.raw`staff\w*|hir\w+|workers?|employees?|wages?|pay ?roll|shifts?|capacity|schedul\w*|barista\w*|stylists?|trainers?|team|busy|overtime|hours`,
  risk_bot: String.raw`risk\w*|rent|lease|cash ?flow|cash|break ?-?even|safe\w*|surviv\w*|worst|slow (?:month|season|week)\w*|recession|afford|loans?|debt|drop\w*|emergency`,
  supply_chain_bot: String.raw`suppl\w*|vendors?|ingredients?|beans?|milk|inventory|stock|unit cost|costs?|wholesale|purchas\w*|negotiat\w*|shipping|tariffs?|materials?|products?`,
  cx_bot: String.raw`customers?|clients?|regulars?|loyal\w*|service|reviews?|complain\w*|experience|upset|angry|happy|wait\w*|quality|churn|lines?|queues?`,
  cfo_bot: String.raw`overall|everything|verdict|decide|decision|should i|what (?:should|do) i do|priorit\w*|strategy|big picture|summary|board|first`,
}

/** The bot whose words come up most. A tie goes to whichever topic is raised first, and no match goes to the CFO. */
const INTENTS = {
    "retention": "\\b(retention|retain(?:ing)? (?:my |our |more )?(?:customers|clients)|churn|loyalty|repeat (?:business|visits?|buyers?|purchases?|customers?)|come back|coming back|return visits?|win back|returning customers?)\\b",
    "locked": "\\b(?:(?:without|no|avoid|keep|hold|same|unchanged|fixed|do not|don.t|can.t|cannot|won.t|leave|not (?:to )?(?:change|touch))\\b[^.!?]{0,46}\\b(?:prices?|pricing|rates?|discounts?)\\b|(?:prices?|pricing|rates?)\\b[^.!?]{0,28}\\b(?:fixed|unchanged|same|constant|stay|off limits|as is|can.t change))",
    "measure": "\\b(measure|track|calculate|rate|metric|know if|working|success|compare)\\b",
    "external": "\\b(send|email|contact|publish|order|book|refund|text)\\b.{0,40}\\b(customers?|clients?|supplier|campaign|email|message|them|refund|inventory|staff)\\b",
    "records": "\\b(yesterday|last (?:week|month|quarter|year)|actual (?:sales|revenue|profit)|bank balance|transaction history|customer records)\\b"
}
const RETENTION = {
    "finance_bot": "Track the extra time and supply cost per returning customer. Compare it with contribution per repeat sale before expanding the test.",
    "cx_bot": "Ask departing customers what made their visit difficult. Test one fix, such as a clearer pickup handoff, on comparable shifts.",
    "analyst_bot": "Group first-time visitors by week and compare equal return windows. Exclude groups that have not had the full window.",
    "marketing_bot": "Try a useful care tip after purchase with opted-in customers. Keep a comparable group without the tip.",
    "ops_bot": "Record waits by shift and test a faster handoff on comparable days. Track repeat visits separately.",
    "risk_bot": "Limit the trial to one shift pattern and set a staff-time budget. Stop if complaints or wait times rise.",
    "supply_chain_bot": "Record requested items that were unavailable and test a restock checklist. Compare repeat visits across similar days.",
    "cfo_bot": "Choose one service change and a time budget. Compare the cost with repeat purchases before extending the trial."
}
const GUIDANCE = {
    "external": "I cannot send messages, place orders or change external accounts. No action was taken. I can help you outline a manual review.",
    "records": "I have no connected transaction history. Supply the period, sales and costs to compare actual results with your plan.",
    "measure": "Divide first-time customers who return within 30 days by all first-time customers with a full 30 days of follow-up. Compare equivalent groups before and after the test. How many qualified and how many returned?",
    "locked": "Keep prices fixed. Which constraint should we examine instead: staffing, unit costs or service quality? No changes have been made.",
    "prefix": "Keep prices fixed. ",
    "limit": " The plan has no repeat-visit data. This is a proposed test, with no measured lift."
}
const matches=(key:keyof typeof INTENTS,text:string)=>new RegExp(INTENTS[key],'i').test(text)
export function guidance(id:BotId,message:string){
  if(matches('external',message))return GUIDANCE.external
  if(matches('records',message))return GUIDANCE.records
  if(matches('retention',message))return (matches('locked',message)?GUIDANCE.prefix:'')+(matches('measure',message)?GUIDANCE.measure:RETENTION[id])+GUIDANCE.limit
  if(matches('locked',message))return GUIDANCE.locked
}
export function route(message: string): BotId {
  if(matches('retention',message))return 'cx_bot' 
  const text = message.toLowerCase()
  let best: { score: number; at: number; id: BotId } | undefined
  for (const { bot_id: id } of BOTS) {
    const hits = [...text.matchAll(new RegExp(String.raw`\b(?:${KEYWORDS[id]})\b`, 'g'))]
    if (!hits.length) continue
    const score = hits.length * (id === 'cfo_bot' ? 0.5 : 1), at = hits[0].index
    if (!best || score > best.score || (score === best.score && (at < best.at || (at === best.at && id < best.id)))) best = { score, at, id }
  }
  return best?.id ?? 'cfo_bot'
}

// ───────── The case: every number the board may use ─────────

class Case {
  inputs: Inputs
  r: Metrics
  ads: { daily_ad_spend: number; net_daily_profit: number }
  before?: Metrics
  constructor(inputs: Inputs, before?: Inputs) {
    this.inputs = inputs
    this.r = summary(simulate(inputs))
    this.ads = bestAdSpend(inputs)
    if (before) this.before = summary(simulate(before))
  }
  get net() { return this.r.net_daily_profit }
  get margin() { return round(this.inputs.avg_price - this.inputs.unit_cost, 2) }
  get shift() { return round(this.inputs.hourly_wage * this.inputs.shift_hours, 2) }
  /** The "best" price is only the highest one searched, so it is not a finding. */
  get unreliable() { return this.r.warnings.includes('optimal_price_at_search_limit') }
  get reachableGap() { return this.unreliable ? this.r.next_test.daily_gain : -this.r.drift_gap }
  /** Smaller daily gains than this are lost in normal day-to-day swings. */
  get worthIt() { return Math.max(5, 0.02 * Math.abs(this.net)) }
  get adGain() { return this.ads.net_daily_profit - this.net }
  change(changes: Partial<Inputs>): Inputs | null {
    const next = { ...this.inputs, ...changes }
    const ok = (Object.keys(LIMITS) as (keyof Inputs)[]).every(k => next[k] >= LIMITS[k][0] && next[k] <= LIMITS[k][1])
    return ok && Number.isInteger(next.capacity_per_worker) ? next : null
  }
}

// ───────── Each bot's own judgement ─────────

type Judgement = [Status, string]

const regularsLost = (c: Case) => round((1 - 1.1 ** -c.inputs.price_elasticity) * 100)
function adFacts(c: Case) {
  const i = c.inputs, ads = i.daily_ad_spend
  const factor = (i.avg_price / i.baseline_price) ** -i.price_elasticity
  const base = i.baseline_daily_demand
  const adBase = Math.min(3 * base, i.ad_sensitivity * Math.sqrt(ads))
  const organic = Math.min(1_000_000, base * factor)
  const combined = Math.min(1_000_000, (base + adBase) * factor)
  const marginal = ads && adBase < 3 * base && combined < 1_000_000 ? c.margin * i.ad_sensitivity * factor / (2 * Math.sqrt(ads)) : 0
  return { sales: round(combined - organic), marginal: round(marginal, 2) }
}
const adReturn = (c: Case) => adFacts(c).marginal

function opsFacts(c: Case) {
  const { demand, workers_needed: n, worker_utilization } = c.r, cap = c.inputs.capacity_per_worker
  const last = demand - (n - 1) * cap
  return { room: n * cap - demand, last, lastBringsIn: round(last * c.margin, 2), busy: round(worker_utilization * 100) }
}
function supplierHike(c: Case) {
  const cost = round(c.inputs.unit_cost * (1 + 10 / 100), 2)
  const lost = round((cost - c.inputs.unit_cost) * c.r.demand, 2)
  return { lost, net: round(c.net - lost, 2) }
}

function finance(c: Case): Judgement {
  const { next_test: test, drift_gap, optimal_price, optimal_daily_profit } = c.r
  const first = `You ${c.net < 0 ? 'lose' : 'make'} ${usd(Math.abs(c.net))} a day and keep ${usd(c.margin)} of each ${usd(c.inputs.avg_price)} sale.`
  const second = c.unreliable
    ? `Do not bank on the ${usd(drift_gap)} Drift Gap, because it assumes a price of ${usd(optimal_price)}, which is only the highest one searched.`
      + (test.daily_gain >= c.worthIt ? ` The ${usd(test.price)} test is worth ${usd(test.daily_gain)} a day.` : '')
    : c.reachableGap < c.worthIt
      ? `Your Drift Gap is ${usd(drift_gap)}, so there is almost nothing left to squeeze from price.`
      : `Your Drift Gap is ${usd(drift_gap)} a day, measured against ${usd(optimal_daily_profit)} at ${usd(optimal_price)} in the wider search.`
  return [c.net < 0 ? 'alert' : c.reachableGap > 0.05 * optimal_daily_profit ? 'watch' : 'good', `${first} ${second}`]
}

function analyst(c: Case): Judgement {
  const best = [0.8, 1.2].flatMap(f => {
    const x = c.change({ price_elasticity: Math.min(10, c.inputs.price_elasticity * f) })
    return x ? [simulate(x).optimal_price] : []
  })
  const lo = Math.min(...best), hi = Math.max(...best), wide = hi - lo > 0.25 * c.inputs.avg_price
  const d = c.before ? round(c.r.monthly_net_profit - c.before.monthly_net_profit, 2) : null
  const first = d === null
    ? `Your numbers say a 10% price rise loses about ${regularsLost(c)}% of regulars.`
    : `Plan B earns ${usd(Math.abs(d))} a month ${d >= 0 ? 'more' : 'less'} than Plan A.`
  const second = c.unreliable
    ? `The model cannot pin down a best price, because ${usd(c.r.optimal_price)} is only the highest one it searched, so test in small steps.`
    : lo !== hi
      ? `If your price sensitivity is 20% off, the best price lands anywhere from ${usd(lo)} to ${usd(hi)}${wide ? ', so test before you trust it.' : ', which is a tight range.'}`
      : `The best price stays at ${usd(lo)} even if your price sensitivity is 20% off.`
  return [d !== null && d < 0 ? 'alert' : wide || c.unreliable ? 'watch' : 'good', `${first} ${second}`]
}

function marketing(c: Case): Judgement {
  const ads = c.inputs.daily_ad_spend, worth = c.adGain >= c.worthIt
  const fewer = c.r.workers_needed - outcome({ ...c.inputs, daily_ad_spend: c.ads.daily_ad_spend }).workers
  const why = fewer > 0 ? `, because you would need ${count(fewer, 'fewer worker')}` : ''
  const advice = worth
    ? `Move the budget to ${usd(c.ads.daily_ad_spend)} and the model expects ${usd(c.ads.net_daily_profit)} profit a day${why}.`
    : 'No other budget earns enough more to notice.'
  if (!ads) return [worth ? 'watch' : 'good', `You are spending nothing on ads. ${advice}`]
  const back = adReturn(c), off = outcome({ ...c.inputs, daily_ad_spend: 0 }).net_daily_profit
  const first = `Your ${usd(ads)} a day brings in about ${count(adFacts(c).sales, 'sale')}, and the next ad dollar is estimated to return ${usd(back)} before staffing and ad cost.`
  return [off - c.net >= c.worthIt ? 'alert' : back < 1 || worth ? 'watch' : 'good', `${first} ${advice}`]
}

function ops(c: Case): Judgement {
  const n = c.r.workers_needed, f = opsFacts(c)
  const first = `${count(n, 'worker')} at ${f.busy}% of capacity for ${usd(c.r.daily_labor_cost)} a day.`
  if (c.r.hiring_cliff_warning) return ['alert', `${first} Sell ${f.room + 1} more and you are paying for another ${usd(c.shift)} shift.`]
  if (n > 1 && f.lastBringsIn < c.shift) return ['watch', `${first} The last one handles only ${count(f.last, 'sale')} and does not cover a ${usd(c.shift)} shift.`]
  if (c.r.strain_warning) return ['watch', `${first} That is a full day with no slack, so one sick call hurts.`]
  return ['good', `${first} You can take ${count(f.room, 'more sale')} before you need another ${usd(c.shift)} shift.`]
}

function risk(c: Case): Judgement {
  const { demand, break_even_units: need, workers_needed } = c.r
  if (c.margin <= 0) {
    return ['alert', c.net < 0
      ? `You sell below cost, so no number of sales breaks even. You lose ${usd(-c.net)} a day as things stand.`
      : 'You sell at or below cost, so no number of sales breaks even.']
  }
  if (need === null) return ['alert', 'You sell at or below cost, so no number of sales breaks even.']
  const cushion = demand - need, worst = outcome(c.inputs, round((demand * 80) / 100))
  const first = `You sell ${demand} a day and need ${need} to break even, so ${cushion >= 0 ? `the cushion is ${count(cushion, 'sale')}` : `you are ${count(-cushion, 'sale')} short`}.`
  const second = `If sales fell 20%, you would ${worst.net_daily_profit >= 0 ? 'make' : 'lose'} ${usd(Math.abs(worst.net_daily_profit))} a day`
    + (worst.workers < workers_needed ? ', but only if you also cut a shift.' : '.')
  return [c.net < 0 ? 'alert' : worst.net_daily_profit < 0 ? 'watch' : 'good', `${first} ${second}`]
}

function supply(c: Case): Judgement {
  const { unit_cost, avg_price } = c.inputs, hike = supplierHike(c), pct = c.r.gross_margin_pct
  if (c.margin <= 0) return ['alert', `You pay ${usd(unit_cost)} for something you sell at ${usd(avg_price)}. Fix that before anything else.`]
  return [
    c.net >= 0 && hike.net < 0 ? 'alert' : pct < 35 || hike.lost >= 0.1 * Math.max(c.net, 0) ? 'watch' : 'good',
    `You pay ${usd(unit_cost)} a sale and keep ${pct.toFixed(1)}% of the price. `
    + `A 10% supplier rise would cost you ${usd(hike.lost)} a day, so get a second quote before you need one.`,
  ]
}

function cx(c: Case): Judgement {
  const i = c.inputs, strained = c.r.strain_warning, busy = opsFacts(c).busy
  const then = round(i.baseline_daily_demand), now = round(i.baseline_daily_demand * (i.avg_price / i.baseline_price) ** -i.price_elasticity)
  const up = round((i.avg_price / i.baseline_price - 1) * 100), lost = then ? -round((now / then - 1) * 100) : 0
  const first = up > 0
    ? `Your price is ${up}% above what regulars were used to, and the model has them going from ${then} to ${now} a day.`
    : up < 0 ? `Your price is ${-up}% below the usual price. Customer sentiment is unknown.`
      : 'The entered price matches the usual price. Customer sentiment is unknown.'
  const second = `The team is at ${busy}% of capacity, ${strained ? 'so check actual wait times at peak periods.' : 'based on modeled sales and entered capacity.'}`
  return [lost > 25 || (strained && lost > 10) ? 'alert' : strained || lost > 10 ? 'watch' : 'good', `${first} ${second}`]
}

const JUDGES: Record<SpecialistId, (c: Case) => Judgement> = {
  finance_bot: finance, analyst_bot: analyst, marketing_bot: marketing, ops_bot: ops, risk_bot: risk, supply_chain_bot: supply, cx_bot: cx,
}
const opinions = (c: Case): Opinion[] => (Object.keys(JUDGES) as SpecialistId[]).map(id => {
  const [status, take] = JUDGES[id](c)
  return { bot_id: id, role: roleOf(id), status, take }
})

// ───────── Buttons ─────────

interface Action extends QuickAction { expects: Outcome }
type Wanted = [string, Partial<Inputs>]

function actionsFrom(c: Case, wanted: Wanted[]): Action[] {
  const out: Action[] = []
  for (const [label, changes] of wanted) {
    const [key, value] = Object.entries(changes)[0] as [keyof Inputs, number]
    const suggested_inputs = { [key]: round(value, 2) }, v = suggested_inputs[key]
    if (v === c.inputs[key] || out.some(a => a.suggested_inputs[key] === v)) continue
    const x = c.change(suggested_inputs)
    if (x) out.push({ label, suggested_inputs, expects: outcome(x) })
  }
  return out
}

function buttons(id: BotId, c: Case): Action[] {
  const i = c.inputs, test = c.r.next_test, ads = i.daily_ad_spend
  const price: Wanted[] = test.daily_gain >= c.worthIt ? [[`Test a price of ${usd(test.price)}`, { avg_price: test.price }]] : []
  const budget: Wanted[] = c.adGain >= c.worthIt ? [[`Test ${usd(c.ads.daily_ad_spend)} a day on ads`, { daily_ad_spend: c.ads.daily_ad_spend }]] : []
  const supplier: Wanted = ['Test a 5% cheaper supplier', { unit_cost: i.unit_cost * 0.95 }]
  const slump: Wanted = ['Stress-test 20% fewer regulars', { baseline_daily_demand: i.baseline_daily_demand * 0.8 }]
  const up = nearest5c(i.avg_price * 1.05), down = nearest5c(i.avg_price * 0.95), faster = round(i.capacity_per_worker * 1.1)
  const lists: Record<BotId, Wanted[]> = {
    finance_bot: [...price, ...budget, supplier],
    analyst_bot: [...price, [`Try ${usd(up)}`, { avg_price: up }], [`Try ${usd(down)}`, { avg_price: down }],
      ['Assume customers are 20% pickier', { price_elasticity: Math.min(10, i.price_elasticity * 1.2) }]],
    marketing_bot: [...budget, ...(ads >= 20 ? [['Test cutting ad spend by $20', { daily_ad_spend: ads - 20 }] as Wanted] : []),
      ['Test adding $20 to ad spend', { daily_ad_spend: ads + 20 }], ...(ads ? [['Switch ads off', { daily_ad_spend: 0 }] as Wanted] : [])],
    ops_bot: [[`Test serving ${faster} per worker`, { capacity_per_worker: faster }], ...price, ['Test raising the wage by $1', { hourly_wage: i.hourly_wage + 1 }]],
    risk_bot: [slump, ['Stress-test 10% higher rent', { monthly_rent: i.monthly_rent * 1.1 }], ...price],
    supply_chain_bot: [supplier, ['Stress-test a 10% supplier rise', { unit_cost: i.unit_cost * 1.1 }], ...price],
    cx_bot: [...(i.avg_price > i.baseline_price ? [[`Go back to ${usd(i.baseline_price)}`, { avg_price: i.baseline_price }] as Wanted] : []),
      [`Try ${usd(down)}`, { avg_price: down }], ['Give each worker 10% fewer customers', { capacity_per_worker: Math.max(1, round(i.capacity_per_worker * 0.9)) }]],
    cfo_bot: [...price, ...budget, slump],
  }
  return actionsFrom(c, lists[id])
}

// ───────── Chat ─────────

const LEVERS: [keyof Inputs, string, RegExp][] = [
  ['daily_ad_spend', 'ads', /\b(?:ads?|advert\w*|marketing|promot\w*|campaign\w*)\b/], ['monthly_rent', 'rent', /\b(?:rent|lease)\b/],
  ['hourly_wage', 'wage', /\b(?:wages?|an hour|hourly|per hour)\b/], ['unit_cost', 'cost per sale', /\b(?:suppl\w*|vendors?|ingredients?|unit cost|beans?|materials?)\b/],
  ['avg_price', 'price', /\b(?:pric\w*|charg\w*|sell\w*)\b/],
]
const CHANGE = /\b(?:what if|if|rais\w*|increas\w*|up|hik\w*|add\w*|cut\w*|lower\w*|reduc\w*|drop\w*|decreas\w*|go\w*|chang\w*|mov\w*|set|try|test|charg\w*|spend\w*|pay\w*|want\w*|to)\b/
const DOWN = /\b(?:cut\w*|lower\w*|reduc\w*|drop\w*|decreas\w*|less|fewer|off|down)\b/
const AMOUNT = /(?:\b(?<word>to|by|at)\s+)?(?<dollar>\$\s?)?(?<n>\d+(?:,\d{3})*(?:\.\d+)?)\s*(?<pct>%|percent\b)?/g

/** The change the owner asks about ("raise prices by 10%", "cut ads to $30"). Only when the amount is clear. */
function whatIf(c: Case, message: string): Action | undefined {
  const text = message.toLowerCase()
  const lever = LEVERS.find(([, , words]) => words.test(text))
  const amounts = [...text.matchAll(AMOUNT)].map(m => m.groups!).filter(g => g.word || g.dollar || g.pct)
  if (!lever || !amounts.length || !CHANGE.test(text)) return undefined
  const g = amounts.find(a => a.word === 'to') ?? amounts[0]
  const now = c.inputs[lever[0]], n = Number(g.n.replace(/,/g, '')), sign = DOWN.test(text) ? -1 : 1
  const target = g.pct ? now * (1 + (sign * n) / 100) : g.word === 'by' ? now + sign * n : n
  return actionsFrom(c, [[`Try ${lever[1]} at ${usd(target)}`, { [lever[0]]: target }]])[0]
}

function cfoTake(c: Case): string {
  const all = opinions(c), worst = all.find(o => o.status === 'alert') ?? all.find(o => o.status === 'watch')
  const head = `You ${c.net < 0 ? 'lose' : 'make'} ${usd(Math.abs(c.net))} a day.`
  if (!worst) return `${head} Nobody on the board is worried.`
  return `${worst.bot_id === 'finance_bot' ? '' : `${head} `}Listen to your ${worst.role} first. ${worst.take}`
}

function directAnswer(c: Case, message: string, asked: Action | undefined): { reply: string; actions: Action[] } | undefined {
  const text = message.toLowerCase().trim().replace(/\s+/g, ' ')
  const answer = (reply: string, actions: Action[] = []) => ({ reply, actions })
  const integer = (n: number) => n.toLocaleString('en-US')
  if (/^(?:hi|hey|hello|good morning|good evening|thanks|thank you)[!. ]*$/.test(text))
    return answer('Ask me about a price change, your costs, staffing, break-even, or a sales drop. I can calculate scenarios using your current business inputs.')
  if (/^(?:why|how|what about that|can you explain|tell me more|what about this)[?!. ]*$/.test(text))
    return answer('Which result would you like me to explain? Ask about daily profit, demand, break-even, staffing, or a specific price or cost change.')
  const volume = /\b(?:sales|demand|customers|volume)\b.*?\b(?:drop\w*|fall\w*|declin\w*|decreas\w*|ris\w*|increas\w*|grow\w*)\b.*?(\d+(?:\.\d+)?)\s*%/.exec(text)
  if (volume) {
    const percent = Number(volume[1]), down = /\b(?:drop\w*|fall\w*|declin\w*|decreas\w*)\b/.test(text)
    if (percent > 100 || percent < 1) return answer('Enter a sales change between 1% and 100% so I can calculate a meaningful demand scenario.')
    const demand = round(c.r.demand * (1 + (down ? -percent : percent) / 100))
    const simulated = outcome(c.inputs, demand), delta = round(simulated.net_daily_profit - c.net, 2)
    return answer(`A ${percent}% ${down ? 'drop' : 'rise'} in modeled sales changes daily volume from ${integer(c.r.demand)} to ${integer(simulated.demand)}. Daily profit changes from ${usd(c.net)} to ${usd(simulated.net_daily_profit)} (${usd(delta)} difference), with ${count(simulated.workers, 'worker')}. Staffing adjusts with demand in this scenario; actual payroll may be fixed in the short term.`)
  }
  if (/\b(?:what is|what's|how many sales|how many units|calculate|show me)\b/.test(text) && /\bbreak[ -]?even\b/.test(text)) {
    const n = c.r.break_even_units
    if (n === null) return answer('There is no finite break-even volume at this price because the contribution per sale is zero or negative. Review price and unit cost first.')
    return answer(`At the current price of ${usd(c.inputs.avg_price)}, the model requires ${integer(n)} sales per day to cover rent, staffing and advertising. Current modeled demand is ${integer(c.r.demand)} sales. Break-even assumes the current staffing level; a new shift changes the threshold.`)
  }
  if (/\b(?:what is|what's|show me|calculate|how much is)\b/.test(text) && /\b(?:daily profit|net profit|monthly profit|revenue|total cost)\b/.test(text) && !asked)
    return answer(`Modeled daily revenue is ${usd(c.r.daily_revenue)}; total daily cost is ${usd(c.r.total_daily_cost)}. Net daily profit is ${usd(c.net)}, or ${usd(c.r.monthly_net_profit)} over a modeled 30-day month. These are estimates from your inputs, not recorded transactions.`)
  if (/\b(?:and|plus)\b/.test(text) && LEVERS.filter(([, , words]) => words.test(text)).length > 1 && [...text.matchAll(AMOUNT)].filter(m => m.groups?.word || m.groups?.dollar || m.groups?.pct).length > 1)
    return answer('That includes multiple changes. Use Compare to test them together, or ask about one change at a time so I do not silently ignore an input.')
  if (asked) {
    const e = asked.expects, delta = round(e.net_daily_profit - c.net, 2)
    return answer(`${asked.label}: modeled daily profit changes from ${usd(c.net)} to ${usd(e.net_daily_profit)} (${usd(delta)} difference). Daily sales change from ${integer(c.r.demand)} to ${integer(e.demand)}, with ${count(e.workers, 'worker')}. Review the proposed change against the current plan before applying it.`, [asked])
  }
  if (/\b(?:what if|what about|instead)\b/.test(text))
    return answer('I could not identify a single valid change to calculate. Try “raise prices by 10%”, “cut ads by $20”, or “sales drop by 15%”.')
  if (/\b(?:write a poem|tell me a joke|weather forecast|capital of|sports score)\b/.test(text) || !/\b(?:profit\w*|revenue|cost\w*|price\w*|charg\w*|sales|sell\w*|demand|customer\w*|regulars?|margin\w*|cash|rent|wage\w*|worker\w*|shift\w*|staff\w*|hir\w*|barista\w*|suppl\w*|ad\w*|market\w*|instagram|budget|break[ -]?even|risk\w*|slow month|first|big picture|strategy|decision|priorit\w*|numbers|business|team|pay\w*|an hour|regulars|capacity)\b/.test(text))
    return answer("I don't have enough model context to answer that reliably. I work with your business inputs, not general knowledge or live external data. Ask a specific question about price, demand, costs, staffing, or profit.")
}

export function chat(botId: BotId | 'auto', message: string, inputs: Inputs, context:Evidence='unknown'): ChatReply {
  let id = botId === 'auto' ? route(message) : botId
  const standalone=!matches('external',message)&&supplied(message,context)
  if(standalone){
    if(botId==='auto'&&(standalone.source==='purchases'||standalone.source==='supplied'))id=standalone.source==='purchases'?'cx_bot':'finance_bot'
    return {bot_id:id,role:roleOf(id),...standalone,quick_actions:[]}
  }
  const advice=guidance(id,message)
  if(advice)return {bot_id:id,role:roleOf(id),reply:advice,quick_actions:[],source:'guidance'}
  const c = new Case(inputs)
  if (c.r.warnings.includes('demand_projection_capped')) return { bot_id: id, role: roleOf(id), reply: CAP_WARNING, quick_actions: [] }
  const asked = whatIf(c, message), parts: string[] = []
  const direct = directAnswer(c, message, asked)
  if (direct) return { bot_id: id, role: roleOf(id), reply: direct.reply, quick_actions: direct.actions.map(({label, suggested_inputs}) => ({label, suggested_inputs})) }
  const same = (a: Action) => !!asked && JSON.stringify(a.suggested_inputs) === JSON.stringify(asked.suggested_inputs)
  const actions = [...(asked ? [asked] : []), ...buttons(id, c).filter(a => !same(a))]
  if (asked) {
    const e = asked.expects, delta = round(e.net_daily_profit - c.net, 2)
    parts.push(`${asked.label}: the model expects ${count(e.demand, 'sale')}, ${count(e.workers, 'worker')} and ${usd(e.net_daily_profit)} a day, `
      + (delta ? `${usd(Math.abs(delta))} ${delta > 0 ? 'better' : 'worse'} than today.` : 'the same profit as today.'))
  }
  parts.push(id === 'cfo_bot' ? cfoTake(c) : JUDGES[id](c)[1])
  const better = actions.find(a => a.expects.net_daily_profit - c.net >= c.worthIt && ('avg_price' in a.suggested_inputs || 'daily_ad_spend' in a.suggested_inputs))
  if (better && !asked && !parts[0].includes(usd(Object.values(better.suggested_inputs)[0]))) {
    parts.push(`${better.label} next. The model expects ${usd(better.expects.net_daily_profit)} profit a day.`)
  }
  return { bot_id: id, role: roleOf(id), reply: parts.join(' '), quick_actions: actions.slice(0, 3).map(({ label, suggested_inputs }) => ({ label, suggested_inputs })) }
}

// ───────── The council ─────────

/** Where two specialists pull in different directions, settled by profit after every cost. */
function disagreement(c: Case): string | null {
  const { ads } = c, test = c.r.next_test, price = c.inputs.avg_price
  if (ads.daily_ad_spend > c.inputs.daily_ad_spend && c.adGain >= c.worthIt) {
    const more = outcome({ ...c.inputs, daily_ad_spend: ads.daily_ad_spend }).workers
    if (more > c.r.workers_needed) {
      return `Marketing wants ${usd(ads.daily_ad_spend)} a day on ads and Operations warns that means ${count(more, 'worker')}, but Marketing wins because profit still reaches ${usd(ads.net_daily_profit)} a day`
    }
    if (c.r.hiring_cliff_warning) return `Operations is right that you are near a new hire, but Marketing's ${usd(ads.daily_ad_spend)} ad budget still fits the team you have`
  }
  if (test.daily_gain < c.worthIt) return null
  if (test.price > price) {
    const sales = outcome({ ...c.inputs, avg_price: test.price }).demand
    return `Customer Experience would rather not go up to ${usd(test.price)} and lose sales, but Finance wins because ${sales} sales at that price bring in ${usd(test.net_daily_profit)} a day`
  }
  return `Finance dislikes a lower price, but the Analyst wins because ${usd(test.price)} brings in ${usd(test.net_daily_profit)} a day`
}

function topRisk(c: Case): Memo['top_hidden_risk'] {
  const { r, inputs: p } = c, f = opsFacts(c), hike = supplierHike(c)
  if (c.margin <= 0) return { category: 'margin_squeeze', detail: `Each sale brings in ${usd(p.avg_price)} but costs ${usd(p.unit_cost)} to supply, so selling more does not help.` }
  if (c.net < 0) {
    return { category: 'cash_flow_risk', detail: `This plan loses ${usd(-c.net)} a day. You expect ${r.demand} sales and need ${r.break_even_units} to cover costs with ${count(r.workers_needed, 'worker')}.` }
  }
  if (r.hiring_cliff_warning) {
    return { category: 'labor_cliff', detail: `You are ${count(f.room + 1, 'sale')} away from needing another shift at ${usd(c.shift)} a day, and those few extra sales would not pay for it at first.` }
  }
  if (r.workers_needed > 1 && f.lastBringsIn < c.shift) {
    return { category: 'labor_cliff', detail: `Your last worker costs ${usd(c.shift)} a day but is only needed for ${f.last} of your ${r.demand} sales, which bring in ${usd(f.lastBringsIn)} after supplies.` }
  }
  if (r.strain_warning) {
    return { category: 'service_strain', detail: `The team runs at ${f.busy}% of capacity. One busy hour or one sick day means slow service, and the model does not count the customers that costs you.` }
  }
  if (p.daily_ad_spend && adReturn(c) < 1) {
    return { category: 'ad_diminishing_returns', detail: `At ${usd(p.daily_ad_spend)} a day, the next dollar of ads brings back only about ${usd(adReturn(c))} after supplies. Each extra ad dollar reaches fewer new customers than the last.` }
  }
  if (hike.lost >= 0.25 * c.net) return { category: 'supplier_cost_risk', detail: `A 10% supplier rise would cost ${usd(hike.lost)} a day and leave you ${usd(hike.net)}.` }
  if (r.gross_margin_pct < 35) {
    return { category: 'margin_squeeze', detail: `You keep ${usd(c.margin)} of each ${usd(p.avg_price)} sale before rent and wages, which leaves little room for surprises.` }
  }
  return { category: 'elasticity_loss', detail: `These numbers assume a 10% price rise would cost you about ${regularsLost(c)}% of your regular customers. That is an estimate, and the best price depends on it more than on anything else here.` }
}

function steps(c: Case): string[] {
  const { r, ads, inputs: p } = c, test = r.next_test
  let price = test.daily_gain >= c.worthIt
    ? `Charge ${usd(test.price)} instead of ${usd(p.avg_price)} for two weeks. The model expects about ${outcome({ ...p, avg_price: test.price }).demand} sales and ${usd(test.net_daily_profit)} profit a day.`
    : `Keep the price at ${usd(p.avg_price)} for now. No price within 10% of it earns enough more to notice.`
  if (c.unreliable) price += ' The model cannot pin down a best price, so move in small steps.'
  else if (-r.drift_gap >= c.worthIt && Math.abs(r.optimal_price / p.avg_price - 1) > 0.101) {
    price += ` The model's best price, ${usd(r.optimal_price)}, is a much bigger jump and depends more on your estimates.`
  }
  return [
    price,
    c.adGain >= c.worthIt
      ? `Change ads from ${usd(p.daily_ad_spend)} to ${usd(ads.daily_ad_spend)} a day, as a separate test from the price. At ${usd(p.avg_price)} the model expects ${usd(ads.net_daily_profit)} profit a day.`
      : `Keep ads at ${usd(p.daily_ad_spend)} a day. The model finds no budget that earns enough more to notice.`,
    c.margin <= 0
      ? `Get the price above the ${usd(p.unit_cost)} each sale costs you. Until then, no number of sales breaks even.`
      : `Count sales every day. At ${usd(p.avg_price)} with ${count(r.workers_needed, 'worker')} you need ${r.break_even_units} a day to break even. If a test brings in fewer sales than expected, go back and update your price sensitivity.`,
  ]
}

const TITLES: Record<Verdict, string> = { approve: 'Go ahead with this plan', revise: 'Adjust the plan before you commit', caution: 'Hold off on this plan' }

/** The board's memo. It is about Plan B if there is one, otherwise Plan A. */
export function council(a: Inputs, b?: Inputs): Memo {
  const c = b ? new Case(b, a) : new Case(a), { r, before } = c
  if (r.warnings.includes('demand_projection_capped') || before?.warnings.includes('demand_projection_capped')) return {
    memo_title: 'Review model assumptions', verdict: 'caution', executive_summary: CAP_WARNING,
    bot_opinions: BOTS.filter(x => x.bot_id !== 'cfo_bot').map(x => ({ bot_id: x.bot_id as SpecialistId, role: x.role, status: 'alert', take: CAP_WARNING })),
    top_hidden_risk: { category: 'elasticity_loss', detail: CAP_WARNING }, estimated_monthly_upside: 0,
    action_steps: ['Check actual daily sales.', 'Verify baseline and current prices.', 'Use a realistic price elasticity estimate.'],
  }
  const clash = disagreement(c)
  const verdict: Verdict = c.net < 0 || (before && c.net < before.net_daily_profit) ? 'caution' : c.reachableGap <= 0.05 * r.optimal_daily_profit ? 'approve' : 'revise'
  let first = `${b ? 'Plan B' : 'Your current plan'} ${c.net >= 0 ? 'makes' : 'loses'} ${usd(Math.abs(c.net))} a day, with a Drift Gap of ${usd(r.drift_gap)} a day (daily profit minus the wider search best of ${usd(r.optimal_daily_profit)} at ${usd(r.optimal_price)})`
    + (c.unreliable ? `, though that gap assumes a price of ${usd(r.optimal_price)}, which is only the highest one searched.` : '.')
  if (before) {
    const d = round(r.monthly_net_profit - before.monthly_net_profit, 2)
    first = `${first.slice(0, -1)}, and earns ${usd(Math.abs(d))} a month ${d >= 0 ? 'more' : 'less'} than Plan A.`
  }
  const second = clash ? `${clash}.`
    : c.adGain >= c.worthIt ? `The board agrees on the next move, which is ${usd(c.ads.daily_ad_spend)} a day on ads for ${usd(c.ads.net_daily_profit)} profit a day.`
      : 'The board has no real disagreement, because no small change in price or ads earns enough more to notice.'
  return {
    memo_title: TITLES[verdict], verdict, executive_summary: `${first} ${second}`, bot_opinions: opinions(c), top_hidden_risk: topRisk(c),
    estimated_monthly_upside: round(Math.max(0, c.reachableGap) * 30, 2), action_steps: steps(c),
  }
}
