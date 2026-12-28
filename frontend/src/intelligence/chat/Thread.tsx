import { Check, ChevronDown, Copy, CornerDownRight, RotateCcw, Square, Volume2 } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import BotAvatar from '../../BotAvatar'
import { chooseDeviceVoice, DEVICE_VOICE_PROFILES } from './voiceProfiles.ts'
import { BOTS } from '../../fallbackBots'
import type { BotId } from '../../types'
import { TIER_NAME, type PluginCard, type ReadFigure } from './contract.ts'
import { inputLabel, pluginOf, showFigure } from './plugins.ts'
import { repeatsBreakEven } from './say.ts'
import type { Item } from './store.ts'

const botOf = (id: BotId) => BOTS.find(b => b.bot_id === id) ?? BOTS[BOTS.length - 1]

/** Bold is the only styling a model's words can ask for. Everything else stays plain text. */
const inline = (text: string): ReactNode[] => text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) => /^\*\*[^*\n]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>)
/** "Label: words", the shape models use for a line in a list. It becomes a two-column row. */
const pairOf = (line: string) => { const m = line.match(/^\*\*([^*\n]{2,48}?):?\*\*:?\s+(.+)$/); return m && (/:\*\*|\*\*:/.test(line)) ? { label: m[1], rest: m[2][0].toUpperCase() + m[2].slice(1) } : null }
type Block = { kind: 'lead'; text: string } | { kind: 'next'; text: string } | { kind: 'head'; text: string } | { kind: 'para'; lines: string[] } | { kind: 'list'; ordered: boolean; start: number; lines: string[] }
/** The parts of an answer: its first bold sentence leads, a last "Next:" line closes. */
export function partsOf(text: string): Block[] {
  const blocks: Block[] = []
  let list: Extract<Block, { kind: 'list' }> | null = null, para: string[] = []
  const flush = () => { if (para.length) blocks.push({ kind: 'para', lines: para }); if (list) blocks.push(list); para = []; list = null }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = line.match(/^[-*•]\s+(.*)$/), numbered = line.match(/^(\d{1,2})[.)]\s+(.*)$/), heading = line.match(/^#{1,4}\s+(.*)$/), next = line.match(/^(?:\*\*)?next(?: step)?:(?:\*\*)?\s+(\S.*)$/i)
    if (!line) { if (para.length) flush(); continue }
    if (heading) { flush(); blocks.push({ kind: 'head', text: heading[1].replace(/\*\*/g, '') }); continue }
    if (next) { flush(); blocks.push({ kind: 'next', text: next[1].replace(/\*\*/g, '') }); continue }
    if (bullet || numbered) {
      const ordered = !bullet
      if (para.length || (list && (list as { ordered: boolean }).ordered !== ordered)) flush()
      list ??= { kind: 'list', ordered, start: numbered ? Number(numbered[1]) : 1, lines: [] }
      list.lines.push(bullet ? bullet[1] : numbered![2])
      continue
    }
    if (list) flush()
    const lead = !blocks.length && !para.length ? line.match(/^\*\*([^*\n]{12,220})\*\*\s*(.*)$/) : null
    if (lead && /[.!?:]$/.test(lead[1])) { blocks.push({ kind: 'lead', text: lead[1] }); if (lead[2]) para.push(lead[2]); continue }
    para.push(line)
  }
  flush()
  return blocks
}
/** Built as elements, so no markup in an answer can ever run. `shown` is a break-even number already on screen above; a first line that only repeats it is left out here, and stays in what Copy and Listen use. */
export function Words({ text, shown = null }: { text: string; shown?: number | null }) {
  const all = partsOf(text), first = all[0], opening = first?.kind === 'lead' ? first.text : first?.kind === 'para' && first.lines.length === 1 ? first.lines[0] : ''
  const parts = shown !== null && all.length > 1 && repeatsBreakEven(opening, shown) ? all.slice(1) : all
  return <div className="ac-words">{parts.map((b, n) => {
    if (b.kind === 'lead') return <p key={n} className="ac-lead">{b.text}</p>
    if (b.kind === 'head') return <h4 key={n}>{inline(b.text)}</h4>
    if (b.kind === 'next') return <p key={n} className="ac-next"><b>Next</b><span>{b.text}</span></p>
    if (b.kind === 'para') return <p key={n}>{b.lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>)}</p>
    const pairs = b.ordered ? [] : b.lines.map(pairOf)
    if (pairs.length && pairs.every(p => p !== null)) return <dl key={n} className="ac-pairs">{pairs.map((p, i) => <div key={i}><dt>{p!.label}</dt><dd>{inline(p!.rest)}</dd></div>)}</dl>
    const rows = b.lines.map((l, i) => <li key={i}>{inline(l)}</li>)
    return b.ordered ? <ol key={n} start={b.start} style={{ '--from': b.start } as CSSProperties}>{rows}</ol> : <ul key={n}>{rows}</ul>
  })}</div>
}

