/**
 * Who answers in the one shared business chat.
 *
 *   'auto'      the specialist whose subject the message is about; a follow-up with no subject of its
 *               own stays with whoever answered last; anything general goes to the team assistant
 *   'team'      the general team assistant
 *   a bot id    exactly that specialist, always
 *
 * Rule-based on purpose, so choosing never costs credits. It reuses the board's own `route`, so the
 * AI chat and the rule-based chat send the same question to the same specialist.
 */
import { route as routeByTopic } from '../../../src/fallbackBots.ts'
import { ADVISORS } from './advisors.js'

export const TEAM = 'team'
export const isAdvisor = id => typeof id === 'string' && Object.hasOwn(ADVISORS, id)
export const isChoice = id => id === 'auto' || id === TEAM || isAdvisor(id)

// `route` answers 'cfo_bot' both for real Virtual CFO topics and when nothing matched. These are the
// CFO keywords from src/fallbackBots.ts, used to tell the two apart (a test checks they still match).
const CFO_TOPIC = /\b(?:overall|everything|verdict|decide|decision|should i|what (?:should|do) i do|priorit\w*|strategy|big picture|summary|board|first)\b/i

/** Returns { advisor, why } where why is 'you', 'topic', 'follow_up' or 'general'. */
export function chooseAdvisor(choice, text, previous = null) {
  if (choice !== 'auto') return { advisor: choice, why: 'you' }
  // The same rule as the page's own router (src/businessChat.ts).
  if (/\bbreak[ -]?even\b/i.test(text)) return { advisor: 'risk_bot', why: 'topic' }
  const topic = routeByTopic(text)
  if (topic !== 'cfo_bot' || CFO_TOPIC.test(text)) return { advisor: topic, why: 'topic' }
  if (previous === TEAM || isAdvisor(previous)) return { advisor: previous, why: 'follow_up' }
  return { advisor: TEAM, why: 'general' }
}
