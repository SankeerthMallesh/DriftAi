import { ADVISORS, plainReply } from './advisors.ts'
import { measuredReturns, resolveFollowUp } from './conversation.ts'
import { BOTS, chat, guidance, route } from './fallbackBots.ts'
import { supplied, suppliedFigures, type Evidence } from './supplied.ts'
import { usd } from './format.ts'
import { breakEvenIn, runPlugin } from './intelligence/chat/plugins.ts'
import type { BotId, ChatReply, Inputs } from './types.ts'

import type { BusinessReply, Recipient } from './teamHistory.ts'
interface Request {
  text: string
  target: Recipient
  previousQuestion?: string
  previousBot?: BotId
  evidence?: Evidence
  inputs?: Inputs
  nameOf?: (id: BotId) => string
}

const outreach = /\b(newsletters?|e-?mails?|mailing list|outreach|social (media|posts?)|instagram|tiktok|campaigns?|ad copy|advertis\w*|promotions?|posts?|get (?:my |our )?(?:first |more )?(?:\d+ )?(?:new )?customers)\b/i
const support = /\b(complaints?|complaining|(?:customer|online|public|bad|negative|positive|poor|a|the|google) reviews?|reviews$|refunds?|unhappy|apolog\w*|angry|customer support|customer service|first visit)\b/i
// Neither the model nor a plan suggestion can execute an external action.
const externalRequests = [
  /\b(send|sending|sent|execute|publish\w*|deliver (?:it|this)|inbox|go ahead|do it(?: now)?)\b/i,
  /\b(?:launch|run|schedule|start|post|place|book|issue|add|put|create)\b.{0,42}\b(?:ads?|newsletter|campaigns?|on instagram|on facebook|on tiktok|order|calendar|appointment|meeting|refund|event)\b/i,
  /\b(?:schedule|launch|post|publish)\s+(?:it|that|this(?! week| month)|our|my|the|on|to)\b/i,
  /\bschedule\b.{0,40}\b(?:email|e-mail|post|message)\b/i,
  /\b(?:open|read|check|access|scan|manage|look at|show me|connect|reply to|respond to)\b.{0,36}\b(?:e-?mails?|gmail|mailbox|accounts?|calendar|messages?|social media|instagram|facebook|tiktok|campaigns?)\b/i,
  /^(?:(?:can|could|would) you |please )?(?:e-?mail|text|contact|refund|post|order|book)\s+/i,
]
const cannotAct = (text: string) => externalRequests.some(pattern => pattern.test(text))
const smallTalk = /^(?:hey|hi|hello|thanks?|thank you|who are you|what do you do|how (?:can|do) (?:you|the team) help(?: me)?|what can (?:you|the team) (?:do(?: for me)?|help(?: me)? with)|who can help me|good (?:morning|evening|afternoon))[\s!.?]*$/i
const general = /\b(big picture|priorities|prioritize|what should (?:i|we) (?:work on|do|focus on) first|general (?:advice|help)|overall strategy|where (?:do|should) (?:i|we) start)\b/i
const followUp = /^(?:(?:and|what about|how about|why|how|what) (?:it|that|this|now|next|else|do i measure|can i measure)|more|tell me more|another (?:idea|one)|keep going|explain|give me an example|why|how so|what else|send it|publish it|do it|go ahead)\b/i
const website = /\b(?:make|build|create|design|generate|edit|redesign|open|resume)\b.{0,55}\b(?:web ?site|landing page|site|web page)\b|\b(?:website (?:builder|chat)|site builder)\b/i
const fixed = /\b(?:(?:keep|without|do not|don.t|no|hold|leave|avoid|fixed)\b.{0,42}\b(?:pric\w*|rates?|discounts?)|pric\w* (?:fixed|unchanged|stay|constant))\b/i
const retention = /\b(retention|repeat (?:visits?|customers?|purchases?|business)|churn|loyalty|come back|coming back|retain\w* (?:my |our )?customers)\b/i

/** Notes are local to the workspace. A business question mentioning a time
 * period must not trigger a search, and external actions take precedence. */
export function wantsNotes(text: string): boolean {
  return !cannotAct(text) && !website.test(text) &&
    /\b(notes?|to-?dos?|(?:i|we) (?:write|wrote|jot|record|note|discuss)|last meeting)\b/i.test(text)
}

