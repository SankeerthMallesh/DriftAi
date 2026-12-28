import { left } from '../../leaving.ts'
import { ArrowUp, Check, ChevronDown, Camera, ClipboardPaste, FileSpreadsheet, ImagePlus, Mic, Plus, Square, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { MAX_CHARS, type ChatStatus, type IntensityChoice } from './contract.ts'
import { appendEditableText, MAX_CSV_BYTES, readCsvText } from './attachmentText.ts'
import { PHOTO_ACCEPT } from '../../sites/photo.ts'
import { credits, levelName, LEVELS } from './say.ts'

export type MicState = { state: 'idle' } | { state: 'asking' } | { state: 'recording'; since: number; max: number; level: () => number } | { state: 'transcribing' }

/** How hard the AI thinks. Three names and Auto, and what each costs when the server has said so. */
function Level({ value, status, onPick }: { value: IntensityChoice; status: ChatStatus | null; onPick: (i: IntensityChoice) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), name = useId()
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const asks = !!status?.ready && status.signedIn
  const row = (id: IntensityChoice, about: string) => {
    const info = status?.intensities.find(i => i.id === id)
    const closed = asks && info && !info.open
    return <label key={id} className="ac-level" data-closed={closed || undefined}>
      <input type="radio" name={name} checked={value === id} disabled={!!closed} onChange={() => onPick(id)} />
      <span><b>{levelName(id)}</b><small>{closed ? 'Not available right now' : about}</small></span>
      {asks && info && !closed && <em>{credits(info.price)}</em>}<Check size={17} aria-hidden />
    </label>
  }
  return <div className="ac-level-box" ref={box} onKeyDown={e => { if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); box.current?.querySelector('button')?.focus() } }}
    onBlur={e => { if (left(e.relatedTarget, box.current)) setOpen(false) }}>
    <button type="button" className="ac-chip" aria-expanded={open} aria-label={`Thinking level: ${levelName(value)}. Change`} onClick={() => setOpen(!open)}>{levelName(value)}<ChevronDown size={15} aria-hidden /></button>
    {open && <fieldset className="ac-pop"><legend>How hard should the AI think?</legend>
      {row('auto', 'Matches each question.')}{LEVELS.map(l => row(l.id, l.about))}
      {!asks && <p>Used as soon as AI answers are available to you.</p>}
    </fieldset>}
  </div>
}

function RecordingBar({ mic, onStop, onCancel }: { mic: Extract<MicState, { state: 'recording' }>; onStop: () => void; onCancel: () => void }) {
  const [now, setNow] = useState(0)
  const bars = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const clock = setInterval(() => setNow(Math.min(mic.max, Math.floor((Date.now() - mic.since) / 1000))), 250)
    const heights: number[] = Array(28).fill(0)
    const meter = setInterval(() => {
      heights.push(mic.level()); heights.shift()
      bars.current?.childNodes.forEach((n, i) => { (n as HTMLElement).style.transform = `scaleY(${Math.max(.1, heights[i]).toFixed(2)})` })
    }, 80)
    return () => { clearInterval(clock); clearInterval(meter) }
  }, [mic])
  const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return <div className="ac-rec">
    <button type="button" className="ac-round" aria-label="Cancel recording" onClick={onCancel}><X size={19} aria-hidden /></button>
    <span><i aria-hidden="true" /><time>{time(now)}</time> of {time(mic.max)}</span>
    <div ref={bars} aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} />)}</div>
    <span className="sr-only" role="status">{mic.max - now <= 10 ? '10 seconds left' : 'Recording'}</span>
    <button type="button" className="ac-send" aria-label="Stop recording and turn it into words" onClick={onStop}><Square size={14} fill="currentColor" aria-hidden /></button>
  </div>
}

