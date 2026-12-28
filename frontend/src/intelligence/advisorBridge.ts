/** Use only a model already loaded on this device. Website cloud consent never enables team chat. */
import { ADVISORS } from '../advisors.ts'
import type { BotId } from '../types.ts'
import { AdvisorSession } from './advisors/session.ts'
import { localProvider } from './shared.ts'

export function ready() { return !!localProvider().readyModelId }
export function onReady(fn: () => void) { return localProvider().subscribe(fn) }

export function createTeamSession() {
  const session = new AdvisorSession()
  return async (id: BotId, name: string, question: string, signal: AbortSignal) => {
    const provider = localProvider()
    if (!provider.readyModelId || signal.aborted) return
    const { covers, leaves } = ADVISORS[id]
    const result = await session.ask(id, question, {
      provider, modelId: provider.readyModelId, signal, persona: { name, covers, leaves },
    })
    const answer = result.blocks.find(b => b.origin === 'local_ai' && !b.incomplete)
    if (!answer || signal.aborted) return
    // Advice only. The model cannot execute actions or confirm delivery.
    if (/\b(sent|scheduled|emailed|published|posted|booked|refunded|ordered|connected (?:to|your)|accessed|delivered|inbox|i(?:’|')?ll (send|post|publish|schedule))\b/i.test(answer.text)) return
    return answer.text
  }
}
