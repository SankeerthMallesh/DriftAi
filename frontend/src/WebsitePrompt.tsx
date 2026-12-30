import WebsiteDictation from './intelligence/ui/WebsiteDictation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Dices, Lightbulb, Palette, Square } from 'lucide-react'
import { left } from './leaving.ts'
import type { ColorChoice } from './intelligence/site/blankPage.ts'

const palettes: [ColorChoice,string][] = [['','Default'],['violet','Violet'],['blue','Blue'],['light','Light']]
const ideas = [
  'A portfolio for a night photographer, with a gallery and a print inquiry section.',
  'A ceramic studio with weekend workshops and a collection of hand-thrown bowls.',
  'A neighborhood fitness studio that welcomes beginners to small group classes.',
  'A mobile bicycle workshop with a guide to repairs and a service area.',
]
const hints = ['Describe your website…', 'A portfolio for my design studio…', 'A website for a neighborhood café…']

function useHint(paused: boolean) {
  const [hint,setHint] = useState(hints[0])
  useEffect(() => {
    if (paused) { setHint(hints[0]); return }
    let i = 0, n = hints[0].length, erase = true
    let timer: number
    function tick() {
      n += erase ? -1 : 1
      setHint(hints[i].slice(0,n))
      const end = n === hints[i].length
      if (end) erase = true
      if (n === 0) { i = (i+1) % hints.length; erase = false }
      timer = window.setTimeout(tick, end ? 2400 : n===0 ? 180 : erase ? 25 : 60)
    }
    timer = window.setTimeout(tick,2400)
    return () => window.clearTimeout(timer)
  },[paused])
  return hint
}

interface Props {
  busy: boolean
  paused: boolean
  send: (brief:string,color:ColorChoice) => boolean
  stop: () => void
  /** Words from an example on the page. They replace only an empty box or an earlier example. */
  idea?: { text: string } | null
}
export default function WebsitePrompt({busy,paused,send,stop,idea}:Props) {
  const [draft,write] = useState('')
  const [palette,choose] = useState<ColorChoice>('')
  const [open,setOpen] = useState(false)
  const [focused,setFocused] = useState(false)
  const [suggestion,setSuggestion] = useState(-1)
  const box = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const hint = useHint(paused || !!draft || focused || open)
  const invalid = !draft.trim() || draft.length > 650
  const given = useRef('')
  useEffect(()=>{
    if(!idea)return
    write(old=>!old.trim()||old===given.current||ideas.includes(old)?(given.current=idea.text):old)
  },[idea])
  const focus = () => requestAnimationFrame(()=>box.current?.focus({preventScroll:true}))
  useLayoutEffect(()=>{
    const el=box.current!
    el.style.height='auto'
    el.style.height=el.scrollHeight+'px'
  },[draft])
  useEffect(()=>{
    if (!open) return
    const outside = (e: Event) => {
      const inside=[picker.current,trigger.current]
      // A press outside always closes it. A focus change closes it only when it really went somewhere else.
      if (e.type==='pointerdown' ? !inside.some(el=>el?.contains(e.target as Node)) : left(e.target,...inside)) setOpen(false)
    }
    picker.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    document.addEventListener('pointerdown',outside)
    document.addEventListener('focusin',outside)
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside)}
  },[open])
  function post(){
    if (invalid || busy) return
    setOpen(false)
    if(send(draft,palette))write('')
  }
  function surprise(){
    if (draft.trim() && !ideas.includes(draft)) {
      // A hand-written brief stays intact. Surprise changes only the colour.
      const other = palettes.filter(([value])=>value && value!==palette)
      choose(other[Math.floor(Math.random()*other.length)][0])
    } else {
      const next = (suggestion + 1 + Math.floor(Math.random()*(ideas.length-1))) % ideas.length
      setSuggestion(next)
      write(ideas[next])
    }
    focus()
  }
  return <div className="talk-box website-prompt">
    <textarea id="site-request" ref={box} rows={2} aria-label="Describe your website" value={draft}
      aria-describedby="site-disclosure" aria-invalid={draft.length>650} onChange={e=>write(e.target.value)}
      placeholder={hint} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
      onKeyDown={e=>{
        if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode!==229) {
          e.preventDefault()
          if(!e.repeat) post()
        }
      }}/>
    {draft.length>=620 && <span className="talk-count" role="status">{draft.length>650?(draft.length-650)+' over':650-draft.length+' left'}</span>}
    <WebsiteDictation disabled={busy} onText={t=>write(old=>(old.trimEnd()+' '+t).trimStart())}/>
    <div className="talk-sendrow">
      <div className="prompt-tools" role="group" aria-label="Ways to start">
        <button type="button" aria-label="I have an idea" onClick={()=>{if(!draft.trim())write('I want a website for ');focus()}}>
          <Lightbulb size={17}/><span><span className="idea-wide">I have an idea</span><span className="idea-short">Idea</span></span>
        </button>
        <button type="button" ref={trigger} aria-controls="site-palettes" aria-expanded={open}
          aria-label={palette ? 'Palette · '+palette : 'Choose a palette'} onClick={()=>setOpen(v=>!v)}>
          {palette ? <i className={'color-swatch '+palette}/> : <Palette size={17}/>}
          <span>{palette ? palettes.find(([id])=>id===palette)?.[1] : 'Palette'}</span>
        </button>
        {open && <div id="site-palettes" className="color-picker" ref={picker} role="group" aria-label="Website palette"
          onKeyDown={e=>{
            if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus()}
            if(['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
              e.preventDefault()
              const buttons=Array.from(picker.current!.querySelectorAll('button'))
              const i=buttons.indexOf(e.target as HTMLButtonElement)
              const d=['ArrowRight','ArrowDown'].includes(e.key)?1:-1
              buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+d+buttons.length)%buttons.length].focus()
            }
          }}>
          {palettes.map(([id,name])=><button type="button" key={id} aria-pressed={palette===id}
            onClick={()=>{choose(id);setOpen(false);focus()}}>
            <i className={'color-swatch '+(id||'default')}/>{name}{palette===id&&<Check size={14}/>}
          </button>)}
        </div>}
        <button type="button" aria-label="Surprise me" title={draft.trim()&&!ideas.includes(draft)?'Try a different palette without replacing your idea':'Try an idea'} onClick={surprise}>
          <Dices size={17}/><span>Surprise<span className="idea-wide"> me</span></span>
        </button>
      </div>
      {busy ? <button type="button" className="talk-send" aria-label="Stop preview" onClick={stop}><Square size={16}/></button>
        : <button type="button" className="talk-send" aria-label="Send website request" disabled={invalid} onClick={post}><ArrowUp size={21}/></button>}
    </div>
    <span className="sr-only" role="status">{palette||'Default'} palette</span>
  </div>
}
