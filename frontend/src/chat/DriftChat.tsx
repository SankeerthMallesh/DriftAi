import { ArrowUp, AudioLines, Brain, Camera, Check, ClipboardPaste, Copy, FileText, History, Image as ImageIcon, Mic, Paperclip, Pause, Play, Plus, Puzzle, Square, SquarePen, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth.tsx'
import BotAvatar from '../BotAvatar.tsx'
import type { Bot, BotId } from '../types.ts'
import { askBusinessChat, creditText, transcribeSpeech, type AiStatus, type ChatLine, type Credits } from '../intelligence/workersAi.ts'
import { recentLines, withFile, type Photo } from './attach.ts'
import type { Opened } from './files/read.ts'
import CallScreen from './CallScreen.tsx'
import CameraDialog from './CameraDialog.tsx'
import HistoryDialog from './HistoryDialog.tsx'
import { keeping, readChat, saveChat, type Item } from './history.ts'
import PluginDialog from './PluginDialog.tsx'
import { canRecord, micProblem, record, type Recording } from './recorder.ts'
import { Speaker } from './speaker.ts'
import './chat.css'

const LIMIT = 4000
const DEEP = 'qwen3.8-27b'
const CONSENT_KEY = 'drift-chat-consent:v1'

// Kept while the page is open, so moving to the dashboard and back doesn't lose the conversation.
const saved = new Map<string, { id: string; items: Item[] }>()
/** The chat this tab has open with each advisor, so a refresh brings it back. A new visit starts fresh. */
const openKey = (key: string) => `drift-chat-open:${key}`
const lastOpen = (key: string) => { try { return sessionStorage.getItem(openKey(key)) } catch { return null } }
const setLastOpen = (key: string, id: string | null) => { try { if (id) sessionStorage.setItem(openKey(key), id); else sessionStorage.removeItem(openKey(key)) } catch { /* a refresh starts fresh */ } }
/** Messages sent while saving was off. They stay unsaved if it is turned back on. */
const unsaved = new Set<string>()
const balances = new Map<string, Credits>()
const newId = () => crypto.randomUUID()
const plural = (n: number) => `${n} credit${n === 1 ? '' : 's'}`

function readConsent() { try { return sessionStorage.getItem(CONSENT_KEY) === 'yes' } catch { return false } }

export interface DriftChatProps {
  status: AiStatus
  bots: Bot[]
  target: BotId | 'auto'
  /** Keeps each account's and each advisor's conversation apart. */
  scope: string
  /** Words to start the box with, for example a question asked on the dashboard. */
  draft?: string
  onDraftUsed?: () => void
  /** Moves to another advisor, when a past chat was with a different one. */
  onTarget: (target: BotId | 'auto') => void
}

export default function DriftChat({ status, bots, target, scope, draft = '', onDraftUsed, onTarget }: DriftChatProps) {
  const key = `${scope}:${target}`
  const name = useAuth().user?.name.trim().split(/\s+/)[0].slice(0, 24)
  const [items, setItems] = useState<Item[]>(() => saved.get(key)?.items ?? [])
  const chatId = useRef(saved.get(key)?.id ?? '')
  chatId.current ||= newId()
  /** True while a refresh is bringing the last chat back. */
  const [loading, setLoading] = useState(() => !saved.has(key) && !!lastOpen(key))
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [file, setFile] = useState<Opened | null>(null)
  /** The file being opened, if any. */
  const [opening, setOpening] = useState('')
  const turn = useRef(0)
  const [deep, setDeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [agreed, setAgreed] = useState(readConsent)
  const [balance, setBalance] = useState<Credits | null>(() => balances.get(scope) ?? status.credits)
  const [menu, setMenu] = useState(false)
  const [open, setOpen] = useState<'camera' | 'plugins' | 'call' | 'past' | null>(null)
  const [mic, setMic] = useState<'off' | 'starting' | 'on' | 'reading'>('off')
  const [heardFor, setHeardFor] = useState(0)
  const [, redraw] = useState(0)
  const speaker = useRef<Speaker>()
  speaker.current ??= new Speaker(() => redraw(n => n + 1))
  const voice = speaker.current
  const field = useRef<HTMLTextAreaElement>(null), log = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), bar = useRef<HTMLSpanElement>(null)
  const photoPick = useRef<HTMLInputElement>(null), filePick = useRef<HTMLInputElement>(null), snap = useRef<HTMLInputElement>(null)
  const running = useRef<AbortController | null>(null)
  const recording = useRef<Recording | null>(null)
  const alive = useRef(true)
  const lines = useRef(items)
  const bot = bots.find(b => b.bot_id === target)
  const face = bot ?? bots.find(b => b.bot_id === 'cfo_bot') ?? bots[0]

  const add = useCallback((item: Item) => {
    lines.current = [...lines.current, item].slice(-80)
    saved.set(key, { id: chatId.current, items: lines.current })
    if (alive.current) setItems(lines.current)
  }, [key])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      running.current?.abort()
      recording.current?.cancel()
      voice.stop()
    }
  }, [voice])
  const show = useCallback((id: string, list: Item[]) => {
    chatId.current = id
    // The newest part is plenty on screen, and older lines are never sent to the AI.
    lines.current = list.slice(-80)
    saved.set(key, { id, items: lines.current })
    setItems(lines.current)
  }, [key])
  useEffect(() => {
    const id = lastOpen(key)
    if (saved.has(key) || !id) return
    let gone = false
    readChat(scope, id).then(c => { if (!gone && c) show(c.id, c.items) }, () => {}).finally(() => { if (!gone) setLoading(false) })
    return () => { gone = true }
  }, [key, scope, show])
  useEffect(() => {
    if (!draft) return
    setText(draft)
    onDraftUsed?.()
  }, [draft, onDraftUsed])
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text, agreed])
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: still ? 'auto' : 'smooth' })
  }, [items, busy])
  useEffect(() => {
    if (!menu) return
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    addEventListener('pointerdown', down)
    addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', down); removeEventListener('keydown', esc) }
  }, [menu])

  const auto = status.autoCredits?.advisor
  const deepModel = status.models.find(m => m.id === DEEP && m.available)
  const most = photo ? (status.photoCredits ? Math.max(...Object.values(status.photoCredits)) : null)
    : deep && deepModel ? deepModel.credits.advisor.hard
      : auto ? Math.max(0, ...Object.values(auto).map(p => p?.most ?? 0)) || null : null
  const spokenPrice = auto?.easy?.most ?? null
  const soundPrice = file?.sound && status.voice ? Math.max(1, Math.ceil(file.sound.seconds / status.voice.secondsPerCredit)) : 0
  const left = balance && !balance.expired ? balance.remaining : 0
  const canSend = !busy && !loading && !opening && (text.trim() !== '' || !!photo || !!file) && most !== null && mic === 'off'

  const seen = (c?: Partial<Credits>) => {
    if (typeof c?.remaining !== 'number' || typeof c.grant !== 'number') return
    const now: Credits = { grant: c.grant, remaining: c.remaining, used: c.used ?? c.grant - c.remaining, expired: c.expired ?? false, expiresAt: c.expiresAt ?? null, resetsAt: c.resetsAt ?? null }
    balances.set(scope, now)
    if (alive.current) setBalance(now)
  }

  /** One message and its answer. Returns the answer, or the reason there isn't one. */
  const ask = useCallback(async (item: Item, how: { photo?: string; deep?: boolean; spoken?: boolean; most: number }, signal: AbortSignal) => {
    const history: ChatLine[] = recentLines([...lines.current, item].map(i => i.from === 'you' ? { role: 'user' as const, content: i.sent ?? i.text } : { role: 'assistant' as const, content: i.text, advisor: i.who }))
    add(item)
    const r = await askBusinessChat(history, { approved: true, maxCredits: how.most, advisor: target, photo: how.photo, spoken: how.spoken, ...(how.deep ? { model: DEEP, difficulty: 'hard' as const } : how.spoken ? { difficulty: 'easy' as const } : {}) }, signal)
    seen(r.credits)
    if (r.ok) {
      const reply = newId()
      add({ id: reply, from: 'drift', text: r.text, who: r.advisor, role: r.advisorRole, avatar: r.avatar, model: r.modelLabel, cut: r.finishReason === 'length' })
      if (keeping()) {
        setLastOpen(key, chatId.current)
        saveChat({ id: chatId.current, scope, target, items: lines.current.filter(i => !unsaved.has(i.id)), at: Date.now() }).catch(() => { if (alive.current) setNotice('This chat couldn’t be saved on this device, so it will be gone after a refresh. Your browser may be out of space or in a private window.') })
      } else { unsaved.add(item.id); unsaved.add(reply) }
    } else {
      // No answer: take the question back out, so it isn't sent again as part of the next one.
      lines.current = lines.current.filter(i => i.id !== item.id)
      saved.set(key, { id: chatId.current, items: lines.current })
      if (alive.current) setItems(lines.current)
    }
    return r
  }, [add, key, scope, target])

  async function send() {
    if (!canSend || most === null) return
    voice.stop()
    const fallback = file?.sound ? (photo ? 'What do you make of this video?' : 'What stands out in this recording?') : file && photo ? 'What stands out in this file and photo?' : photo ? 'What do you see in this photo?' : 'What stands out in this file?'
    const words = text.trim() || fallback
    const stop = new AbortController()
    running.current = stop
    const before = { text, photo, file }
    setText(''); setPhoto(null); setFile(null); setNotice(''); setBusy(true)
    const putBack = (why: string) => {
      setBusy(false)
      setNotice(why)
      setText(t => t || before.text); setPhoto(p => p ?? before.photo); setFile(f => f ?? before.file)
    }
    if (file?.sound) {
      const heard = await transcribeSpeech(file.sound.wav, true, stop.signal)
      seen(heard.credits)
      if (!alive.current) return
      if (!heard.ok) { running.current = null; return putBack(heard.message) }
      // Kept as words, so trying again doesn't pay for listening twice.
      const said = heard.text ? { ...file, text: `Words spoken in it:\n${heard.text}`, sound: undefined } : null
      if (!said && !photo) { running.current = null; return putBack(`Drift didn’t catch any words in “${file.name}”.`) }
      before.file = said
    }
    const sent = before.file
    const item: Item = { id: newId(), from: 'you', text: words, ...(sent?.text ? { sent: withFile(words, { name: sent.name, text: sent.text, cut: sent.cut }), file: sent.name } : {}), ...(photo ? { photo: photo.url } : {}) }
    const r = await ask(item, { photo: photo?.url, deep: deep && !photo, most }, stop.signal)
    if (!alive.current) return
    running.current = null
    if (r.ok) setBusy(false)
    else putBack(r.message)
    field.current?.focus({ preventScroll: true })
  }

  async function finishRecording() {
    const rec = recording.current
    recording.current = null
    if (!rec) return
    setMic('reading')
    const wav = await rec.stop()
    if (!alive.current) return
    if (!wav) {
      setMic('off')
      return setNotice('That was too short to hear. Try again.')
    }
    const r = await transcribeSpeech(wav, true)
    seen(r.credits)
    if (!alive.current) return
    setMic('off')
    if (!r.ok) return setNotice(r.message)
    if (!r.text) return setNotice('I didn’t catch any words. Try again a little closer to the microphone.')
    // Into the box, not sent: speech recognition makes mistakes, so the person checks it first.
    setText(t => `${t.trimEnd()}${t.trim() ? ' ' : ''}${r.text}`.slice(0, LIMIT))
    field.current?.focus()
  }
  async function toggleMic() {
    if (mic === 'on') return finishRecording()
    if (mic !== 'off' || !status.voice) return
    if (!canRecord()) return setNotice('This browser can’t record sound. You can still type.')
    voice.stop()
    setNotice(''); setHeardFor(0); setMic('starting')
    try {
      const rec = await record({
        maxSeconds: status.voice.maxSeconds,
        onLevel: (level, s) => { bar.current?.style.setProperty('--level', String(level)); setHeardFor(Math.floor(s)) },
        onEnd: () => void finishRecording(),
      })
      if (!alive.current) return rec.cancel()
      recording.current = rec
      setMic('on')
    } catch (e) {
      if (!alive.current) return
      setMic('off')
      setNotice(micProblem(e))
    }
  }
  function cancelMic() {
    recording.current?.cancel()
    recording.current = null
    setMic('off')
  }

  async function takeFile(f: File | undefined | null) {
    if (!f || busy) return
    const mine = ++turn.current
    const over = () => !alive.current || mine !== turn.current
    setNotice(''); setOpening(f.name || 'file')
    try {
      const { openFile } = await import('./files/read.ts')
      const got = await openFile(f, { photos: !!status.photoCredits, voiceSeconds: status.voice?.maxSeconds ?? 0 })
      if (over()) return
      if (got.photo) setPhoto(got.photo)
      if (got.text || got.sound) setFile(got)
      if (got.note) setNotice(got.note)
      field.current?.focus()
    } catch (e) { if (!over()) setNotice((e as Error).message) } finally { if (!over()) setOpening('') }
  }
  async function paste() {
    setMenu(false)
    try {
      const t = await navigator.clipboard.readText()
      if (!t) return setNotice('There is no text to paste.')
      setText(x => (x + t).slice(0, LIMIT))
      field.current?.focus()
    } catch { setNotice('Your browser didn’t allow that. Press and hold in the box, or use Ctrl+V or ⌘V, to paste.') }
  }
  const openCamera = () => {
    setMenu(false)
    // Without a live preview, phones can still open their own camera app.
    if (typeof navigator.mediaDevices?.getUserMedia === 'function') setOpen('camera')
    else snap.current?.click()
  }
  function newChat() {
    voice.stop()
    show(newId(), [])
    setLastOpen(key, null)
    setNotice('')
    field.current?.focus()
  }
  async function openPast(id: string) {
    if (id === chatId.current) return setOpen(null)
    const chat = await readChat(scope, id).catch(() => null)
    if (!alive.current) return
    setOpen(null)
    if (!chat) return setNotice('That chat couldn’t be opened. It may have been deleted in another tab.')
    voice.stop()
    setNotice('')
    setLastOpen(`${scope}:${chat.target}`, id)
    if (chat.target === target) return show(id, chat.items)
    saved.set(`${scope}:${chat.target}`, { id, items: chat.items.slice(-80) })
    onTarget(chat.target)
  }
  /** A deleted chat must not stay on screen, or come back with the next message. */
  function forget(id: string | null) {
    for (const [k, c] of saved) if (k.startsWith(`${scope}:`) && k !== key && (!id || c.id === id)) { saved.delete(k); setLastOpen(k, null) }
    if (!id || id === chatId.current) { voice.stop(); show(newId(), []); setLastOpen(key, null) }
  }
  const agree = () => {
    try { sessionStorage.setItem(CONSENT_KEY, 'yes') } catch { /* asks again next time */ }
    setAgreed(true)
    requestAnimationFrame(() => field.current?.focus())
  }

  const tools: { label: string; icon: ReactNode; run: () => void; off?: boolean }[] = [
    { label: 'Photo', icon: <ImageIcon size={19} aria-hidden />, run: () => { setMenu(false); photoPick.current?.click() }, off: !status.photoCredits },
    { label: 'Camera', icon: <Camera size={19} aria-hidden />, run: openCamera, off: !status.photoCredits },
    { label: 'Attach file', icon: <Paperclip size={19} aria-hidden />, run: () => { setMenu(false); filePick.current?.click() } },
    { label: 'Plugins', icon: <Puzzle size={19} aria-hidden />, run: () => { setMenu(false); setOpen('plugins') } },
    { label: 'Paste', icon: <ClipboardPaste size={19} aria-hidden />, run: () => void paste() },
  ]
  const voiceOff = !status.voice || busy
  const hello = `Hi${name ? ` ${name}` : ''}! 👋`

  return (
    <section className="dchat" aria-label="Chat with Drift">
      <div className="dchat-top">
        <button type="button" disabled={busy || mic !== 'off'} onClick={() => { setMenu(false); setOpen('past') }}><History size={17} aria-hidden />Past chats</button>
        {items.length > 0 && <button type="button" disabled={busy || mic !== 'off'} onClick={newChat}><SquarePen size={16} aria-hidden />New chat</button>}
      </div>
      <div ref={log} className="dchat-log" role="log" aria-label="Conversation" tabIndex={0}>
        {items.length === 0 && !loading && (
          <div className="dchat-hello">
            <span className="dchat-face"><BotAvatar bot={face} size={96} /></span>
            <h2>{hello}</h2>
            <p>{bot ? `I’m your ${bot.role}. What’s going on today?` : 'So good to see you. What are we working on today?'}</p>
          </div>
        )}
        {items.map(i => i.from === 'you' ? (
          <div key={i.id} className="dchat-you">
            {i.photo && <img src={i.photo} alt="Photo you sent" />}
            {i.file && <span className="dchat-chip"><FileText size={15} aria-hidden /><span className="dchat-file">{i.file}</span></span>}
            <p>{i.text}</p>
            <div className="dchat-acts"><CopyText text={i.text} /></div>
          </div>
        ) : (
          <div key={i.id} className="dchat-drift">
            <div className="dchat-who"><BotAvatar bot={bots.find(b => b.bot_id === i.avatar) ?? face} size={34} /><strong>{i.role}</strong></div>
            <p>{i.text}</p>
            {i.cut && <p className="dchat-small">This answer reached its length limit. Ask “go on” for the rest.</p>}
            <div className="dchat-acts">
              <CopyText text={i.text} />
              {voice.available && (voice.id === i.id ? <>
                {voice.state === 'playing'
                  ? <button type="button" aria-label="Pause reading aloud" title="Pause" onClick={() => voice.pause()}><Pause size={17} aria-hidden /></button>
                  : <button type="button" aria-label="Continue reading aloud" title="Continue" onClick={() => voice.resume()}><Play size={17} aria-hidden /></button>}
                <button type="button" aria-label="Stop reading aloud" title="Stop" onClick={() => voice.stop()}><Square size={14} fill="currentColor" aria-hidden /></button>
              </> : <button type="button" aria-label="Read aloud" title="Read aloud" onClick={() => void voice.play(i.id, i.text)}><Volume2 size={18} aria-hidden /></button>)}
              {i.model && <span className="dchat-small">AI · {i.model}</span>}
            </div>
          </div>
        ))}
        {busy && <div className="dchat-wait" role="status"><BotAvatar bot={face} size={42} state="thinking" /><span>{deep ? 'Thinking it through' : 'Thinking'}</span><i /><i /><i /></div>}
      </div>

      <div className="dchat-foot">
        {notice && <p className="dchat-notice" role="alert"><span>{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X size={16} aria-hidden /></button></p>}
        {!agreed ? (
          <div className="dchat-agree">
            <h3>Before we chat</h3>
            <p>What you send here (messages, and any photo, file or recording you add) goes to Cloudflare’s AI to be answered. It uses your free trial credits. {balance ? creditText(balance) : ''} There is nothing to buy.</p>
            <p>AI can be wrong. Check important numbers, and leave out passwords and customers’ private details.</p>
            <button type="button" className="dchat-main" onClick={agree}>Got it, let’s chat</button>
          </div>
        ) : (
          <div ref={box} className="dchat-box" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void takeFile(e.dataTransfer.files[0]) }}>
            {(photo || file || opening) && <div className="dchat-tray">
              {photo && <span className="dchat-thumb"><img src={photo.url} alt="Photo ready to send" /><button type="button" aria-label="Remove photo" onClick={() => setPhoto(null)}><X size={14} aria-hidden /></button></span>}
              {file && <span className="dchat-chip"><FileText size={15} aria-hidden /><span className="dchat-file">{file.name}</span>{file.about && <span className="dchat-small">{file.about}</span>}<button type="button" aria-label="Remove file" onClick={() => setFile(null)}><X size={14} aria-hidden /></button></span>}
              {opening && <span className="dchat-chip" role="status"><FileText size={15} aria-hidden /><span className="dchat-file">Opening {opening}…</span><button type="button" aria-label="Stop opening" onClick={() => { turn.current++; setOpening('') }}><X size={14} aria-hidden /></button></span>}
            </div>}
            {mic === 'off' ? (
              <textarea ref={field} rows={1} value={text} maxLength={LIMIT} aria-label={bot ? `Message ${bot.name}` : 'Message Drift'} placeholder={bot ? `Message ${bot.name}` : 'Ask Drift anything'}
                onChange={e => setText(e.target.value)}
                onPaste={e => { const f = e.clipboardData.files[0]; if (f && !e.clipboardData.getData('text/plain')) { e.preventDefault(); void takeFile(f) } }}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); void send() } }} />
            ) : (
              <div className="dchat-rec" role="status">
                <span ref={bar} className="dchat-level" aria-hidden />
                <span>{mic === 'starting' ? 'Starting the microphone…' : mic === 'reading' ? 'Writing down what you said…' : 'Listening. Tap the tick when you’re done.'}</span>
                {mic === 'on' && <><time aria-hidden>0:{String(heardFor).padStart(2, '0')}</time><button type="button" aria-label="Discard recording" onClick={cancelMic}><X size={18} aria-hidden /></button></>}
              </div>
            )}
            <div className="dchat-row">
              <button type="button" className="dchat-plus" aria-label="Add photo, file or plugin" aria-expanded={menu} disabled={mic !== 'off'} onClick={() => setMenu(m => !m)}><Plus size={21} aria-hidden /></button>
              <div className="dchat-tools" data-open={menu}>
                {tools.map(t => <button key={t.label} type="button" title={t.label} disabled={t.off || mic !== 'off'} onClick={t.run}>{t.icon}<span>{t.label}</span></button>)}
              </div>
              {deepModel && <button type="button" className="dchat-deep" aria-pressed={deep && !photo} disabled={!!photo || mic !== 'off'} title={photo ? 'Deep think can’t be used with a photo yet' : `Stronger thinking for big decisions, ${plural(deepModel.credits.advisor.hard)} each`} onClick={() => setDeep(d => !d)}><Brain size={17} aria-hidden /><span>Deep think</span></button>}
              <span className="dchat-gap" />
              <button type="button" aria-label={mic === 'on' ? 'Finish recording' : 'Speak instead of typing'} title={mic === 'on' ? 'Finish' : 'Microphone'} data-on={mic === 'on'} disabled={(voiceOff && mic === 'off') || mic === 'starting' || mic === 'reading'} onClick={() => void toggleMic()}>{mic === 'on' ? <Check size={20} aria-hidden /> : <Mic size={20} aria-hidden />}</button>
              <button type="button" aria-label="Start a voice call" title="Call" disabled={voiceOff || mic !== 'off' || spokenPrice === null} onClick={() => { voice.stop(); setMenu(false); setNotice(''); if (canRecord() && voice.available) setOpen('call'); else setNotice('This browser can’t do voice calls. You can still type.') }}><AudioLines size={20} aria-hidden /></button>
              {busy
                ? <button type="button" className="dchat-send" aria-label="Stop answering" title="Stop" onClick={() => running.current?.abort()}><Square size={14} fill="currentColor" aria-hidden /></button>
                : <button type="button" className="dchat-send" aria-label="Send" title="Send" disabled={!canSend} onClick={() => void send()}><ArrowUp size={20} aria-hidden /></button>}
            </div>
          </div>
        )}
        {agreed && <p className="dchat-small dchat-cost">{most === null ? 'No AI model is available right now.' : <>Up to {plural(most)} a message{balance ? ` · ${left} left` : ''}{soundPrice > 0 && ` · ${plural(soundPrice)} more to listen to ${photo ? 'the video' : 'the recording'}`} · AI can be wrong, so check important numbers</>}</p>}
      </div>

      <input ref={photoPick} type="file" accept="image/*" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={snap} type="file" accept="image/*" capture="environment" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={filePick} type="file" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
      {open === 'past' && <HistoryDialog scope={scope} bots={bots} now={items.length ? chatId.current : ''} onOpen={id => void openPast(id)} onGone={forget} onClose={() => setOpen(null)} />}
      {open === 'camera' && <CameraDialog onClose={() => setOpen(null)} onPhoto={p => { setPhoto(p); setOpen(null); requestAnimationFrame(() => field.current?.focus()) }} onUseApp={() => { setOpen(null); snap.current?.click() }} />}
      {open === 'plugins' && <PluginDialog onClose={() => setOpen(null)} onUse={t => { setText(x => `${x.trimEnd()}${x.trim() ? '\n' : ''}${t} `.slice(0, LIMIT)); setOpen(null); requestAnimationFrame(() => field.current?.focus()) }} />}
      {open === 'call' && status.voice && spokenPrice !== null && <CallScreen bot={face} title={bot?.role ?? 'Drift'} speaker={voice} voice={status.voice} answerCredits={spokenPrice} left={balance ? left : null}
        onCredits={seen}
        answer={(words, signal) => ask({ id: newId(), from: 'you', text: words }, { spoken: true, most: spokenPrice }, signal)}
        onClose={() => setOpen(null)} />}
    </section>
  )
}

function CopyText({ text }: { text: string }) {
  const [state, setState] = useState<'' | 'Copied' | 'Couldn’t copy'>('')
  useEffect(() => {
    if (!state) return
    const t = setTimeout(() => setState(''), 1800)
    return () => clearTimeout(t)
  }, [state])
  return <button type="button" aria-label="Copy" title="Copy" onClick={async () => { try { await navigator.clipboard.writeText(text); setState('Copied') } catch { setState('Couldn’t copy') } }}>
    {state === 'Copied' ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}<span role="status" className="dchat-small">{state}</span>
  </button>
}