function CopyAnswer({ text, label = 'Copy answer' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => { if (state === 'idle') return; const t = setTimeout(() => setState('idle'), 1800); return () => clearTimeout(t) }, [state])
  return <button type="button" aria-label={label} title={label} onClick={async () => { try { await navigator.clipboard.writeText(text); setState('done') } catch { setState('failed') } }}>
    {state === 'done' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}<span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Couldn’t copy' : ''}</span>
  </button>
}

/** Playback stays on this device, and never silently switches to a remote voice. */
let stopCurrent: (() => void) | null = null
function Listen({ text, id }: { text: string; id: BotId }) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null)
  const [on, setOn] = useState(false)
  const [failure, setFailure] = useState('')
  const active = useRef<SpeechSynthesisUtterance | null>(null)
  const stop = () => {
    if (active.current) {
      active.current = null
      stopCurrent = null
      speechSynthesis.cancel()
    }
    setOn(false)
    if (stopCurrent === stop) stopCurrent = null
  }
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const find = () => setVoice(chooseDeviceVoice(speechSynthesis.getVoices(), id))
    find()
    speechSynthesis.addEventListener('voiceschanged', find)
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', find)
      if (active.current) { active.current = null; speechSynthesis.cancel(); stopCurrent = null }
    }
  }, [id])
  if (!voice) return <span className="ac-voice-note">Device voice unavailable</span>
  return <><button type="button" aria-label={on ? 'Stop reading aloud' : `Read aloud with device voice: ${voice.name}`} title={on ? 'Stop' : `Device voice: ${voice.name}`} onClick={() => {
    if (active.current) { stop(); return }
    stopCurrent?.()
    setFailure('')
    const chosen = chooseDeviceVoice(speechSynthesis.getVoices(), id)
    if (!chosen) { setVoice(null); return }
    try {
      const say = new SpeechSynthesisUtterance(text.replace(/[*#]/g, ''))
      say.voice = chosen
      say.rate = DEVICE_VOICE_PROFILES[id].rate
      say.pitch = DEVICE_VOICE_PROFILES[id].pitch
      const finish = (failed: boolean) => {
        if (active.current !== say) return
        active.current = null; stopCurrent = null; setOn(false)
        if (failed) setFailure('Could not play this device voice.')
      }
      say.onend = () => finish(false)
      say.onerror = () => finish(true)
      active.current = say; stopCurrent = stop; setOn(true)
      speechSynthesis.speak(say)
    } catch { stop(); setFailure('Could not play this device voice.') }
  }}>{on ? <Square size={14} aria-hidden /> : <Volume2 size={17} aria-hidden />}</button>{failure && <span role="status" className="ac-voice-note">{failure}</span>}</>
}

const MONEY = new Set(['avg_price', 'unit_cost', 'monthly_rent', 'hourly_wage', 'daily_ad_spend', 'price', 'fixed_costs'])
/** One sale drawn to scale: what it costs, what is kept, and how many of those cover the fixed costs. */
function BreakEven({ card }: { card: PluginCard }) {
  const { price, unit_cost: cost, fixed_costs: fixed } = card.inputs, sales = card.figures.find(f => f.key === 'break_even_units')!, kept = card.figures.find(f => f.key === 'kept_per_sale')!
  const money = (value: number) => showFigure({ value, unit: 'money' }).replace(/\.00$/, '')
  return <section className="ac-sum" aria-label="Break-even, worked out by Drift">
    <p className="ac-big"><b>{showFigure(sales)}</b><span>{sales.value === 1 ? 'sale' : 'sales'} to break even</span></p>
    <div className="ac-split" aria-hidden="true"><i style={{ flexGrow: Math.max(cost / price, .04) }} /><i style={{ flexGrow: Math.max(kept.value / price, .04) }} /></div>
    <p className="ac-keys"><span>{money(cost)} cost</span><span>{money(kept.value)} kept from each {money(price)} sale</span></p>
    <p className="ac-how">{money(fixed)} of fixed costs ÷ {money(kept.value)} kept, rounded up to a whole sale. Worked out on this device.</p>
  </section>
}
const breakEvenOf = (card: PluginCard) => card.plugin === 'break_even' && card.inputs.price > 0 ? card.figures.find(f => f.key === 'break_even_units')?.value ?? null : null
/** The break-even number shown for the question this answer belongs to, if there is one. */
function shownAbove(items: Item[], at: number): number | null {
  for (let i = at - 1; i >= 0 && items[i].kind !== 'you'; i--) { const item = items[i], units = item.kind === 'card' ? breakEvenOf(item.card) : null; if (units !== null) return units }
  return null
}
function CardView({ card }: { card: PluginCard }) {
  if (breakEvenOf(card) !== null) return <BreakEven card={card} />
  const inputs = Object.entries(card.inputs), lead = card.figures[0]
  return <details className="ac-card" open={card.origin !== 'auto'}>
    <summary><strong>{pluginOf(card.plugin).name}</strong>{lead && <span>{lead.label} <b>{showFigure(lead)}</b></span>}<ChevronDown size={17} aria-hidden /></summary>
    <dl>{card.figures.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{showFigure(f)}</dd></div>)}</dl>
    {card.note && <p>{card.note}</p>}
    <p>{card.plugin === 'my_numbers' ? 'From your saved plan.' : inputs.length > 0 && <>Using {inputs.map(([k, v]) => `${inputLabel(card.plugin, k).toLowerCase()} ${showFigure({ value: v, unit: MONEY.has(k) ? 'money' : 'ratio' })}`).join(', ')}.</>} Worked out on this device.</p>
  </details>
}

function Reading({ item, onConfirm }: { item: Extract<Item, { kind: 'reading' }>; onConfirm: (figures: ReadFigure[]) => void }) {
  const [values, setValues] = useState(() => item.figures.map(f => String(f.value)))
  const [error, setError] = useState('')
  if (!item.readable || !item.figures.length) return <section className="ac-card" aria-label="What the AI read from your photo"><h4>From your photo</h4><p>{item.seen || 'The AI couldn’t read clear numbers from this photo.'}</p></section>
  return <section className="ac-card" aria-label="Numbers the AI read from your photo">
    <h4>From your photo <span>{item.confirmed ? 'Checked by you' : 'Please check these'}</span></h4>
    <form onSubmit={e => {
      e.preventDefault()
      const numbers = values.map(v => v.trim() === '' ? NaN : Number(v))
      if (numbers.some(n => !Number.isFinite(n))) return setError('Each line needs a number.')
      setError('')
      onConfirm(item.figures.map((f, i) => ({ ...f, value: numbers[i] })))
    }}>
      {item.figures.map((f, i) => <label key={i}><span>{f.label}</span><input inputMode="decimal" value={values[i]} readOnly={item.confirmed} autoComplete="off" onChange={e => setValues(v => v.map((x, n) => n === i ? e.target.value : x))} /></label>)}
      {error && <p role="alert" className="ac-bad">{error}</p>}
      {!item.confirmed && <button type="submit" className="ac-soft">These are right, use them</button>}
    </form>
  </section>
}

/** What a person should know about how this answer came to be. */
export function under(meta: Extract<Item, { kind: 'answer' }>['meta']): string[] {
  const lines: string[] = []
  if (meta.switchedFromLabel) lines.push('The first choice was busy, so its backup answered.')
  if (meta.removed > 0) lines.push(meta.removed === 1 ? 'Drift left out 1 sentence because it couldn’t check the numbers in it.' : `Drift left out ${meta.removed} sentences because it couldn’t check the numbers in them.`)
  if (meta.cutShort) lines.push('This answer hit its length limit and stops early.')
  if (meta.skillsUsed?.length) lines.push(`Skills used: ${meta.skillsUsed.join(', ')}.`)
  return lines
}
const EXACT = ['reported', 'supplied', 'purchases']

export interface Pending { chat: string; who: BotId | null; since: number }
export function Thread({ items, pending, cutBefore, thumbs, nameOf, onAgain, onConfirm, onWebsite }: {
  items: Item[]; pending: Pending | null; cutBefore: boolean; thumbs: Map<string, string[]>; nameOf: (id: BotId) => string
  onAgain: () => void; onConfirm: (id: string, figures: ReadFigure[]) => void; onWebsite: () => void
}) {
  const last = items[items.length - 1]
  return <>
    {cutBefore && <p className="ac-rule">Older messages stay here, but are no longer sent to the AI</p>}
    {items.map((item, n) => {
      if (item.kind === 'you') return <article key={item.id} className="ac-you" aria-label="You">
        {item.photos > 0 && <div className="ac-sent">{thumbs.get(item.id)?.map((src, i) => <img key={i} src={src} alt={`Photo ${i + 1} you sent`} width={132} height={132} />) ?? <span>Photo, not kept after you left</span>}</div>}
        {item.text && <p>{item.text}</p>}{item.spoken && <small>Spoken</small>}{item.text && <div className="ac-acts ac-you-actions"><CopyAnswer text={item.text} label="Copy message" /></div>}
      </article>
      if (item.kind === 'card') return <CardView key={item.id} card={item.card} />
      if (item.kind === 'reading') return <Reading key={item.id + item.confirmed} item={item} onConfirm={f => onConfirm(item.id, f)} />
      if (item.kind === 'notice') return <div key={item.id} className="ac-notice" role="status"><p>{item.text}</p>{item.again && item === last && !pending && <button type="button" className="ac-soft" onClick={onAgain}>Try again</button>}</div>
      const local = item.kind === 'local', id = local ? item.reply.bot_id : item.meta.advisor, team = !local && item.meta.speaker === 'team'
      const by = local ? EXACT.includes(item.reply.source ?? '') ? 'Worked out from your figures' : 'Standard reply, no AI' : item.meta.intensity ? TIER_NAME[item.meta.intensity] : 'AI answer'
      const text = local ? item.reply.reply : item.text
      const role = local ? by : team ? 'One synthesized team answer' : item.meta.advisorRole || botOf(id).role
      return <article key={item.id} className="ac-answer" aria-label={`${team ? 'The Team' : nameOf(id)}, ${by}`}>
        <header><BotAvatar bot={botOf(id)} size={38} /><p><strong>{team ? 'Team' : nameOf(id)}</strong><span>{role}</span></p></header>
        <Words text={text} shown={shownAbove(items, n)} />
        {local && item.reply.destination === 'website' && <button type="button" className="ac-soft" onClick={onWebsite}>Open Website Builder <CornerDownRight size={15} aria-hidden /></button>}
        {!local && under(item.meta).map(line => <p key={line} className="ac-aside">{line}</p>)}
        <div className="ac-acts"><CopyAnswer text={text} /><Listen text={text} id={id} />
          {!local && item === last && !pending && <button type="button" aria-label="Ask again for a new answer" title="Ask again" onClick={onAgain}><RotateCcw size={16} aria-hidden /></button>}
          {!local && <span className="ac-by">{by}{typeof item.meta.price === 'number' && Number.isFinite(item.meta.price) ? ` · ${item.meta.price} credit${item.meta.price === 1 ? '' : 's'}` : ''}</span>}
        </div>
      </article>
    })}
    {pending && <div className="ac-workshop" key={pending.since}>
      <div className="ac-workbench" aria-hidden="true">
        {crewFor(pending.who).map((id, i) => <span className="ac-worker" data-worker={i} key={id}><i /><BotAvatar bot={botOf(id)} size={34} /></span>)}
        <span className="ac-work-desk"><i /><i /><i /></span>
      </div>
      <div><span role="status">{pending.who ? `Waiting for ${nameOf(pending.who)}’s answer` : 'Waiting for one AI answer'}</span><small>{last?.kind === 'card' ? `${pluginOf(last.card.plugin).name} calculated. Waiting for the answer.` : 'Illustration only; not measured progress.'} You can stop any time.</small></div>
    </div>}
  </>
}
const crewFor = (id: BotId | null): [BotId, BotId, BotId] => {
  const rest = (['marketing_bot', 'finance_bot', 'cx_bot'] as BotId[]).filter(b => b !== id)
  return [id ?? 'cfo_bot', rest[0], rest[1]]
}

/** The end of the chat, or the last question when its answer is taller than the screen, so reading starts at the top of it. */
const restAt = (el: HTMLElement) => {
  const end = el.scrollHeight - el.clientHeight, asked = [...el.querySelectorAll('.ac-you')].at(-1)
  return asked ? Math.min(end, Math.max(0, el.scrollTop + asked.getBoundingClientRect().top - el.getBoundingClientRect().top - 18)) : end
}
/** Keeps the newest exchange in view, unless the person has scrolled up to read. */
export function useStickToEnd(signal: unknown) {
  const ref = useRef<HTMLDivElement>(null), near = useRef(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const note = () => { near.current = el.scrollTop > restAt(el) - 140 }
    el.addEventListener('scroll', note, { passive: true })
    const size = new ResizeObserver(() => { if (near.current) el.scrollTop = restAt(el) })
    size.observe(el)
    return () => { el.removeEventListener('scroll', note); size.disconnect() }
  }, [signal === null])
  useEffect(() => {
    if (near.current) ref.current?.scrollTo({ top: restAt(ref.current), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [signal])
  return { ref, jump: () => { near.current = true; ref.current?.scrollTo({ top: restAt(ref.current) }) } }
}