/** Routing is deterministic. Explicit selections always win, including Team (the CFO). */
export function chooseAdvisor(target: Recipient, text: string, previous?: BotId): BotId {
  if (target !== 'auto') return target
  if (smallTalk.test(text) || general.test(text) || website.test(text)) return 'cfo_bot'
  if (support.test(text)) return 'cx_bot'
  if (/\b(suppliers?|vendors?|inventory|restock\w*|stock|wholesale)\b/i.test(text)) return 'supply_chain_bot'
  if (outreach.test(text) || /\b(?:marketing|advertising|ads?|ad spend|brand awareness|new customers)\b/i.test(text)) return 'marketing_bot'
  if (retention.test(text) || /\bkeep (?:my |our )?(?:customers|clients)\b/i.test(text)) return 'cx_bot'
  if (/\b(cash[ -]?flow|break[ -]?even|lease|slow (?:season|month)|cash reserve|runway)\b/i.test(text)) return 'risk_bot'
  if (/\b(staffing|shifts?|scheduling|payroll|hiring|hire|busy hours|morning line)\b/i.test(text)) return 'ops_bot'
  if (/\b(compare|versus|vs\.?|pricing test|test (?:a |my )?(?:new )?price|track each week)\b/i.test(text)) return 'analyst_bot'
  if (/\b(profit\w*|margins?|revenue|losing money|earnings)\b/i.test(text)) return 'finance_bot'
  // "Review my cash flow" is a request to analyse, not a customer review.
  const id = route(text.replace(/^(?:(?:can|could|would) you |please )?review\s+/i, ''))
  return previous && id === 'cfo_bot' && followUp.test(text) ? previous : id
}

function draft(text: string, short = false): string | undefined {
  const serviceReply = support.test(text) && /\b(?:response|reply|apology|answer)\b/i.test(text)
  if ((!outreach.test(text) && !serviceReply) || !/\b(draft|write|compose|caption|copy|create (?:a |an )?(?:post|e-?mail|newsletter)|what should i post|post ideas?)\b/i.test(text)) return
  const email = /\b(?:e-?mail|newsletter)\b/i.test(text)
  if (email && !support.test(text) && !/\b(?:vendor|supplier)\b/i.test(text)) {
    if (/\b(launch\w*|introduc\w*|announc\w*|opening|new (?:service|product|collection|location))\b/i.test(text)) {
      return short ? 'Short draft for review\n\nSubject: Meet [product]\n\n[Product] arrives [date]. See how it helps with [need] at [link].'
        : 'Draft for review\n\nSubject: Introducing [product] from [business]\n\nHi [name],\n\nOn [date], we’re launching [product] to help you [benefit]. You can see how it works and ask us questions at [link].\n\n[Your name]'
    }
    if (/\b(welcome|onboard\w*|new subscribers?)\b/i.test(text)) {
      return short ? 'Short draft for review\n\nSubject: Welcome to [business]\n\nHi [name], start here [link]. Reply with any questions.'
        : 'Draft for review\n\nSubject: Welcome to [business]\n\nHi [name],\n\nThanks for joining us. Start with [first step] at [link]. What are you hoping to achieve? Reply to this email and tell us.\n\n[Your name]'
    }
    if (/\b(sale|promotion|holiday|offer)\b/i.test(text) && !fixed.test(text)) {
      return short ? 'Short draft for review\n\nSubject: [Offer] ends [date]\n\nSee the details and terms at [link].'
        : 'Draft for review\n\nSubject: [Offer] from [business]\n\nHi [name],\n\nFrom [start] to [end], [offer] is available on [items]. Check the terms and see what’s included at [link].\n\n[Your name]'
    }
  }
  if (short) {
    if (support.test(text)) return 'Short draft for review\n\nHi [name], I’m sorry about [issue]. What would help put it right?'
    if (/\b(?:vendor|supplier)\b/i.test(text)) return 'Short draft for review\n\nCould you quote [quantity] of [item], including shipping and delivery timing?'
    if (/\b(?:e-?mail|newsletter)\b/i.test(text)) return 'Short draft for review\n\nSubject: How did we do?\n\nHi [name], what could we improve next time? Thanks, [business]'
    return 'Short draft for review\n\n“Behind the scenes at [business]. What should we show you next?”'
  }
  if (support.test(text)) return 'Draft for review\n\nHi [name], I’m sorry about [issue]. Could you tell me when this happened and what would help put it right? I’ll review the details and follow up by [time].\n\n[Your name]'
  if (/\b(e-?mail|newsletter)\b/i.test(text)) {
    if (/\b(vendor|supplier)\b/i.test(text)) return 'Draft for review\n\nSubject: Quote for [item]\n\nHi [name], could you confirm the unit price, minimum order and delivery date for [quantity] of [item]? Please include shipping in the quote.\n\nThanks,\n[Your name]'
    return 'Draft for review\n\nSubject: A quick note from [business]\n\nHi [name],\n\nThanks for choosing us. We’d love to hear what went well and one thing we could do better next time. Just reply to this email.\n\n[Your name]\n\nReplace the brackets before sending it yourself.'
  }
  return 'Draft for review\n\n“Here’s how we make [product] at [business]. We start with [detail] because [benefit]. What would you like to see behind the scenes next?”\n\nPair it with a photo you own. Track replies before deciding what to post next.'
}

