import { useEffect, useId, useMemo, useRef, useSyncExternalStore } from 'react'
import { useAuth } from './auth'
import type { Bot, BotId } from './types'
import { botSvg, EYES, EYEWEAR, HATS, NECKWEAR, SHAPES, TEXTURES } from './botArt.ts'
import type { Parts } from './botArt.ts'
import { ADVISORS, cleanName } from './advisors.ts'
import { follow } from './botLook.ts'
import './bot-avatar.css'

// The drawing is tied to the specialist. A saved appearance can never change the identity or routing.
const team = ['finance_bot','analyst_bot','marketing_bot','ops_bot','risk_bot','supply_chain_bot','cx_bot','cfo_bot'] as const satisfies readonly BotId[]
export const ornaments = ['none','star','bow','crown'] as const
export type Ornament = typeof ornaments[number]
/** A saved look. Anything left out stays as the advisor was drawn. */
export interface AvatarSettings extends Partial<Parts> { hue:number | null; accessory:Ornament; name?:string }
export type TeamLooks = Partial<Record<BotId,AvatarSettings>>
export const original: AvatarSettings = { hue:null, accessory:'none' }
const CHANGE = 'drift-team-looks-change'
function subscribe(update:()=>void) {
  window.addEventListener(CHANGE,update)
  window.addEventListener('storage',update)
  return () => {
    window.removeEventListener(CHANGE,update)
    window.removeEventListener('storage',update)
  }
}
const isHue=(v:unknown):v is number => Number.isInteger(v) && (v as number)>=0 && (v as number)<=359
const LISTS={shape:SHAPES,texture:TEXTURES,eyes:EYES,eyewear:EYEWEAR,hat:HATS,neck:NECKWEAR} as const
/** Only values from Drift's own lists get through, so a saved look can never carry markup. */
function readLook(item:Record<string,unknown>):AvatarSettings {
  const look:Record<string,unknown>={hue:isHue(item.hue)?item.hue:null,accessory:ornaments.includes(item.accessory as Ornament)?item.accessory:'none'}
  for(const [key,list] of Object.entries(LISTS))if((list as readonly unknown[]).includes(item[key]))look[key]=item[key]
  if(isHue(item.trim))look.trim=item.trim
  const name=cleanName(item.name)
  if(name)look.name=name
  return look as unknown as AvatarSettings
}
function decode(data:string|null):TeamLooks {
  const looks:TeamLooks = {}
  if (!data) return looks
  try {
    const values = JSON.parse(data)
    for (const id of team) {
      const item = values?.[id]
      if (!item) continue
      looks[id] = readLook(item)
    }
  } catch { /* Malformed style data must never prevent a conversation. */ }
  return looks
}

export function useTeamLooks() {
  const {user} = useAuth()
  const account = user?.verified && user.provider === 'google' ? user.sub : ''
  const key='drift-team-looks:v1:'+(account ? 'google:'+account : 'sample')
  function get(){
    try {return localStorage.getItem(key)}
    catch {return null}
  }
  const value=useSyncExternalStore(subscribe,get)
  const looks=useMemo(()=>decode(value),[value])
  function apply(changes:TeamLooks) {
    // Save only the edited characters. Other tabs may have changed the rest of the team.
    const merged={...decode(get()),...changes}
    localStorage.setItem(key,JSON.stringify(merged))
    window.dispatchEvent(new Event(CHANGE))
  }
  const nameOf=(id:BotId)=>looks[id]?.name ?? ADVISORS[id].name
  return {looks,apply,nameOf,sample:!account}
}

export function Pin({kind}:{kind:Ornament}) {
  return <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
    {kind==='star' && <>
      <path d="M16 2 20 11 30 12 22 19 24 29 16 24 8 29 10 19 2 12 12 11Z" fill="#ffbb3c" stroke="#ffefa8"/>
      <path d="M16 4 16 16 4 13 12 12Z" fill="#ffea8a"/>
      <path d="M16 16 24 27 21 19 29 13Z" fill="#ee8c20"/>
    </>}
    {kind==='crown' && <>
      <path d="M3 9 10 14 16 4 22 14 29 9 26 25H6Z" fill="#ffc355" stroke="#fff0ac"/>
      <path d="M7 21H25" stroke="#d77a25"/>
      <path d="M16 12 19 15 16 18 13 15Z" fill="#ce4d66"/>
      {[3,16,29].map(x=><circle key={x} cx={x} cy={x===16?4:9} r="2.5" fill="#ffec98"/>)}
    </>}
    {kind==='bow' && <>
      <path d="M16 16 Q1 -2 2 15 Q0 30 16 19 Q32 30 30 15 Q31 -2 16 16Z" fill="#ef5c87" stroke="#ffbfd2"/>
      <path d="M10 14 16 17 23 14" stroke="#bc385e"/>
      <rect x="12" y="12" width="8" height="9" rx="3" fill="#ffafbd"/>
    </>}
    {kind==='none' && <g stroke="currentColor"><circle cx="16" cy="16" r="11"/><path d="M9 9 23 23"/></g>}
  </svg>
}

/** One advisor. `state="thinking"` makes it look up and sway while an answer is on its way. */
export default function BotAvatar({bot,size=16,settings,state}:{bot:Bot;size?:number;settings?:AvatarSettings;state?:'thinking'}) {
  const {looks}=useTeamLooks()
  const {hue,accessory,name:_name,...parts}=settings ?? looks[bot.bot_id] ?? original
  const partsKey=JSON.stringify(parts)
  const uid=useId()
  const art=useMemo(()=>({__html:botSvg(bot.bot_id,uid,hue,JSON.parse(partsKey))}),[bot.bot_id,uid,hue,partsKey])
  const frame=useRef<HTMLSpanElement>(null)
  useEffect(()=>frame.current ? follow(frame.current) : undefined,[])
  return <span ref={frame} aria-hidden="true" className="drift-avatar drift-photo" data-specialist={bot.bot_id} data-state={state} data-roomy={size>=64?'':undefined} style={{width:size,height:size}}>
    <span className="portrait-art" dangerouslySetInnerHTML={art}/>
    {accessory!=='none' && <span className={'drift-accessory pin-'+accessory}><Pin kind={accessory}/></span>}
  </span>
}
