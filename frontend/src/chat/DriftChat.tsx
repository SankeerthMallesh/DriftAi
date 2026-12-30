import { ArrowUp, AudioLines, Brain, Camera, ChartSpline, Check, ClipboardPaste, Copy, FileText, Image as ImageIcon, Mic, Paperclip, Pause, Pencil, Play, Plus, Puzzle, RotateCcw, Square, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth.tsx'
import BotAvatar, { useTeamLooks } from '../BotAvatar.tsx'
import type { Bot, BotId } from '../types.ts'
import { askBusinessChat, creditText, transcribeSpeech, type AiStatus, type ChatLine, type ChatResult, type Credits } from '../intelligence/workersAi.ts'
import { readMe } from './about.ts'
import { earlier, MAX_DEEP_MESSAGE, MAX_MESSAGE, recentLines, withFile, withProject, type Photo } from './attach.ts'
import { numbersText, setSharing, sharing, smallTalk, type Numbers } from './numbers.ts'
import Rich from './Rich.tsx'
import { STARTERS } from './starters.ts'
import type { Opened } from './files/read.ts'
import CallScreen from './CallScreen.tsx'
import CameraDialog from './CameraDialog.tsx'
import { keeping, readChat, readFiles, saveChat, type Item, type Project } from './history.ts'
import { isDeleted, isOpen, linesOf, runningOf, setDraft as keepDraft, setLastOpen, setLines, setRunning, takeDraft, takeStray, setStray, watchOpen } from './open.ts'
import PluginDialog from './PluginDialog.tsx'
import { canRecord, micProblem, record, type Recording } from './recorder.ts'
import { Speaker } from './speaker.ts'
import './chat.css'

const LIMIT = 4000
const DEEP = 'qwen3.8-27b'
const consentKey = (scope: string) => `drift-chat-consent:v2:${scope}`

/** Messages sent while saving was off. They stay unsaved if it is turned back on. */
const unsaved = new Set<string>()
const balances = new Map<string, Credits>()
const newId = () => crypto.randomUUID()
const plural = (n: number) => `${n} credit${n === 1 ? '' : 's'}`

/** Asked once for each account in a tab. One person's yes is not the next person's. */
function readConsent(scope: string) { try { return sessionStorage.getItem(consentKey(scope)) === 'yes' } catch { return false } }

export interface DriftChatProps {
  status: AiStatus
  bots: Bot[]
  target: BotId | 'auto'
  /** Keeps each account's chats apart. */
  scope: string
  id: string
  project: Project | null
  /** The Workspace's numbers, or null when nobody has filled them in. */
  numbers: Numbers | null
  /** False until the saved projects are known, so a message never goes out without its project. */
  ready: boolean
  /** Words to start the box with, for example a question asked on the dashboard. */
  draft?: string
  onDraftUsed?: () => void
  /** The newest credit count, so the rest of the workspace knows when the AI can't answer. */
  onCredits?: (credits: Credits) => void
  /** Hands the unsent words to the team that answers on this device, for free. */
  onTeam?: (words: string) => void
  /** A chat brought back by a refresh says who it was with. */
  onTarget: (target: BotId | 'auto') => void
  /** Asked for from the side panel. */
  showPlugins: boolean
  onPluginsShown: () => void
}

const REFUSALS = ['credits_used_up', 'credits_expired', 'shared_limit', 'personal_daily_limit', 'model_unavailable']

export default function DriftChat({ status, bots, target, scope, id, project, numbers, ready, draft = '', onDraftUsed, onCredits, onTeam, onTarget, showPlugins, onPluginsShown }: DriftChatProps) {
  const name = useAuth().user?.name.trim().split(/\s+/)[0].slice(0, 24)
  const { nameOf } = useTeamLooks()
  const [items, setItems] = useState<Item[]>(() => linesOf(id))
  /** True while a refresh is bringing the last chat back. */
  const [loading, setLoading] = useState(() => !isOpen(id))
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [file, setFile] = useState<Opened | null>(null)
  /** The file being opened, if any. */
  const [opening, setOpening] = useState('')
  const turn = useRef(0)
  const [deep, setDeep] = useState(false)
  const [share, setShare] = useState(() => sharing(scope))
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(() => !!runningOf(id))
  const [notice, setNotice] = useState('')
  /** The last answer was refused for a reason the free team on this device doesn't have. */
  const [refused, setRefused] = useState(false)
  const [agreed, setAgreed] = useState(() => readConsent(scope))
  const [balance, setBalance] = useState<Credits | null>(() => balances.get(scope) ?? status.credits)
  const [menu, setMenu] = useState(false)
  const [open, setOpen] = useState<'camera' | 'plugins' | 'call' | null>(null)
  const [mic, setMic] = useState<'off' | 'starting' | 'on' | 'reading'>('off')
  const [heardFor, setHeardFor] = useState(0)
  const [, redraw] = useState(0)
  const speaker = useRef<Speaker>()
  speaker.current ??= new Speaker(() => redraw(n => n + 1))
  const voice = speaker.current
  const field = useRef<HTMLTextAreaElement>(null), log = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), bar = useRef<HTMLSpanElement>(null)
  const photoPick = useRef<HTMLInputElement>(null), filePick = useRef<HTMLInputElement>(null), snap = useRef<HTMLInputElement>(null)
  const recording = useRef<Recording | null>(null)
  const alive = useRef(true)
  const typed = useRef(text)
  typed.current = text
  const bot = bots.find(b => b.bot_id === target)
  const face = bot ?? bots.find(b => b.bot_id === 'cfo_bot') ?? bots[0]

  useEffect(() => {
    alive.current = true
    const update = () => {
      setItems(linesOf(id))
      setBusy(!!runningOf(id))
      const back = takeDraft(id) ?? (!typed.current && isOpen(id) && !linesOf(id).length ? takeStray(scope) : undefined)
      if (back) { setText(t => t || back.text); if (back.notice) setNotice(back.notice) }
    }
    update()
    const stop = watchOpen(update)
    return () => {
      stop()
      alive.current = false
      keepDraft(id, typed.current)
      recording.current?.cancel()
      voice.stop()
    }
  }, [id, scope, voice])
  useEffect(() => {
    if (isOpen(id)) return
    let gone = false
    readChat(scope, id).then(c => { if (!gone) { setLines(id, c?.items ?? []); if (c) onTarget(c.target) } }, () => { if (!gone) setLines(id, []) }).finally(() => { if (!gone) setLoading(false) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, scope])
  useEffect(() => { if (showPlugins) { setOpen('plugins'); onPluginsShown() } }, [showPlugins, onPluginsShown])
  useEffect(() => {
    if (!draft) return
    // Added below anything already typed here, never over it.
    setText(t => !t.trim() || t === draft ? draft : t.endsWith(`\n${draft}`) ? t : `${t.trimEnd()}\n${draft}`)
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
  const mostFor = (withPhoto: boolean) => withPhoto ? (status.photoCredits ? Math.max(...Object.values(status.photoCredits)) : null)
    : deep && deepModel ? deepModel.credits.advisor.hard
      : auto ? Math.max(0, ...Object.values(auto).map(p => p?.most ?? 0)) || null : null
  const most = mostFor(!!photo)
  const spokenPrice = auto?.easy?.most ?? null
  const soundPrice = file?.sound && status.voice ? Math.max(1, Math.ceil(file.sound.seconds / status.voice.secondsPerCredit)) : 0
  const left = balance && !balance.expired ? balance.remaining : 0
  const canSend = !busy && !loading && ready && !opening && (text.trim() !== '' || !!photo || !!file) && most !== null && mic === 'off'

  const seen = (c?: Partial<Credits>) => {
    if (typeof c?.remaining !== 'number' || typeof c.grant !== 'number') return
    const now: Credits = { grant: c.grant, remaining: c.remaining, used: c.used ?? c.grant - c.remaining, expired: c.expired ?? false, expiresAt: c.expiresAt ?? null, resetsAt: c.resetsAt ?? null }
    balances.set(scope, now)
    onCredits?.(now)
    if (alive.current) setBalance(now)
  }

  /** One message and its answer. Returns the answer, or the reason there isn't one. */
  const ask = useCallback(async (item: Item, how: { photo?: string; deep?: boolean; spoken?: boolean; most: number }, signal: AbortSignal) => {
    const all = [...linesOf(id), item]
    setLines(id, all)
    const files = project?.files?.length ? await readFiles(project.id).catch(() => null) : []
    const before = all.filter(i => i.from === 'you' && i !== item).at(-1)?.text ?? ''
    const max = how.deep ? MAX_DEEP_MESSAGE : MAX_MESSAGE
    const me = readMe(scope), chat = smallTalk(item.text)
    const facts = numbers && share && !chat ? numbersText(numbers, item.text) : ''
    const lines: ChatLine[] = all.map(i => i.from === 'you' ? { role: 'user' as const, content: i.sent ?? i.text } : { role: 'assistant' as const, content: i.text, advisor: i.who })
    const build = (old: string) => {
      const made = withProject(item.sent ?? item.text, !!item.sent, project, files ?? [], `${item.text}\n${before}`, [me && `What the owner asked Drift to remember about them:\n${me}`, facts, old], max)
      return { ...made, history: recentLines([...lines.slice(0, -1), { role: 'user' as const, content: made.content }], max + 500) }
    }
    let newest = build('')
    // Lines that no longer fit still count: the parts that match the question come along.
    const dropped = chat ? 0 : lines.length - newest.history.length
    if (dropped > 0) newest = build(earlier(all.slice(0, dropped).map((i, n) => ({ role: lines[n].role, content: i.text })), `${item.text}\n${before}`))
    const history = newest.history
    const r: ChatResult = !files ? { ok: false, error: 'files', message: 'This project’s files couldn’t be opened, so nothing was sent. Try again, or refresh the page.' }
      : signal.aborted ? { ok: false, error: 'canceled', message: 'Stopped. Nothing was sent.' } : await askBusinessChat(history, { approved: true, maxCredits: how.most, advisor: target, photo: how.photo, spoken: how.spoken, ...(how.deep ? { model: DEEP, difficulty: 'hard' as const } : how.spoken ? { difficulty: 'easy' as const } : {}) }, signal)
    seen(r.credits)
    if (alive.current) setRefused(!r.ok && REFUSALS.includes(r.error))
    if (r.ok) {
      const reply = newId()
      setLines(id, [...linesOf(id), { id: reply, from: 'drift', text: r.text, who: r.advisor, role: r.advisorRole, avatar: r.avatar, model: r.modelLabel, cut: r.finishReason === 'length', ...(newest.used.length ? { used: newest.used } : {}), ...(newest.sent[1] ? { numbers: true } : {}) }])
      if (!keeping(scope)) { unsaved.add(item.id); unsaved.add(reply) }
      else if (!isDeleted(id)) {
        if (alive.current) setLastOpen(scope, id)
        saveChat({ id, scope, target, project: project?.id, items: linesOf(id).filter(i => !unsaved.has(i.id)), at: Date.now() }).catch(() => { if (alive.current) setNotice('This chat couldn’t be saved on this device, so it will be gone after a refresh. Your browser may be out of space or in a private window.') })
      }
      // No answer: take the question back out, so it isn't sent again as part of the next one.
    } else setLines(id, linesOf(id).filter(i => i.id !== item.id))
    // Think longer sets aside much more of the day's allowance, so ordinary answers may still work.
    if (!r.ok && how.deep && r.error === 'personal_daily_limit') return { ...r, message: 'Think longer needs more of today’s free allowance than you have left. Switch it off to keep chatting, or try it again tomorrow.' }
    return r
  }, [id, project, numbers, share, scope, target])

  /** Answers the last question again, or a new wording of it. The new pair takes the old one's place. */
  async function again(words?: string) {
    const all = linesOf(id), at = all.map(i => i.from).lastIndexOf('you'), old = all[at]
    const price = mostFor(!!old?.photo)
    if (!old || busy || !ready || mic !== 'off') return
    if (price === null) return setNotice('No AI model is available for this right now.')
    voice.stop(); setNotice('')
    const text = words ?? old.text, cut = old.sent?.lastIndexOf('\nQuestion:\n') ?? -1
    const item: Item = { ...old, id: newId(), text, replaces: all.slice(at).map(i => i.id), ...(old.sent && words !== undefined ? { sent: `${old.sent.slice(0, cut)}\nQuestion:\n${text}` } : {}) }
    const stop = new AbortController()
    setLines(id, all.slice(0, at))
    setRunning(id, stop)
    const r = await ask(item, { photo: old.photo, deep: deep && !old.photo, most: price }, stop.signal)
    // It didn't work, so what was there stays there.
    if (!r.ok) { setLines(id, all); if (alive.current) setNotice(r.message); else keepDraft(id, words ?? '', r.message) }
    setRunning(id, null)
    if (alive.current) {
      if (!r.ok && words !== undefined) { setText(t => t || words); setEditing(true) }
      field.current?.focus({ preventScroll: true })
    }
  }
  const stopEditing = () => { setEditing(false); setText('') }

  /** Carries on with an answer that was cut off. Anything in the box stays there. */
  async function goOn() {
    const price = mostFor(false)
    if (busy || !ready || price === null) return
    setNotice('')
    const stop = new AbortController()
    setRunning(id, stop)
    const r = await ask({ id: newId(), from: 'you', text: 'Go on from where you stopped.' }, { deep, most: price }, stop.signal)
    if (!r.ok) { if (alive.current) setNotice(r.message); else keepDraft(id, '', r.message) }
    setRunning(id, null)
  }

  async function send() {
    if (!canSend || most === null) return
    if (editing) {
      const words = text.trim()
      if (!words) return
      setText(''); setEditing(false)
      return again(words)
    }
    voice.stop()
    const fallback = file?.sound ? (photo ? 'What do you make of this video?' : 'What stands out in this recording?') : file && photo ? 'What stands out in this file and photo?' : photo ? 'What do you see in this photo?' : 'What stands out in this file?'
    const words = text.trim() || fallback
    const stop = new AbortController()
    setRunning(id, stop)
    const before = { text, photo, file }
    setText(''); setPhoto(null); setFile(null); setNotice('')
    const putBack = (why: string) => {
      setRunning(id, null)
      // They moved on: it waits in that chat's box.
      if (!alive.current) return linesOf(id).length || isDeleted(id) ? keepDraft(id, before.text, why) : setStray(scope, before.text, why)
      setNotice(why)
      setText(t => t || before.text); setPhoto(p => p ?? before.photo); setFile(f => f ?? before.file)
    }
    if (file?.sound) {
      const heard = await transcribeSpeech(file.sound.wav, true, stop.signal)
      seen(heard.credits)
      if (!heard.ok) return putBack(heard.message)
      // Kept as words, so trying again doesn't pay for listening twice.
      const said = heard.text ? { ...file, text: `Words spoken in it:\n${heard.text}`, sound: undefined } : null
      if (!said && !photo) return putBack(`Drift didn’t catch any words in “${file.name}”.`)
      before.file = said
    }
    const sent = before.file
    const item: Item = { id: newId(), from: 'you', text: words, ...(sent?.text ? { sent: withFile(words, { name: sent.name, text: sent.text, cut: sent.cut }, deep && !photo ? MAX_DEEP_MESSAGE : MAX_MESSAGE), file: sent.name } : {}), ...(photo ? { photo: photo.url } : {}) }
    const r = await ask(item, { photo: photo?.url, deep: deep && !photo, most }, stop.signal)
    if (r.ok) setRunning(id, null)
    else putBack(r.message)
    if (alive.current) field.current?.focus({ preventScroll: true })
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
    if (editing) stopEditing()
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
  const agree = () => {
    try { sessionStorage.setItem(consentKey(scope), 'yes') } catch { /* asks again next time */ }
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
  const lastYou = items.map(i => i.from).lastIndexOf('you')
  const hello = `Hi${name ? ` ${name}` : ''}! 👋`

  return (
    <section className="dchat" aria-label="Chat with Drift">
      <div ref={log} className="dchat-log" role="log" aria-label="Conversation" tabIndex={0}>
        {items.length === 0 && !loading && (
          <div className="dchat-hello">
            <span className="dchat-face"><BotAvatar bot={face} size={96} /></span>
            <h2>{hello}</h2>
            <p>{bot ? `I’m your ${bot.role}. What’s going on today?` : 'So good to see you. What are we working on today?'}</p>
            {project && <p className="dchat-small">In {project.name}{!!project.files?.length && ` · ${project.files.length} file${project.files.length === 1 ? '' : 's'}`}</p>}
            {agreed && <div className="dchat-starters">{STARTERS[target].map(q => <button key={q} type="button" onClick={() => { setText(q); field.current?.focus() }}>{q}</button>)}</div>}
          </div>
        )}
        {items.map((i, n) => i.from === 'you' ? (
          <div key={i.id} className="dchat-you">
            {i.photo && <img src={i.photo} alt="Photo you sent" />}
            {i.file && <span className="dchat-chip"><FileText size={15} aria-hidden /><span className="dchat-file">{i.file}</span></span>}
            <p>{i.text}</p>
            <div className="dchat-acts"><CopyText text={i.text} />{n === lastYou && !busy && mic === 'off' && <button type="button" aria-label="Edit message" title="Edit" onClick={() => { setEditing(true); setPhoto(null); setFile(null); setText(i.text); field.current?.focus() }}><Pencil size={16} aria-hidden /></button>}</div>
          </div>
        ) : (
          <div key={i.id} className="dchat-drift">
            <div className="dchat-who"><BotAvatar bot={bots.find(b => b.bot_id === i.avatar) ?? face} size={34} /><strong>{i.role}</strong></div>
            <Rich text={i.text} />
            {i.cut && (n === items.length - 1 && !busy ? <button type="button" className="dchat-more" onClick={() => void goOn()}>Go on</button> : <p className="dchat-small">This answer reached its length limit.</p>)}
            <div className="dchat-acts">
              <CopyText text={i.text} />
              {voice.available && (voice.id === i.id ? <>
                {voice.state === 'playing'
                  ? <button type="button" aria-label="Pause reading aloud" title="Pause" onClick={() => voice.pause()}><Pause size={17} aria-hidden /></button>
                  : <button type="button" aria-label="Continue reading aloud" title="Continue" onClick={() => voice.resume()}><Play size={17} aria-hidden /></button>}
                <button type="button" aria-label="Stop reading aloud" title="Stop" onClick={() => voice.stop()}><Square size={14} fill="currentColor" aria-hidden /></button>
              </> : <button type="button" aria-label="Read aloud" title="Read aloud" onClick={() => void voice.play(i.id, i.text)}><Volume2 size={18} aria-hidden /></button>)}
              {n === items.length - 1 && n > lastYou && lastYou >= 0 && !busy && <button type="button" aria-label="Try again" title={`Try again, up to ${plural(mostFor(!!items[lastYou].photo) ?? 0)}`} onClick={() => void again()}><RotateCcw size={16} aria-hidden /></button>}
              {i.model && <span className="dchat-small">AI · {i.model}</span>}
            </div>
            {i.numbers && <p className="dchat-small dchat-used"><ChartSpline size={13} aria-hidden /><span>Drift had your Workspace numbers</span></p>}
            {!!i.used?.length && <p className="dchat-small dchat-used"><FileText size={13} aria-hidden /><span>Drift was given parts of {i.used.join(', ')}</span></p>}
          </div>
        ))}
        {busy && <div className="dchat-wait" role="status"><BotAvatar bot={face} size={42} state="thinking" /><span>{deep ? 'Thinking it through' : 'Thinking'}</span><i /><i /><i /></div>}
      </div>

      <div className="dchat-foot">
        {notice && <p className="dchat-notice" role="alert"><span>{notice}{onTeam && (refused || (balance && left < 1)) && <> <button type="button" className="dchat-toteam" onClick={() => onTeam(text)}>Ask the team on this device, free</button></>}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X size={16} aria-hidden /></button></p>}
        {!agreed ? (
          <div className="dchat-agree">
            <h3>Before we chat</h3>
            <p>What you send here (messages, and any photo, file or recording you add) goes to Cloudflare’s AI to be answered. It uses your free trial credits. {balance ? creditText(balance) : ''} There is nothing to buy.</p>
            <p>Your advisors also get anything you asked Drift to remember{numbers ? ', and the numbers in your Workspace. You can switch the numbers off under the message box' : ''}.</p>
            <p>AI can be wrong. Check important numbers, and leave out passwords and customers’ private details.</p>
            <button type="button" className="dchat-main" onClick={agree}>Got it, let’s chat</button>
          </div>
        ) : (
          <div ref={box} className="dchat-box" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void takeFile(e.dataTransfer.files[0]) }}>
            {editing && <div className="dchat-tray"><span className="dchat-chip"><Pencil size={14} aria-hidden /><span className="dchat-file">Editing your last message</span><button type="button" aria-label="Stop editing" onClick={stopEditing}><X size={14} aria-hidden /></button></span></div>}
            {(photo || file || opening) && <div className="dchat-tray">
              {photo && <span className="dchat-thumb"><img src={photo.url} alt="Photo ready to send" /><button type="button" aria-label="Remove photo" onClick={() => setPhoto(null)}><X size={14} aria-hidden /></button></span>}
              {file && <span className="dchat-chip"><FileText size={15} aria-hidden /><span className="dchat-file">{file.name}</span>{file.about && <span className="dchat-small">{file.about}</span>}<button type="button" aria-label="Remove file" onClick={() => setFile(null)}><X size={14} aria-hidden /></button></span>}
              {opening && <span className="dchat-chip" role="status"><FileText size={15} aria-hidden /><span className="dchat-file">Opening {opening}…</span><button type="button" aria-label="Stop opening" onClick={() => { turn.current++; setOpening('') }}><X size={14} aria-hidden /></button></span>}
            </div>}
            {mic === 'off' ? (
              <textarea ref={field} rows={1} value={text} maxLength={LIMIT} aria-label={bot ? `Message ${nameOf(bot.bot_id)}` : 'Message Drift'} placeholder={bot ? `Message ${nameOf(bot.bot_id)}` : 'Ask Drift anything'}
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
              {deepModel && <button type="button" className="dchat-deep" aria-pressed={deep && !photo} disabled={!!photo || mic !== 'off'} title={photo ? 'Think longer can’t be used with a photo yet' : `Stronger thinking for big decisions, ${plural(deepModel.credits.advisor.hard)} each`} onClick={() => setDeep(d => !d)}><Brain size={17} aria-hidden /><span>Think longer</span></button>}
              <span className="dchat-gap" />
              <button type="button" aria-label={mic === 'on' ? 'Finish recording' : 'Speak instead of typing'} title={mic === 'on' ? 'Finish' : 'Microphone'} data-on={mic === 'on'} disabled={(voiceOff && mic === 'off') || mic === 'starting' || mic === 'reading'} onClick={() => void toggleMic()}>{mic === 'on' ? <Check size={20} aria-hidden /> : <Mic size={20} aria-hidden />}</button>
              <button type="button" aria-label="Start a voice call" title="Call" disabled={voiceOff || mic !== 'off' || spokenPrice === null} onClick={() => { voice.stop(); setMenu(false); setNotice(''); if (canRecord() && voice.available) setOpen('call'); else setNotice('This browser can’t do voice calls. You can still type.') }}><AudioLines size={20} aria-hidden /></button>
              {busy
                ? <button type="button" className="dchat-send" aria-label="Stop answering" title="Stop" onClick={() => runningOf(id)?.abort()}><Square size={14} fill="currentColor" aria-hidden /></button>
                : <button type="button" className="dchat-send" aria-label="Send" title="Send" disabled={!canSend} onClick={() => void send()}><ArrowUp size={20} aria-hidden /></button>}
            </div>
          </div>
        )}
        {agreed && <p className="dchat-small dchat-cost">{most === null ? 'No AI model is available right now.' : <>Up to {plural(most)} a message{balance ? ` · ${left} left` : ''}{soundPrice > 0 && ` · ${plural(soundPrice)} more to listen to ${photo ? 'the video' : 'the recording'}`} · AI can be wrong, so check important numbers</>}{numbers && <> · <button type="button" aria-pressed={share} onClick={() => { setSharing(scope, !share); setShare(!share) }}>My numbers: {share ? 'on' : 'off'}</button></>}</p>}
      </div>

      <input ref={photoPick} type="file" accept="image/*" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={snap} type="file" accept="image/*" capture="environment" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={filePick} type="file" hidden onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = '' }} />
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
