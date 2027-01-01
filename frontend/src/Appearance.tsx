import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Palette, RotateCcw, Shuffle, X } from 'lucide-react'
import type { Bot, BotId } from './types'
import { SHORT_ROLE } from './ui'
import { DEFAULT_PARTS, EYES, EYEWEAR, HATS, NECKWEAR, SHAPES, TEXTURES } from './botArt'
import type { Parts } from './botArt'
import { ADVISORS, cleanName } from './advisors'
import BotAvatar, { Pin, original, ornaments, useTeamLooks } from './BotAvatar'
import type { AvatarSettings, TeamLooks } from './BotAvatar'
import { randomLook } from './lookTools.ts'
import './appearance.css'

const colors = [
  ['Original',null],['Cyan',193],['Yellow',49],['Purple',289],['Orange',16],['Lime',75],['Pink',338],['Blue',220]
] as const
const trims = [['Black',null],['Navy',222],['Wine',345],['Forest',150],['Brown',24],['Plum',290]] as const
const TABS = ['Color','Body','Face','Extras'] as const
const OPTIONS: Record<'Body'|'Face'|'Extras', readonly (readonly [keyof Parts, string, readonly string[]])[]> = {
  Body: [['shape','Shape',SHAPES],['texture','Texture',TEXTURES]],
  Face: [['eyes','Eyes',EYES],['eyewear','Glasses',EYEWEAR]],
  Extras: [['hat','Hat',HATS],['neck','Across the chest',NECKWEAR]],
}
const say=(v:string)=>(v[0].toUpperCase()+v.slice(1)).replace('-',' ')
// Dark glasses hide the eyes, so choosing eyes takes them off.
const choice=(key:keyof Parts,v:string,eyewear:Parts['eyewear']):Partial<AvatarSettings>=>({[key]:v,...(key==='eyes'&&(eyewear.endsWith('shades')||eyewear==='sunglasses')?{eyewear:'none'}:{})})
const pinNames = {none:'None',star:'Star',bow:'Bow',crown:'Crown'}

