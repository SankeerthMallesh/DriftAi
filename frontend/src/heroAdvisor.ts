import type { Bot, BotId } from './types.ts'

const key = 'drift-hero-advisor'
let memory: BotId | undefined

// A landing-page decoration only. This never reads or changes chat recipients.
export function pickAdvisor(bots: readonly Bot[], previous?: string | null, random = Math.random): Bot {
  const choices = bots.length > 1 ? bots.filter(bot => bot.bot_id !== previous) : bots
  return choices[Math.floor(random() * choices.length)]
}

export function heroAdvisor(bots: readonly Bot[]) {
  let previous: string | null | undefined = memory
  try { previous = window.localStorage.getItem(key) ?? previous }
  catch { try { previous = window.sessionStorage.getItem(key) ?? previous } catch { /* memory only */ } }
  return pickAdvisor(bots, previous)
}

// Persist only the committed render, not React's development-mode trial render.
export function rememberAdvisor(id: BotId) {
  memory = id
  try { window.localStorage.setItem(key, id) }
  catch { try { window.sessionStorage.setItem(key, id) } catch { /* still usable without storage */ } }
}
