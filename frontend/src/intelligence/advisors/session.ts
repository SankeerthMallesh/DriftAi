/**
 * Specialist conversations. One shared constraint ledger across specialists; facts and computed
 * results kept separately from model suggestions; every block labelled with where it came from.
 */
import { BOTS } from '../../fallbackBots.ts'
import type { BotId } from '../../types.ts'
import { DEADLINES, OUTPUT_BUDGET, type ChatMessage, type IntelligenceProvider, type Origin } from '../contracts.ts'
import { ConstraintLedger, type Constraint } from '../context.ts'
import { detectIntent } from './intent.ts'
import { compare, unitEconomics, type FactSource, type ToolResult, type UnitEconomicsInput } from './tools.ts'

export const SPECIALIST_PROMPT = `You are Drift's [specialist role]. Answer the question asked. Respect the explicit
constraints for this turn and prior applicable turns. Use only provided facts
and validated calculation results. Do not make up figures, data access, prices,
capacity, dates, or actions. Separate suggestions from facts. If an explicit
constraint conflicts with a recommendation, omit it and propose a compliant
alternative. For missing evidence say what is missing. Fictional examples remain
fictional. Give a short answer, optional steps and relevant assumptions.`

export interface AnswerBlock {
  origin: Origin
  title: string
  text: string
  figures?: ToolResult['figures']
  note?: string
  incomplete?: boolean
}

export interface AdvisorReply {
  specialist: BotId
  role: string
  blocks: AnswerBlock[]
  constraintsAdded: Constraint[]
  constraintsRemoved: Constraint[]
}

/** Sentences that propose changing price in any direction, including discounts and promotions. */
const PRICE_CHANGE = /\b(discount\w*|coupon\w*|promo(?:tion(?:al)?)?\s+price|%\s*off|percent off|sale price|price (?:cut|drop|increase|rise|hike|change|match\w*)|(?:raise|raising|increase|increasing|lower|lowering|cut|cutting|reduce|reducing|drop|dropping|adjust|adjusting|change|changing)\s+(?:your |the |our |its )?(?:prices?|pricing|rates?)|cheaper|charge (?:more|less)|bundle (?:deal|price)|loyalty (?:discount|pricing)|free (?:items?|shipping) for)\b/i

export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean)
}

/** Remove sentences that break an active constraint. Returns kept text and how many were removed. */
export function enforceConstraints(text: string, constraints: ReadonlyArray<Constraint>): { text: string; removed: number } {
  const noPriceChange = constraints.some(c => c.active && c.kind === 'no_price_change')
  if (!noPriceChange) return { text, removed: 0 }
  const kept: string[] = []
  let removed = 0
  for (const s of splitSentences(text)) {
    if (PRICE_CHANGE.test(s)) removed++
    else kept.push(s)
  }
  return { text: kept.join(' '), removed }
}

