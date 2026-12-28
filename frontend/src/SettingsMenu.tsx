import { useEffect, useId, useRef, useState } from 'react'
import { Moon, Plug, Settings, Sun } from 'lucide-react'
import BotAvatar, { useTeamLooks, type TeamLooks } from './BotAvatar'
import { left } from './leaving.ts'
import { originals, shuffled } from './lookTools.ts'
import type { Bot, BotId } from './types'
import './settings-menu.css'

interface Props {
  light: boolean
  onToggleTheme: () => void
  /** The characters, and the editor for one of them. */
  bots?: Bot[]
  onCustomize?: (id: BotId) => void
  /** Opens Connections and the business profile. */
  onConnections?: () => void
  /** The sign-in page's moving background, when the device allows motion. */
  motion?: { on: boolean; set: (on: boolean) => void }
}

/** The gear in the header. Every row changes something that already works. */
export default function SettingsMenu({ light, onToggleTheme, bots, onCustomize, onConnections, motion }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
    const outside = (e: Event) => { if (e.type === 'pointerdown' ? !box.current?.contains(e.target as Node) : left(e.target, box.current)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside) }
  }, [open])
  return (
    <div className="settings-menu" ref={box} onKeyDown={e => {
      if (e.key !== 'Escape' || !open) return
      e.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }}>
      <button type="button" ref={trigger} className="home-icon settings-trigger" aria-label="Settings" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(v => !v)}>
        <Settings size={18} aria-hidden />
      </button>
      {open && <div className="settings-panel" id={id} role="group" aria-label="Settings">
        <fieldset>
          <legend>Display</legend>
          <div className="settings-choice">
            {([['Light', true, Sun], ['Dark', false, Moon]] as const).map(([name, value, Icon]) => <label key={name}>
              <input type="radio" name={id + 'display'} checked={light === value} onChange={() => { if (light !== value) onToggleTheme() }} />
              <span><Icon size={16} aria-hidden /> {name}</span>
            </label>)}
          </div>
        </fieldset>
        {motion && <label className="settings-row">Moving background
          <input type="checkbox" role="switch" checked={motion.on} onChange={e => motion.set(e.currentTarget.checked)} />
        </label>}
        {bots && onCustomize && <Characters bots={bots} edit={which => { setOpen(false); trigger.current?.focus(); onCustomize(which) }} />}
        {onConnections && <button type="button" className="settings-row" onClick={() => { setOpen(false); onConnections() }}>
          Connections and profile <Plug size={16} aria-hidden />
        </button>}
      </div>}
    </div>
  )
}

/** Three ways to change the characters: open one, shuffle them all, or go back to how they were drawn. */
function Characters({ bots, edit }: { bots: Bot[]; edit: (id: BotId) => void }) {
  const { looks, apply, nameOf } = useTeamLooks()
  const [before, setBefore] = useState<TeamLooks | null>(null)
  const [said, setSaid] = useState('')
  const ids = bots.map(b => b.bot_id)
  function change(next: TeamLooks, words: string, undo: TeamLooks | null) {
    try { apply(next); setBefore(undo); setSaid(words) }
    catch { setSaid('Couldn’t save. Allow browser storage and try again.') }
  }
  // An undo has to put back characters that had no saved look too.
  const now = (): TeamLooks => ({ ...originals(ids, {}), ...looks })
  return <fieldset className="settings-crew">
    <legend>Characters</legend>
    <div className="settings-faces">{bots.map(b => <button key={b.bot_id} type="button" aria-haspopup="dialog" aria-label={`Change ${nameOf(b.bot_id)}`} title={`Change ${nameOf(b.bot_id)}`} onClick={() => edit(b.bot_id)}><BotAvatar bot={b} size={42} /></button>)}</div>
    <div className="settings-pair">
      <button type="button" onClick={() => change(shuffled(ids, looks), 'New looks for everyone.', now())}>Shuffle looks</button>
      <button type="button" onClick={() => change(originals(ids, looks), 'Back to the original looks.', now())}>Original looks</button>
    </div>
    <p role="status">{said || 'Pick one to change its name, color or outfit.'}{before && <button type="button" onClick={() => change(before, 'Undone.', null)}>Undo</button>}</p>
  </fieldset>
}
