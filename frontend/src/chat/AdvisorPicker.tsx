import { Check, ChevronDown, Shuffle } from 'lucide-react'
import BotAvatar from '../BotAvatar.tsx'
import Menu from '../Menu.tsx'
import type { Bot, BotId } from '../types.ts'

/** Who answers next. Changing it keeps the same chat. */
export default function AdvisorPicker({ bots, target, onTarget }: { bots: Bot[]; target: BotId | 'auto'; onTarget: (t: BotId | 'auto') => void }) {
  const now = bots.find(b => b.bot_id === target)
  return (
    <Menu label={`Advisor: ${now?.role ?? 'Whole team'}. Change`} className="dtop-pick" button={<>{now && <BotAvatar bot={now} size={28} />}<span>{now?.role ?? 'Whole team'}</span><ChevronDown size={16} aria-hidden /></>}>
      {close => <>
        <button type="button" aria-pressed={target === 'auto'} onClick={() => { onTarget('auto'); close() }}><i><Shuffle size={18} aria-hidden /></i><span>Whole team<small>Drift picks the best advisor each time</small></span>{target === 'auto' && <Check size={16} aria-hidden />}</button>
        {bots.map(b => <button key={b.bot_id} type="button" aria-pressed={target === b.bot_id} onClick={() => { onTarget(b.bot_id); close() }}><i><BotAvatar bot={b} size={30} /></i><span>{b.role}</span>{target === b.bot_id && <Check size={16} aria-hidden />}</button>)}
      </>}
    </Menu>
  )
}