export function Composer(p: {
  contextKey: string; box: RefObject<HTMLTextAreaElement>; text: string; placeholder: string; busy: boolean; canSend: boolean; price: string; mic: MicState
  photos: { id: string; url: string }[]; preparing: boolean; level: IntensityChoice; status: ChatStatus | null
  onText: (t: string) => void; onSend: () => void; onStop: () => void; onLevel: (i: IntensityChoice) => void
  /** Returns false when photos can't be used, and says why on screen. */
  mayPick: () => boolean; onPhotos: (files: File[]) => void; onRemovePhoto: (id: string) => void
  onMic: () => void; onMicStop: () => void; onMicCancel: () => void
}) {
  const pick = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), csv = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const [attachments, setAttachments] = useState(false), [attachmentNote, setAttachmentNote] = useState('')
  const current = useRef(p), generation = useRef(0), alive = useRef(true)
  current.current = p
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++ } }, [])
  useEffect(() => { generation.current++; setAttachments(false); setAttachmentNote('') }, [p.contextKey])
  useEffect(() => {
    if (!attachments) return
    menu.current?.querySelector<HTMLButtonElement>('.ac-attachment-options button')?.focus()
    const away = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setAttachments(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [attachments])
  const closeAttachments = () => { setAttachments(false); trigger.current?.focus() }
  const editable = async (get: () => Promise<string>, note: string) => {
    const run = ++generation.current, context = p.contextKey
    setAttachmentNote('')
    try {
      const incoming = await get()
      if (!alive.current || generation.current !== run || current.current.contextKey !== context || current.current.busy || current.current.mic.state !== 'idle') return
      current.current.onText(appendEditableText(current.current.text, incoming))
      setAttachmentNote(note)
      current.current.box.current?.focus()
    } catch (e) {
      if (alive.current && generation.current === run) setAttachmentNote(e instanceof Error ? e.message : 'Unable to import this text. Your draft is unchanged.')
    }
  }
  const openPhoto = (input: HTMLInputElement | null) => { closeAttachments(); if (p.mayPick()) input?.click() }
  useLayoutEffect(() => {
    const el = p.box.current
    if (!el) return
    el.style.height = '0'
    el.style.height = Math.min(el.scrollHeight, 168) + 'px'
  }, [p.text, p.mic.state])
  const charsLeft = MAX_CHARS - p.text.length
  return <form className="ac-composer" aria-label="Message the advisors" aria-busy={p.busy} onSubmit={e => { e.preventDefault(); if (p.busy) p.onStop(); else if (p.canSend) p.onSend() }}
    onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const files = [...e.dataTransfer.files]; if (files.length && p.mayPick()) p.onPhotos(files) }}>
    {(p.photos.length > 0 || p.preparing) && <ul aria-label="Attached">
      {p.photos.map((photo, i) => <li key={photo.id}><img src={photo.url} alt={`Photo ${i + 1}, ready to send`} width={60} height={60} /><button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => p.onRemovePhoto(photo.id)}><X size={13} aria-hidden /></button></li>)}
      {p.preparing && <li role="status">Preparing photo</li>}
    </ul>}
    {p.mic.state === 'recording' ? <RecordingBar mic={p.mic} onStop={p.onMicStop} onCancel={p.onMicCancel} /> : <>
      <textarea ref={p.box} value={p.text} rows={1} maxLength={MAX_CHARS} enterKeyHint="send" aria-label="Business question" placeholder={p.mic.state === 'transcribing' ? 'Turning your voice into words' : p.placeholder}
        onChange={e => p.onText(e.target.value)}
        onPaste={e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); if (p.mayPick()) p.onPhotos(files) } }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); if (!p.busy && p.canSend) p.onSend() } }} />
      <div className="ac-bar">
        <input ref={pick} type="file" accept={PHOTO_ACCEPT} hidden tabIndex={-1} aria-hidden="true" onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) p.onPhotos(files) }} />
        <input ref={camera} type="file" accept={PHOTO_ACCEPT} capture="environment" hidden tabIndex={-1} aria-hidden="true" onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length && !p.busy) p.onPhotos(files) }} />
        <input ref={csv} type="file" accept=".csv,text/csv" hidden tabIndex={-1} aria-hidden="true" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''
          if (!file) return
          void editable(async () => {
            if (file.size > MAX_CSV_BYTES) throw new Error('Choose a CSV file smaller than 16 KB.')
            return readCsvText(file.name, new Uint8Array(await file.arrayBuffer()))
          }, 'CSV inserted as editable text. Review it before sending; the file itself was not uploaded.')
        }} />
        <div className="ac-attachment-box" ref={menu} onBlur={e => { if (left(e.relatedTarget, menu.current)) setAttachments(false) }}
          onKeyDown={e => { if (e.key === 'Escape' && attachments) { e.preventDefault(); e.stopPropagation(); closeAttachments() } }}>
          <button ref={trigger} type="button" className="ac-round" aria-label="Add attachments" title="Add attachments" aria-expanded={attachments} disabled={p.busy || p.mic.state !== 'idle'} onClick={() => setAttachments(!attachments)}><Plus size={21} aria-hidden /></button>
          {attachments && <div className="ac-attachment-options" aria-label="Attachment options" role="group">
            <button type="button" onClick={() => openPhoto(pick.current)}><ImagePlus size={18} aria-hidden /> Photo</button>
            <button type="button" onClick={() => openPhoto(camera.current)}><Camera size={18} aria-hidden /> Camera</button>
            <button type="button" onClick={() => { closeAttachments(); csv.current?.click() }}><FileSpreadsheet size={18} aria-hidden /> Import CSV as text</button>
            <button type="button" onClick={() => { closeAttachments(); void editable(async () => {
              if (!navigator.clipboard?.readText) throw new Error('Paste directly into the message with your keyboard or touch menu.')
              try { return await navigator.clipboard.readText() } catch { throw new Error('Clipboard access unavailable. Paste directly into the message.') }
            }, 'Pasted text. Review it before sending.') }}><ClipboardPaste size={18} aria-hidden /> Paste text</button>
            <small>Files are never executed. Photos use the existing AI consent; CSV stays editable in the draft.</small>
          </div>}
        </div>
        <Level value={p.level} status={p.status} onPick={p.onLevel} />
        {charsLeft <= 400 && <span className="ac-left" data-end={charsLeft === 0 || undefined}>{charsLeft} left</span>}
        {p.price && <span className="ac-price">{p.price}</span>}
        {p.mic.state === 'idle' ? <button type="button" className="ac-round" aria-label="Record a voice message" title="Talk instead" onClick={p.onMic} disabled={p.busy}><Mic size={19} aria-hidden /></button>
          : <button type="button" className="ac-round" aria-label={p.mic.state === 'asking' ? 'Waiting for microphone permission. Cancel' : 'Turning your voice into words. Cancel'} onClick={p.onMicCancel}><span className="ac-spin" aria-hidden="true" /></button>}
        {p.busy ? <button type="submit" className="ac-send" aria-label="Stop"><Square size={14} fill="currentColor" aria-hidden /></button>
          : <button type="submit" className="ac-send" disabled={!p.canSend} aria-label={p.price ? `Send, ${p.price}` : 'Send'}><ArrowUp size={20} strokeWidth={2.25} aria-hidden /></button>}
      </div>
    </>}
    {attachmentNote && <p className="ac-attachment-note" role="status">{attachmentNote}</p>}
  </form>
}
