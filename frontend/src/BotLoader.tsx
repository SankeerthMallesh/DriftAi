import { useEffect, useState } from 'react'
import BotAvatar from './BotAvatar'
import { BOTS } from './fallbackBots'
import type { BotId } from './types'
import './bot-loader.css'

const botOf = (id: BotId) => BOTS.find(b => b.bot_id === id)!
const CREW: [BotId, BotId, BotId] = ['supply_chain_bot', 'marketing_bot', 'finance_bot']

/** Real seconds since this appeared. They say how long the wait has been, never how much is left. */
function useSeconds() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const began = Date.now(), timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return seconds
}
function Line({ label, note }: { label: string; note?: string }) {
  const seconds = useSeconds()
  return <span className="bl-line"><span role="status">{label}</span>{seconds >= 5 && <time aria-hidden="true">{seconds}s</time>}{note && seconds >= 4 && <small>{note}</small>}</span>
}

/** Three of the visitor's own characters racing. The one in front keeps looking back and slows down for the others. */
export function BotRace({ label, note, crew = CREW, small }: { label: string; note?: string; crew?: [BotId, BotId, BotId]; small?: boolean }) {
  return <div className="bl bl-race" data-small={small || undefined}>
    <span className="bl-track" aria-hidden="true">{crew.map((id, i) => <span key={id} className="bl-lane" data-place={i}><span className="bl-step"><BotAvatar bot={botOf(id)} size={small ? 26 : 38} /></span></span>)}</span>
    <Line label={label} note={note} />
  </div>
}

/** For website building only: the characters put a page together. A picture of the work, not a measure of it. */
export function BotBuilders({ label, note, crew = CREW }: { label: string; note?: string; crew?: [BotId, BotId, BotId] }) {
  return <div className="bl bl-build">
    <span className="bl-site" aria-hidden="true">
      <span className="bl-page"><i data-b="bar" /><i data-b="head" /><i data-b="text" /><i data-b="one" /><i data-b="two" /><i data-b="three" /></span>
      <span className="bl-carry"><i /><span className="bl-step"><BotAvatar bot={botOf(crew[0])} size={34} /></span></span>
      <span className="bl-fix"><BotAvatar bot={botOf(crew[1])} size={30} /></span>
      <span className="bl-watch"><BotAvatar bot={botOf(crew[2])} size={34} /></span>
    </span>
    <Line label={label} note={note} />
  </div>
}
