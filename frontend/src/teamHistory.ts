import { BOTS } from './fallbackBots.ts'
import { lastBasis } from './supplied.ts'
import type { NotesReply } from './notes.ts'
import type { BotId, ChatReply } from './types.ts'

export type Recipient = BotId | 'auto'
export interface ReplyBasis { plan: string; price: number; dailyProfit: number; demand: number }
export type BusinessReply = ChatReply & { destination?: 'website' }
export type Entry = { id: number } & (
  | { from: 'owner'; text: string; resolvedQuestion?: string }
  | { from: 'bot'; reply: BusinessReply; basis?: ReplyBasis }
  | { from: 'notes'; reply: NotesReply }
)
export interface ArchivedChat { target: Recipient; lines: Entry[] }

const key = (scope: string) => 'drift-team-chat:' + scope
const MAX_LINES = 80

function lines(value: unknown): Entry[] {
  if (!Array.isArray(value)) return []
  return value.slice(-MAX_LINES).filter((e: Entry) => {
    if (!e || !Number.isSafeInteger(e.id)) return false
    if (e.from === 'owner') return typeof e.text === 'string' && (e.resolvedQuestion === undefined || typeof e.resolvedQuestion === 'string')
    if (e.from === 'notes') return typeof e.reply?.text === 'string' && Array.isArray(e.reply.refs) &&
      e.reply.refs.every(ref => typeof ref?.id === 'string' && typeof ref.title === 'string')
    if (e.from !== 'bot') return false
    if (e.basis && (typeof e.basis.plan !== 'string' || !Number.isFinite(e.basis.price) || !Number.isFinite(e.basis.dailyProfit) || !Number.isFinite(e.basis.demand))) return false
    const r = e.reply
    return typeof r?.reply === 'string' && typeof r.role === 'string' && BOTS.some(b => b.bot_id === r.bot_id) &&
      (!r.providerName || typeof r.providerName === 'string') && Array.isArray(r.quick_actions) &&
      r.quick_actions.every(a => typeof a?.label === 'string' && a.suggested_inputs && typeof a.suggested_inputs === 'object')
  })
}

export function loadTeamHistory(scope: string): Entry[] {
  try { return lines(JSON.parse(localStorage.getItem(key(scope)) ?? '[]')) }
  catch { return [] }
}

export function saveTeamHistory(scope: string, log: Entry[]): boolean {
  try {
    localStorage.setItem(key(scope), JSON.stringify(log.slice(-MAX_LINES)))
    return true
  } catch { return false }
}

// Older private threads are available for reading only. Never mix them into the new context.
export function loadArchives(scope: string): ArchivedChat[] {
  try {
    const old = JSON.parse(localStorage.getItem('drift-threads:' + scope) ?? '{}')
    const targets: Recipient[] = ['auto', ...BOTS.map(b => b.bot_id)]
    return targets.map(target => ({ target, lines: lines(old?.[target]) })).filter(chat => chat.lines.length)
  } catch { return [] }
}

export function appendTurn(log: Entry[], owner: Extract<Entry, { from: 'owner' }>, answer: Exclude<Entry, { from: 'owner' }>): Entry[] {
  return [...log.slice(2 - MAX_LINES), owner, answer]
}

// A notes recipe is visible in the conversation but supplies no advisory facts or instructions.
export function previousTurn(log: Entry[]) {
  for (let i = log.length - 1; i > 0; i--) {
    const answer = log[i], owner = log[i - 1]
    if (answer.from === 'bot' && owner.from === 'owner') {
      return { previousQuestion: owner.resolvedQuestion ?? owner.text, previousBot: answer.reply.bot_id, evidence: lastBasis(answer.reply) }
    }
  }
  return { previousQuestion: undefined, previousBot: undefined, evidence: lastBasis() }
}
