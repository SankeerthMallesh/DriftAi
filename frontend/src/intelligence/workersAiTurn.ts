/**
 * The website chat's use of Drift's four-model AI (/api/intelligence/ai): which model the person
 * picked, what each message may cost, and what it did cost. Kept apart from the screens so it can be
 * tested without a browser.
 *
 * Rules it keeps: a message is sent only after the person turned this on having seen where it goes
 * and the most it can cost; a failed answer is never retried and never swapped for another engine;
 * what was charged is reported from the server's own numbers, and nothing is claimed when the
 * server didn't say.
 */
import type { FailureCode, IntelligenceProvider } from './contracts.ts'
import { type Credits, licenceCredit, WorkersAiProvider } from './workersAi.ts'

export interface WorkersChoice {
  /** 'auto' or a model id from the status route. */
  model: string
  /** What the picker called it, e.g. "Auto" or "Spark". */
  label: string
  /** The most one message may cost: the top of the range that was on screen. */
  maxCredits: number
}

type Spend = Partial<Credits> & { price?: number; charged?: number }

let choice: WorkersChoice | null = null
let balance: { remaining: number; grant: number } | null = null
let answeredBy: string | null = null
const listeners = new Set<() => void>()
const tell = () => {
  for (const fn of listeners) fn()
}

/** Turn the four-model AI on with this choice, or off with null. */
export function setWorkersAiOn(next: WorkersChoice | null, credits?: Credits | null) {
  choice = next && Number.isInteger(next.maxCredits) && next.maxCredits > 0 ? { ...next } : null
  answeredBy = null
  balance = choice && credits ? { remaining: credits.remaining, grant: credits.grant } : null
  tell()
}

export function workersAiOn(): WorkersChoice | null {
  return choice
}

export function onWorkersAiChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const credit = (n: number) => `${n} trial credit${n === 1 ? '' : 's'}`

/** Short status for under the message box: the choice, where it runs, what is left. */
export function workersAiLine(): string {
  if (!choice) return ''
  // Auto picks per message, so the last model is shown as the last one, not as the next one.
  const who = choice.model === 'auto' ? (answeredBy ? `Auto (last answer: ${answeredBy})` : 'Auto model') : choice.label
  const owed = licenceCredit(choice.model)
  return `${who} on Cloudflare${balance ? ` · ${balance.remaining} of ${credit(balance.grant)} left` : ''}${owed && ` · ${owed}`}`
}

/** The name to put on a website version made this way: the model that wrote it. */
export function workersAiEngine(): string {
  return `Drift AI · ${answeredBy ?? choice?.label ?? 'Cloudflare'}`
}

/** What the next message uses, for the label by the send button. Empty when off. */
export function workersAiName(): string {
  return choice ? `Drift AI · ${choice.label}` : ''
}

export interface WorkersTurn {
  provider: IntelligenceProvider
  modelId: string
  /** What to add after Drift's reply: what this message used. Empty when the server didn't say. */
  note(): string
  /** Call with the failure code when the turn failed. Switches this AI off when it can't go on. */
  failed(code: FailureCode | 'conflict' | 'rejected'): void
}

/**
 * One message. The provider covers that message's model calls: the draft and, when Drift's checks
 * reject it, the one free correction. Returns null when the AI is off.
 */
export function workersTurn(fetchImpl?: typeof fetch): WorkersTurn | null {
  const c = choice
  if (!c) return null
  let charged = 0
  let sawCharge = false
  let sawBalance = false
  // A paid request went unanswered: the server may still finish it and charge, so the total and
  // the count for this message are no longer known.
  let unknown = false
  let switched: string | null = null
  const provider = new WorkersAiProvider({
    approved: true,
    maxCredits: c.maxCredits,
    model: c.model,
    difficulty: 'auto',
    onCredits(s: Spend) {
      if (typeof s.charged === 'number' && s.charged >= 0) {
        sawCharge = true
        charged += s.charged
      }
      if (typeof s.remaining === 'number' && typeof s.grant === 'number') {
        sawBalance = true
        balance = { remaining: s.remaining, grant: s.grant }
      } else if (typeof s.charged === 'number' && s.charged > 0) {
        // Credits were used but the server couldn't say what is left: don't keep showing an old count.
        sawBalance = false
        balance = null
      }
    },
    onModel(label, from) {
      answeredBy = label
      // About the answer that is kept: a later call of the same message replaces an earlier notice.
      switched = from ? `${from} wasn’t available, so ${label} answered.` : null
    },
    onUnanswered(free) {
      if (free) return
      unknown = true
      sawBalance = false
      if (balance) {
        balance = null
        tell()
      }
    },
  }, fetchImpl)
  return {
    provider,
    modelId: c.model,
    note() {
      tell()
      const left = !unknown && sawBalance && balance ? ` ${balance.remaining} of ${balance.grant} left.` : ''
      const used = charged > 0 ? `Used ${unknown ? 'at least ' : ''}${credit(charged)}.${left}` : sawCharge && !unknown ? 'No trial credits were used.' : ''
      return [switched, used].filter(Boolean).join(' ')
    },
    failed(code) {
      // Out of credits, signed out, or the price moved: the person has to choose again.
      if (code === 'quota' || code === 'blocked' || code === 'not_configured') setWorkersAiOn(null)
    },
  }
}
