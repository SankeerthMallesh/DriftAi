import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ArrowRight, Palette } from 'lucide-react'
import { ADVISORS } from './advisors'
import BotAvatar, { useTeamLooks } from './BotAvatar'
import { tonesFor } from './botArt'
import { Words } from './motion/parts'
import type { Bot, BotId } from './types'

/** How tall each one stands in the line-up. */
const TALL: Record<BotId, number> = { finance_bot: 104, analyst_bot: 122, marketing_bot: 112, ops_bot: 128, risk_bot: 100, supply_chain_bot: 118, cx_bot: 108, cfo_bot: 134 }

/** The advisors standing together. Whoever you point out steps forward and tells their story. */
export default function Crew({ bots, first, onTalk, onCustomize }: { bots: Bot[]; first: BotId; onTalk: (id: BotId) => void; onCustomize: (id: BotId) => void }) {
  const { nameOf, looks } = useTeamLooks(), [id, setId] = useState<BotId>(first), uid = useId(), row = useRef<HTMLDivElement>(null)
  const bot = bots.find(b => b.bot_id === id) ?? bots[0], me = ADVISORS[bot.bot_id], name = nameOf(bot.bot_id)
  function keys(e: KeyboardEvent) {
    const at = bots.findIndex(b => b.bot_id === id), to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: bots.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const next = (to + bots.length) % bots.length
    setId(bots[next].bot_id)
    row.current?.querySelectorAll('button')[next]?.focus()
  }
  return <section id="advisors" className="home-section home-crew" tabIndex={-1} aria-labelledby={uid + 'h'} style={{ '--own': tonesFor(bot.bot_id, looks[bot.bot_id]?.hue ?? null)[1] } as CSSProperties}>
    <div className="crew-top"><h2 id={uid + 'h'}><Words>Meet the advisors.</Words></h2><p>You don’t have to choose one. Ask your question, and whoever knows it best answers.</p></div>
    <div className="crew-row" role="tablist" aria-label="Advisors" ref={row} onKeyDown={keys}>
      {bots.map(b => <button key={b.bot_id} type="button" role="tab" id={uid + b.bot_id} aria-selected={b.bot_id === bot.bot_id} aria-controls={uid + 'p'} tabIndex={b.bot_id === bot.bot_id ? 0 : -1} style={{ '--tall': TALL[b.bot_id] + 'px' } as CSSProperties} onClick={() => setId(b.bot_id)}>
        <BotAvatar bot={b} size={TALL[b.bot_id]} /><span>{nameOf(b.bot_id)}</span>
      </button>)}
    </div>
    <div className="crew-story" role="tabpanel" id={uid + 'p'} aria-labelledby={uid + bot.bot_id} key={bot.bot_id}>
      <div><h3>{name}</h3><p>{bot.bot_id === 'cfo_bot' ? 'General advisor' : bot.role}</p>
        <button type="button" aria-haspopup="dialog" onClick={() => onCustomize(bot.bot_id)}><Palette size={16} aria-hidden /> Change {name}’s look</button></div>
      <div><blockquote>{me.story}</blockquote>
        <button type="button" className="crew-ask" aria-haspopup="dialog" aria-label={`Talk to ${name}`} onClick={() => onTalk(bot.bot_id)}><span>Knows about {me.covers}</span><ArrowRight size={18} aria-hidden /></button></div>
    </div>
  </section>
}