export function TeamStudio({bots,start,onClose}:{bots:Bot[];start?:BotId;onClose:()=>void}) {
  const {looks,apply,sample}=useTeamLooks()
  const [id,setId]=useState<BotId>(start ?? bots[0].bot_id)
  const [tab,setTab]=useState<typeof TABS[number]>('Color')
  const [edits,setEdits]=useState<TeamLooks>({})
  const [failed,setFailed]=useState(false)
  const title=useId()
  const dialog=useRef<HTMLDialogElement>(null)
  const bot=bots.find(b=>b.bot_id===id) ?? bots[0]
  const current=edits[bot.bot_id] ?? looks[bot.bot_id] ?? original
  const hue=current.hue
  const colorName=colors.find(([,value])=>value===hue)?.[0] ?? (hue+'°')
  const parts:Parts={...DEFAULT_PARTS[bot.bot_id],...current}
  const nameFor=(b:BotId)=>(edits[b] ?? looks[b])?.name || ADVISORS[b].name
  const changed=Object.keys(edits).length>0

  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  function update(partial:Partial<AvatarSettings>) {
    setEdits({...edits,[bot.bot_id]:{...current,...partial}})
    setFailed(false)
  }
  function save(){
    const clean=Object.fromEntries(Object.entries(edits).map(([key,look])=>[key,{...look,name:cleanName(look.name)||undefined}]))
    try { apply(clean); dialog.current?.close() }
    catch { setFailed(true) }
  }

  return createPortal(
    <dialog className="team-studio" ref={dialog} aria-labelledby={title}
      onClose={e=>{if(!e.currentTarget.open)onClose()}}>
      <div className="studio-heading">
        <h2 id={title}>Customize team</h2>
        <button className="studio-close" type="button" aria-label="Close without saving" onClick={()=>dialog.current?.close()}><X size={20}/></button>
      </div>
      <div className="studio-content">
        {bots.length>1 && <div className="studio-roster" role="group" aria-label="Choose a character">
          {bots.map(member=><button key={member.bot_id} type="button" aria-pressed={member.bot_id===bot.bot_id}
            aria-label={'Edit '+nameFor(member.bot_id)+', '+SHORT_ROLE[member.bot_id]} onClick={()=>setId(member.bot_id)}>
            <BotAvatar bot={member} size={38} settings={edits[member.bot_id]}/>
            <span>{nameFor(member.bot_id)}</span>
          </button>)}
        </div>}
        <div className="studio-split">
          <div className="studio-stage">
            <BotAvatar bot={bot} size={144} settings={current}/>
            <div aria-live="polite">
              <h3>{nameFor(bot.bot_id)}</h3>
              <p>{bot.role}. {ADVISORS[bot.bot_id].job}</p>
            </div>
          </div>
          <div className="studio-controls">
            <label className="studio-name">Name<input value={current.name ?? ADVISORS[bot.bot_id].name} maxLength={20} autoComplete="off" onChange={e=>update({name:e.target.value})}/></label>
            <div className="studio-tabs" role="group" aria-label="What to change">{TABS.map(t=><button key={t} type="button" aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
            {tab!=='Color' && OPTIONS[tab].map(([key,label,values])=><fieldset key={key}>
              <legend>{label} <span>{say(String(parts[key]))}</span></legend>
              <div className="studio-parts">
                {values.map(v=>{const pick=choice(key,v,parts.eyewear);return <button key={v} type="button" aria-pressed={parts[key]===v} onClick={()=>update(pick)}>
                  <BotAvatar bot={bot} size={50} settings={{...current,accessory:'none',...pick}}/><span>{say(v)}</span>
                </button>})}
              </div>
            </fieldset>)}
            {tab==='Color' && <fieldset>
              <legend>Color <span>{colorName}</span></legend>
              <div className="studio-palette">
                {colors.map(([name,value])=><button type="button" key={name} aria-label={name} title={name} aria-pressed={hue===value} onClick={()=>update({hue:value})}>
                  <span style={{background:value===null?'conic-gradient(#618bf1,#a07cea,#eb6da1,#ffb965,#618bf1)':'hsl('+value+' 94% 61%)'}}>
                    {hue===value && <Check aria-hidden="true" size={16} strokeWidth={3}/>}
                  </span>
                </button>)}
              </div>
              <input type="range" min="0" max="359" step="1" value={hue??209}
                aria-label="Fine-tune hue" aria-valuetext={hue===null?'Original colors':hue+' degrees'}
                onChange={e=>update({hue:Number(e.target.value)})}/>
            </fieldset>}
            {tab==='Color' && <fieldset>
              <legend>Glasses, hat and strap color <span>{trims.find(([,v])=>v===(parts.trim??null))?.[0]}</span></legend>
              <div className="studio-palette">
                {trims.map(([name,value])=><button type="button" key={name} aria-label={name} title={name} aria-pressed={(parts.trim??null)===value} onClick={()=>update({trim:value})}>
                  <span style={{background:value===null?'#1d1d22':'hsl('+value+' 62% 38%)'}}>{(parts.trim??null)===value && <Check aria-hidden="true" size={16} strokeWidth={3}/>}</span>
                </button>)}
              </div>
            </fieldset>}
            {tab==='Extras' && <fieldset>
              <legend>Pin</legend>
              <div className="studio-pins">
                {ornaments.map(pin=><button type="button" key={pin} aria-pressed={pin===current.accessory} onClick={()=>update({accessory:pin})}>
                  <Pin kind={pin}/>{pinNames[pin]}
                </button>)}
              </div>
            </fieldset>}
            <button className="studio-reset" type="button" onClick={()=>{setEdits({...edits,[bot.bot_id]:randomLook(current.name)});setFailed(false)}}><Shuffle size={15}/>Surprise me</button>
            <button className="studio-reset" type="button" onClick={()=>{setEdits({...edits,[bot.bot_id]:original});setFailed(false)}}><RotateCcw size={15}/>Reset {ADVISORS[bot.bot_id].name}</button>
          </div>
        </div>
        <p className="studio-help">{sample?'Saved in this browser.':'Saved in this browser for your account.'} A new name or look never changes the job.</p>
      </div>
      <div className="studio-actions">
        {failed && <p role="alert">Couldn’t save. Allow browser storage and try again.</p>}
        <button type="button" onClick={()=>dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={!changed} onClick={save}>{failed?'Retry changes':'Apply changes'}</button>
      </div>
    </dialog>,document.body)
}

export default function Appearance({bots}:{bots:Bot[]}) {
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" className="appearance-trigger" aria-haspopup="dialog" onClick={()=>setOpen(true)} disabled={!bots.length}>
      <Palette size={17} aria-hidden="true"/> Customize team
    </button>
    {open && bots.length>0 && <TeamStudio bots={bots} onClose={()=>setOpen(false)}/>}
  </>
}