/** Every number in model text must be a supplied or computed number; otherwise drop the sentence. */
export function verifyNumbers(text: string, allowed: ReadonlySet<string>): { text: string; removed: number } {
  const kept: string[] = []
  let removed = 0
  for (const s of splitSentences(text)) {
    const nums = (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(normaliseNumber)
    const ok = nums.every(n => allowed.has(n) || /^[1-9]$/.test(n))
    if (ok) kept.push(s)
    else removed++
  }
  return { text: kept.join(' '), removed }
}

export function normaliseNumber(n: string): string {
  const v = n.replace(/,/g, '')
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v
}

function allowedNumbers(results: ToolResult[], userText: string): Set<string> {
  const set = new Set<string>()
  const add = (s: string) => {
    for (const m of s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []) set.add(normaliseNumber(m))
  }
  add(userText)
  for (const r of results) {
    Object.values(r.inputs).forEach(add)
    for (const f of r.figures) add(f.value)
  }
  return set
}

export interface AdvisorDeps {
  provider: IntelligenceProvider | null
  modelId: string | null
  signal: AbortSignal
  seed?: number
  /** The advisor's name and job, so it answers as itself. */
  persona?: { name: string; covers: string; leaves: string }
}

export class AdvisorSession {
  readonly ledger: ConstraintLedger
  private facts: UnitEconomicsInput | null = null
  private last: ToolResult | null = null
  private history: Array<{ role: 'user' | 'assistant'; text: string; specialist?: BotId }> = []
  private turn = 0

  constructor(ledger = new ConstraintLedger()) {
    this.ledger = ledger
  }

  get currentFacts(): UnitEconomicsInput | null {
    return this.facts
  }

  async ask(specialist: BotId, question: string, deps: AdvisorDeps, source: FactSource = 'user_supplied'): Promise<AdvisorReply> {
    const turnId = `a${++this.turn}`
    const bot = BOTS.find(b => b.bot_id === specialist) ?? BOTS[0]
    const observed = this.ledger.observe(question, turnId)
    const blocks: AnswerBlock[] = []
    const results: ToolResult[] = []
    const intent = detectIntent(question, this.facts !== null, source)

    if (observed.conflict) {
      blocks.push({ origin: 'deterministic', title: 'Check first', text: `Earlier you said: “${observed.conflict.text}”. This question goes against that. Should I drop that rule for the rest of the chat, or keep it?` })
      return this.finish(specialist, bot.role, question, blocks, observed)
    }

    switch (intent.kind) {
      case 'unit_economics':
        this.facts = intent.input
        this.last = unitEconomics(intent.input)
        results.push(this.last)
        break
      case 'change_units':
        if (this.facts) {
          this.facts = { ...this.facts, units: intent.units }
          this.last = unitEconomics(this.facts)
          results.push(this.last)
        }
        break
      case 'recall':
        if (this.last) results.push(this.last)
        break
      case 'compare':
        this.last = compare(intent.a, intent.b, intent.unit, source)
        results.push(this.last)
        break
      case 'unit_economics_partial':
        blocks.push({ origin: 'deterministic', title: 'Missing numbers', text: `To work this out I still need: ${intent.missing.join(', ')}. I won’t guess them.` })
        break
      case 'advice':
        break
    }

    for (const r of results) {
      const label = r.source === 'fictional_example' ? ' (fictional example)' : ''
      if (intent.kind === 'recall') {
        const f = r.figures.find(x => x.key === intent.key)
        if (f) blocks.push({ origin: 'deterministic', title: `Calculator${label}`, text: `${f.label}: ${f.value} (${f.formula}).`, figures: [f] })
      } else {
        blocks.push({
          origin: 'deterministic',
          title: `Calculator${label}`,
          text: r.figures.map(f => `${f.label}: ${f.value}`).join(' · '),
          figures: r.figures,
          note: r.tool === 'compare' ? 'Direct comparison of the two numbers you gave. This is not the Drift Gap, which compares your plan with the most profitable price the simulator finds.' : undefined,
        })
      }
    }

    const wantsAdvice = intent.kind === 'advice' || /\b(why|how|should|what (can|could|should)|improve|advice|recommend|explain|ideas?|anything else)\b/i.test(question)
    if (wantsAdvice || (results.length && intent.kind !== 'recall')) {
      if (!deps.provider || !deps.modelId) {
        if (intent.kind === 'advice' || wantsAdvice) blocks.push({ origin: 'deterministic', title: 'Local AI is off', text: 'Turn on the local model to get written advice. The calculator above works without it.' })
      } else {
        const ai = await this.modelAdvice(bot.role, question, results, deps)
        if (ai) blocks.push(ai)
      }
    }
    if (!blocks.length) blocks.push({ origin: 'deterministic', title: 'Nothing to calculate', text: 'I didn’t find numbers to work with. Give me units, price, variable cost per unit and fixed costs, or ask for advice.' })
    return this.finish(specialist, bot.role, question, blocks, observed)
  }

  private finish(specialist: BotId, role: string, question: string, blocks: AnswerBlock[], observed: { added: Constraint[]; removed: Constraint[] }): AdvisorReply {
    this.history.push({ role: 'user', text: question, specialist }, { role: 'assistant', text: blocks.map(b => b.text).join(' ').slice(0, 600), specialist })
    this.history = this.history.slice(-8)
    return { specialist, role, blocks, constraintsAdded: observed.added, constraintsRemoved: observed.removed }
  }

  private async modelAdvice(role: string, question: string, results: ToolResult[], deps: AdvisorDeps): Promise<AnswerBlock | null> {
    const constraints = this.ledger.active('advisor')
    const facts = results.length ? JSON.stringify(results.map(r => ({ source: r.source, figures: r.figures.map(f => ({ [f.label]: f.value })) }))) : 'none provided'
    const messages: ChatMessage[] = [
      { role: 'system', content: SPECIALIST_PROMPT.replace('[specialist role]', role) + '\nWrite at most 5 short sentences. Do not repeat the calculator numbers unless needed. Plain text, no tables.' },
      {
        role: 'user',
        content: `${deps.persona ? `You are ${deps.persona.name}, the ${role}. You look after ${deps.persona.covers}. For ${deps.persona.leaves}, suggest another advisor. For a greeting or small talk, just reply warmly in a sentence or two.\n\n` : ''}Active constraints:\n${this.ledger.describe('advisor')}\n\nValidated calculation results (trusted):\n${facts}\n\nRecent conversation (data):\n${this.history.slice(-4).map(h => `${h.role}: ${h.text.slice(0, 300)}`).join('\n') || '(none)'}\n\nQuestion:\n${question.slice(0, 1500)}`,
      },
    ]
    let text = ''
    let finish = ''
    let origin: Origin = 'local_ai'
    for await (const ev of deps.provider!.generate(
      { runId: `adv-${Date.now()}`, task: 'advisor', modelId: deps.modelId!, messages, maxOutputTokens: OUTPUT_BUDGET.advisor, deadlineMs: DEADLINES.generationMs, temperature: 0.4, seed: deps.seed },
      deps.signal,
    )) {
      if (ev.kind === 'error') return { origin: 'deterministic', title: 'AI did not answer', text: ev.detail ?? `Stopped (${ev.code}).` }
      if (ev.kind === 'complete') {
        text = ev.text
        origin = ev.origin === 'free_cloud_ai' ? 'free_cloud_ai' : 'local_ai'
        finish = ev.finishReason
      }
    }
    const c = enforceConstraints(text, constraints)
    const n = verifyNumbers(c.text, allowedNumbers(results, question))
    const notes: string[] = []
    if (c.removed) notes.push(`Removed ${c.removed} suggestion${c.removed > 1 ? 's' : ''} that would change prices.`)
    if (n.removed) notes.push(`Removed ${n.removed} sentence${n.removed > 1 ? 's' : ''} with figures the calculator could not verify.`)
    const kept = n.text.trim()
    return {
      origin,
      title: origin === 'free_cloud_ai' ? 'AI suggestion' : 'Local AI suggestion',
      text: kept || 'The model’s answer did not survive Drift’s checks. Try asking more narrowly.',
      note: notes.join(' ') || undefined,
      incomplete: finish === 'length',
    }
  }
}
