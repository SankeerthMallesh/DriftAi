import {useEffect, useRef, type ReactNode} from 'react'
import {MessagesSquare, LayoutTemplate, UsersRound} from 'lucide-react'
import BotAvatar, {useTeamLooks} from './BotAvatar'
import type {Bot} from './types'
import type {ChatTarget} from './intelligence/chat/contract.ts'

type Props = {
  bots: Bot[]
  current: ChatTarget | 'website'
  website: () => void
  business: (id: ChatTarget) => void
  locked?: boolean
  /** Shown above the list of places. */
  top?: ReactNode
  /** Shown between the places and the advisors, such as past chats. */
  children?: ReactNode
}

export default function WorkspaceRail({bots, current, website, business, locked, top, children}: Props) {
  const {nameOf}=useTeamLooks()
  const rail=useRef<HTMLElement>(null)
  useEffect(()=>{
    const el=rail.current
    if(!el)return
    const selected=el.querySelector('button[aria-pressed=true]')
    selected?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[current])
  return <nav ref={rail} className="workspace-rail" aria-label="Choose a conversation or advisor"
    onKeyDown={event=>{
      if(event.altKey||event.metaKey||event.ctrlKey)return
      const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
      const index=buttons.indexOf(event.target as HTMLButtonElement)
      if(index<0)return
      const k=event.key
      const next=k==='Home'?0:k==='End'?buttons.length-1:
        k==='ArrowDown'||k==='ArrowRight'?(index+1)%buttons.length:
        k==='ArrowUp'||k==='ArrowLeft'?(index+buttons.length-1)%buttons.length:-1
      if(next<0)return
      event.preventDefault()
      buttons[next].focus()
    }}>
    {top}
    <span className="rail-heading">Chats</span>
    <button type="button" data-recipient="website" aria-pressed={current==='website'} disabled={locked} onClick={website}>
      <span className="rail-icon"><LayoutTemplate size={19} aria-hidden/></span>
      <span>Website Builder<small>A chat of its own</small></span>
    </button>
    <button type="button" data-recipient="auto" aria-label="Free chat · The right advisor answers" aria-pressed={current==='auto'} disabled={locked} onClick={()=>business('auto')}>
      <span className="rail-icon"><MessagesSquare size={18} aria-hidden/></span>
      <span>Free chat<small>The right advisor answers</small></span>
    </button>
    <button type="button" data-recipient="team" aria-label="Team · All advisors, one answer" aria-pressed={current==='team'} disabled={locked} onClick={()=>business('team')}>
      <span className="rail-icon"><UsersRound size={18} aria-hidden/></span>
      <span>Team<small>One answer, every side</small></span>
    </button>
    {children}
    <span className="rail-heading">Advisors</span>
    {bots.map(bot=>{
      const id=bot.bot_id
      const name=nameOf(id)
      const role=id==='cfo_bot'?'General advisor':bot.role
      return <button type="button" key={id} data-recipient={id} aria-pressed={current===id}
        aria-label={name+' · '+role} title={name+' · '+role}
        disabled={locked} onClick={()=>business(id)}>
        <BotAvatar bot={bot} size={34}/>
        <span>{name}<small>{role}</small></span>
      </button>
    })}
  </nav>
}