// A simple continuation must never fall through to an unrelated workspace plan.
function followFigures(raw: string, previous: string) {
  const figures = suppliedFigures(previous)
  if (!figures || /\b(?:new topic|my plan|current plan|plan [ab]|workspace)\b/i.test(raw)) return
  const {q,p,v,f} = figures
  const units = /^(?:what (?:if|about)|how about|and|try)\s+(?:(?:i|we) (?:sold|sell) )?(\d{1,7}) units?(?: instead)?[?.!]*$/i.exec(raw)
  const price = /^(?:what (?:if|about)|how about|and|try)\s+(?:(?:my|our|the) )?(?:selling )?price (?:was |is |of |at |to )?\$\s*(\d{1,7}(?:\.\d{1,2})?)(?: instead)?[?.!]*$/i.exec(raw)
  if (units || price) {
    const question = (units?.[1] ?? q) + ' units sold at $' + (price?.[1] ?? (p/100).toFixed(2)) +
      ' each, $' + (v/100).toFixed(2) + ' variable cost per unit, $' + (f/100).toFixed(2) + ' fixed cost.'
    const result = supplied(question)
    if (result?.source === 'supplied') return { question, text:result.reply }
  }
  if (/\b(?:margin|profit|revenue|break[- ]even|what if|what about|instead|price|units?)\b/i.test(raw)) {
    const revenue = q*p, net = q*(p-v)-f
    if (/\bmargin\b/i.test(raw) && !/[\d$%]|\bgross\b/i.test(raw)) {
      const text = revenue ? 'Net margin is ' + (100*net/revenue).toFixed(2) + '% (' + usd(net/100) + ' profit ÷ ' + usd(revenue/100) + ' revenue). Only your figures were used.' : 'Net margin is undefined because the supplied revenue is zero.'
      return { question:previous, text }
    }
    if (/^(?:what(?: is| was|’s|'s)|show me) (?:my |the )?(?:net )?(?:profit|revenue)[.?!]*$/i.test(raw)) {
      return {question:previous, text:'Using the same figures, revenue is ' + usd(revenue/100) + ' and net profit is ' + usd(net/100) + '.'}
    }
    return { question:previous, text:'Are we still using the numbers you gave me? Tell me the new quantity in units or the new price in dollars, or say “my plan” to use your workspace.', clarify:true }
  }
}

/** The answer to a break-even question that already gives the price, the cost of each sale and the fixed costs. */
function breakEven(raw: string): string | undefined {
  const given = breakEvenIn(raw)
  if (!given) return
  const { figures } = runPlugin('break_even', { ...given }, null, 'auto', 'break-even'), value = (key: string) => figures.find(f => f.key === key)?.value
  const sales = value('break_even_units'), kept = value('kept_per_sale')!, money = (n: number) => usd(n).replace(/\.00$/, '')
  if (sales === undefined) return `These figures never break even. Each sale brings in ${money(given.price)} and costs ${money(given.unit_cost)}, so nothing is left to pay the ${money(given.fixed_costs)} of fixed costs.\n\nNext: Raise the price or lower the cost of each sale, then ask again.`
  return `You need to sell ${sales.toLocaleString('en-US')} to break even.\n\nEach sale leaves ${money(kept)} after its cost, and that has to pay the ${money(given.fixed_costs)} of fixed costs. If those are a month of costs, this is a month of sales.\n\nNext: Compare that with what you sold over the same time.`
}

/** One local turn for the public team and the signed-in workspace. Only the latter supplies a plan. */
export function businessTurn({ text, target, previousQuestion, previousBot, evidence, inputs, nameOf = id => ADVISORS[id].name }: Request): {
  question: string
  reply: BusinessReply
  allowModel: boolean
} {
  const raw = text.trim()
  const measured = measuredReturns(raw, previousQuestion)
  const routed = chooseAdvisor('auto', raw, previousBot)
  const carry = previousQuestion && retention.test(previousQuestion) &&
    /^(?:tell me more|what else|another (?:idea|one)|give me an example|why|how so|(?:how (?:do|can|should) (?:i|we) )?(?:measure|track) (?:it|that|this|success))[?.! ]*$/i.test(raw)
  // Normalize a carried constraint so that "no discounts" also survives a bot switch.
  const prior = previousQuestion && fixed.test(previousQuestion) && !/pric/i.test(previousQuestion)
    ? previousQuestion + ' Keep prices fixed.' : previousQuestion
  let question = measured ? previousQuestion! : resolveFollowUp(raw, prior)
  if (!carry && !retention.test(raw) && question.startsWith('Customer retention. ')) question = question.slice('Customer retention. '.length)
  if ((carry || /\bkeep (?:my |our )?(?:customers|clients)\b/i.test(raw)) && !retention.test(question)) question = 'Customer retention. ' + question

  const provided = supplied(question.startsWith('Purchase records.') ? question : raw, evidence)
  const short = !!previousQuestion && /^(?:please )?(?:make (?:it|this|that) shorter|shorten (?:it|this|that)|shorter)[?.! ]*$/i.test(raw) && !!draft(previousQuestion)
  const copy = short ? draft(previousQuestion!, true) : draft(raw)
  const update = previousQuestion && (evidence === 'supplied' || evidence === 'unknown' || !evidence)
    && (!provided || provided.source === 'clarify') ? followFigures(raw, previousQuestion) : undefined
  const autoId = measured || provided?.source === 'purchases' ? 'cx_bot'
    : provided?.source === 'supplied' || update ? 'finance_bot'
    : short ? chooseAdvisor('auto', previousQuestion!)
    : provided?.source === 'evidence' && previousBot ? previousBot
    : question === raw ? routed : chooseAdvisor('auto', question.replace(/Keep prices fixed\.$/i, '').trim(), previousBot)
  const id = target === 'auto' ? autoId : target
  const role = BOTS.find(bot => bot.bot_id === id)!.role
  const answer = (reply: string, source: ChatReply['source'] = 'guidance', allowModel = false) =>
    ({ question, reply: { bot_id: id, role, reply, quick_actions: [], source }, allowModel })

  if (website.test(raw)) {
    const turn = answer('Use the separate website chat to create or edit your site. This business conversation stays here.')
    return { ...turn, reply:{...turn.reply, destination:'website'} }
  }
  if (copy) {
    if (short) question = previousQuestion!
    return answer(copy + (cannotAct(raw) ? '\n\nDraft only. No action was taken.' : ''))
  }
  if (/^(?:how (?:do|can|should) (?:i|we)|help me (?:plan|outline))\b/i.test(raw) && /\b(?:newsletters?|campaigns?|marketing e-?mails?)\b/i.test(raw)) {
    return answer('Choose one audience and one goal, such as replies or bookings. Write a short message with one next step. Check the audience, links and timing in your own sending tool, then review the results before repeating it. I can draft the copy here. No action was taken.')
  }
  if (cannotAct(raw)) return answer('I can help draft or review a message. I can’t access your inbox, send mail, publish posts or change external accounts. No action was taken.')
  if (measured) return answer(measured, 'reported')
  const covered = breakEven(raw)
  if (covered) return answer(covered, 'supplied')
  if (update) {
    question = update.question
    return answer(update.text, update.clarify ? 'clarify' : 'supplied')
  }
  if (provided) return answer(provided.reply, provided.source)
  if (smallTalk.test(raw)) return answer(id === 'cfo_bot'
    ? 'I’m ' + nameOf(id) + ', your team lead. I can help choose priorities, compare options or draft a message. What are you working on?'
    : plainReply(id, raw, nameOf))
  if (support.test(raw) && /\b(?:reviews?|complaints?|angry|unhappy)\b/i.test(raw) && !retention.test(question)) {
    return answer('Acknowledge what went wrong, offer one next step and move order details to a private channel. For example, “I’m sorry about [issue]. Could you contact us at [channel] so we can look into it and follow up by [time]?”')
  }
  if (id === 'cfo_bot' && !inputs && general.test(raw)) return answer('Pick one outcome for this week. What’s the biggest obstacle right now, finding customers, keeping them or covering costs?')
  if (fixed.test(question) && !retention.test(question) && !fixed.test(raw)) {
    if (inputs && /^(?:what(?: is|’s|'s)|show me|calculate) (?:my |our |the )?(?:daily |net )?(profit|revenue|total cost)[?.!]*$/i.test(raw)) {
      const totals = chat(id, 'What is my net profit?', inputs)
      return answer(totals.reply, 'device-model')
    }
    if (routed !== 'analyst_bot' && !/\b(pric\w*|discount\w*|charge)\b/i.test(raw)) return answer('Keeping prices fixed, here’s a starting point. ' + ADVISORS[id].tip)
  }
  const advice = guidance(id, question)
  if (advice) return answer(advice)
  if (fixed.test(question)) return answer('I’ll keep prices fixed. Which part of your business should we look at next?')
  if (!inputs || outreach.test(raw) || support.test(raw)) return answer(plainReply(id, raw, nameOf), 'guidance', !inputs)
  const reply = chat(id, question, inputs, evidence)
  return { question, reply: { ...reply, source: reply.source ?? 'device-model', wording: 'local' }, allowModel: false }
}
