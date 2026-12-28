import { Menu, Palette, SquarePen, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ADVISORS } from './advisors'
import BotAvatar, { useTeamLooks } from './BotAvatar'
import { businessTurn } from './businessChat'
import ChatGalaxy from './ChatGalaxy'
import DriftLogo from './DriftLogo'
import { ChatSheet, type SheetView } from './intelligence/chat/ChatSheet'
import { Composer, type MicState } from './intelligence/chat/Composer'
import { getStatus, nextStep, NOT_READY, sendClip, sendMessage } from './intelligence/chat/chatApi.ts'
import { MAX_CHARS, MAX_PLUGINS_PER_MESSAGE, PLUGIN_IDS, type ChatRequest, type ChatResult, type ChatStatus, type ChatTarget, type Credits, type PluginCard, type PluginId } from './intelligence/chat/contract.ts'
import { intensityFor } from './intelligence/chat/intensity.ts'
import { choosePlugins, pluginOf, PluginProblem, runPlugin } from './intelligence/chat/plugins.ts'
import { canRecord, startRecording, type Recording } from './intelligence/chat/recorder.ts'
import { clock, closedWhy, credits as creditsText, standing } from './intelligence/chat/say.ts'
import { byDay, loadAgreed, loadConversations, loadPrefs, loadShared, messagesFor, peek, readPlan, saveAgreed, saveConversations, savePrefs, saveTarget, titleFrom, type Agreed, type Conversation, type Item, type Prefs } from './intelligence/chat/store.ts'
import { Thread, useStickToEnd, type Pending } from './intelligence/chat/Thread'
import { PhotoProblem, prepareJpeg, type PreparedPhoto } from './sites/photo.ts'
import { toBase64 } from './sites/client.ts'
import { sharing } from './chat/numbers.ts'
import { choose } from './skills/library.ts'
import { readSkills, switchedOn } from './skills/store.ts'
import { lastBasis } from './supplied'
import type { Bot, BotId } from './types'
import WorkspaceRail from './WorkspaceRail'
import './workspace-rail.css'
import './advisor-chat.css'

type Props = {
  bots: Bot[]
  target: ChatTarget | null
  select: (id: ChatTarget | null) => void
  onCustomize: (id: BotId) => void
  onWebsite: () => void
  onSignIn?: () => void
  /** Whose chats these are. Guests on one browser share a scope. */
  scope?: string
}
type Photo = { id: string; ready: PreparedPhoto; url: string }
type Hint = { text: string; undo?: () => void } | null
type Retry = { chat: string; requestId: string; request: ChatRequest }

const id = (): string => crypto.randomUUID()
/** React 18 has no `inert` prop, but passes the attribute through. */
const inert = (on: boolean) => on ? { inert: '' } as object : {}
const ALL_ON = Object.fromEntries(PLUGIN_IDS.map(p => [p, true])) as Record<PluginId, boolean>
const STARTERS = [
  ['Pick a priority', 'What should I work on first this week?'],
  ['Win people back', 'How do I get customers to come back without cutting prices?'],
  ['Answer a review', 'Write a reply to a customer who left a bad review about slow service.'],
  ['Work out a profit', ADVISORS.finance_bot.ask[0]],
] as const

/** The business chat. One screen for free chat, the whole Team, or one advisor, with past chats beside it. */
export default function AdvisorChat(props: Props) {
  const [at, setAt] = useState<string | null>(null)
  if (props.target === null) return null
  return createPortal(<Room key={props.scope ?? 'guest'} {...props} target={props.target} at={at} setAt={setAt} />, document.getElementById('root')!)
}

function Room({ bots, target, select, onCustomize, onWebsite, onSignIn, scope = 'guest', at, setAt }: Props & { target: ChatTarget; at: string | null; setAt: (id: string | null) => void }) {
  const { nameOf } = useTeamLooks()
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null), box = useRef<HTMLTextAreaElement>(null), dock = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null)
  const abort = useRef<AbortController | null>(null), recording = useRef<Recording | null>(null), micRun = useRef(0)
  const thumbs = useRef(new Map<string, string[]>()), sentPhotos = useRef(new Map<string, Photo[]>()), retry = useRef<Retry | null>(null)
  const [chats, setChats] = useState(() => loadConversations(scope))
  const latest = useRef(chats), kept = useRef(true)
  const [status, setStatus] = useState<ChatStatus | null>(null)
  const checking = useRef<Promise<ChatStatus> | null>(null)
  const [credits, setCredits] = useState<Credits | null>(null)
  const [prefs, setPrefs] = useState(() => loadPrefs(scope)), [agreed, setAgreed] = useState(() => loadAgreed(scope))
  const agreedNow = useRef(agreed)
  const [text, setText] = useState(''), [spoken, setSpoken] = useState(false), [photos, setPhotos] = useState<Photo[]>([]), [preparing, setPreparing] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null), [mic, setMic] = useState<MicState>({ state: 'idle' })
  const [hint, setHint] = useState<Hint>(null), [sheet, setSheet] = useState<SheetView | null>(null)
  const [phone, setPhone] = useState(false), [drawer, setDrawer] = useState(false), [leaving, setLeaving] = useState(false)
  const afterAgree = useRef<(() => void) | null>(null)

  const chat = chats.find(c => c.id === at) ?? null, items = chat?.items ?? [], waiting = pending !== null && pending.chat === chat?.id
  const empty = !items.length && !waiting
  const bot = bots.find(b => b.bot_id === target) ?? null, place = target === 'auto' ? 'Free chat' : target === 'team' ? 'Team' : nameOf(target)
  const { ref: scroller, jump } = useStickToEnd(`${at}:${items.length}:${waiting}`)

  useEffect(() => {
    const node = dialog.current!
    if (!node.open) node.showModal()
    // A phone would throw its keyboard up, so there the title takes focus instead.
    if (matchMedia('(pointer: coarse)').matches) heading.current?.focus({ preventScroll: true }); else box.current?.focus({ preventScroll: true })
    const narrow = matchMedia('(max-width: 860px)'), fit = () => setPhone(narrow.matches)
    fit()
    narrow.addEventListener('change', fit)
    // The screen follows the part a phone's keyboard leaves free.
    const view = window.visualViewport, size = () => { if (view) { node.style.setProperty('--ac-h', view.height + 'px'); node.style.setProperty('--ac-y', view.offsetTop + 'px') } }
    size()
    view?.addEventListener('resize', size); view?.addEventListener('scroll', size)
    return () => { narrow.removeEventListener('change', fit); view?.removeEventListener('resize', size); view?.removeEventListener('scroll', size); node.close() }
  }, [])
  // Leaving stops the request and lets go of the microphone.
  useEffect(() => () => { abort.current?.abort(); recording.current?.cancel(); micRun.current++ }, [])
  const refresh = useCallback(() => {
    const run = getStatus().then(s => { setStatus(s); setCredits(s.credits); return s })
    checking.current = run
    return run
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    const other = (e: StorageEvent) => { if (e.key === 'drift-advisor-chats:' + scope) { latest.current = loadConversations(scope); setChats(latest.current) } }
    addEventListener('storage', other)
    return () => removeEventListener('storage', other)
  }, [scope])
  useEffect(() => { jump() }, [at])

  // The message box starts in the middle and glides down when the conversation begins.
  const wasEmpty = useRef(empty), dockAt = useRef(0)
  useLayoutEffect(() => {
    const el = dock.current
    if (!el) return
    const top = el.getBoundingClientRect().top
    if (wasEmpty.current && !empty && dockAt.current && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      el.animate([{ transform: `translateY(${dockAt.current - top}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.77,0,.175,1)' })
    wasEmpty.current = empty
    dockAt.current = top
  })

  /** Every change starts from what this browser holds now, so a second tab's chats are never written over. */
  function change(fn: (list: Conversation[]) => Conversation[]) {
    const next = fn(kept.current ? loadConversations(scope) : latest.current)
    kept.current = saveConversations(scope, next)
    latest.current = next
    setChats(next)
    if (!kept.current) setHint({ text: 'This browser isn’t letting Drift save. This chat will be gone when you close the page.' })
  }
  const add = (to: string, ...more: Item[]) => change(list => list.map(c => c.id === to ? { ...c, updated: Date.now(), items: [...c.items, ...more] } : c))
  function choosePrefs(more: Partial<Prefs>) { const next = { ...prefs, ...more }; setPrefs(next); savePrefs(scope, next) }
  function close(then?: () => void) {
    if (leaving) return
    setLeaving(true)
    const done = () => { select(null); then?.() }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done(); else setTimeout(done, 150)
  }
  const toWebsite = () => close(onWebsite)
  function open(next: string | null) { setAt(next); setDrawer(false); setHint(null); retry.current = null; requestAnimationFrame(() => { if (!phone) box.current?.focus({ preventScroll: true }) }) }
  function talkTo(next: ChatTarget) { select(next); saveTarget(scope, next); setDrawer(false); requestAnimationFrame(() => { if (!phone) box.current?.focus({ preventScroll: true }) }) }
  function remove(c: Conversation) {
    if (pending?.chat === c.id) stop()
    change(list => list.filter(x => x.id !== c.id))
    if (at === c.id) setAt(null)
    setHint({ text: 'Chat deleted.', undo: () => { change(list => [c, ...list.filter(x => x.id !== c.id)]); setHint(null) } })
  }
  function stop() { abort.current?.abort() }

  const usesAi = (s: ChatStatus | null) => !!s?.ready && s.signedIn && prefs.online
  const lastAnswer = [...items].reverse().find((i): i is Extract<Item, { kind: 'answer' }> => i.kind === 'answer')
  const levelFor = (words: string) => prefs.intensity === 'auto' ? intensityFor(words, lastAnswer?.meta.intensity ?? null) : prefs.intensity
  const priceFor = (s: ChatStatus, words: string, withPhoto: boolean) => withPhoto ? s.photoPrice : s.intensities.find(i => i.id === levelFor(words))?.price ?? 0
  const something = !!text.trim() || photos.length > 0
  const cost = status && usesAi(status) && something ? priceFor(status, text, photos.length > 0) : 0

  function agreeFirst(s: ChatStatus, kind: 'chat' | 'photo' | 'voice', then: () => void) {
    const ok = agreedNow.current, company = kind === 'photo' ? s.photos.company : s.voice.company
    if (kind === 'chat' ? ok.chat === s.consent.chat && ok.companies.length > 0 : ok[kind] === `${s.consent[kind]}|${company}`) return then()
    afterAgree.current = then
    setSheet(`agree:${kind}`)
  }
  function agree(kind: 'chat' | 'photo' | 'voice', companies: string[]) {
    if (!status) return
    keepAgreed(kind === 'chat' ? { ...agreed, chat: status.consent.chat, companies } : { ...agreed, [kind]: `${status.consent[kind]}|${kind === 'photo' ? status.photos.company : status.voice.company}` })
    setSheet(null)
    const then = afterAgree.current
    afterAgree.current = null
    then?.()
  }
  function keepAgreed(next: Agreed) { agreedNow.current = next; setAgreed(next); saveAgreed(scope, next) }

  async function send() {
    if (!something || pending || preparing) return
    setHint(null)
    const live = status ?? await checking.current ?? NOT_READY
    // A request to build or edit a website belongs in Website Builder, so the AI is not asked.
    const turn = localTurn()
    if (!usesAi(live) || (turn.reply.destination === 'website' && !photos.length)) return begin(live, turn)
    const price = priceFor(live, text, photos.length > 0)
    if (credits && credits.remaining < price) return setHint({ text: `Not enough credits left for this today. They come back at ${clock(credits.resetsAt)}.` })
    agreeFirst(live, 'chat', () => begin(live, null))
  }
  function localTurn() {
    const last = items.map(i => i.kind).lastIndexOf('local'), was = items[last], asked = items.slice(0, Math.max(last, 0)).reverse().find(i => i.kind === 'you')
    return businessTurn({
      text: text.trim(), target: target === 'team' ? 'cfo_bot' : target, nameOf,
      previousQuestion: asked?.kind === 'you' ? asked.question : undefined, previousBot: was?.kind === 'local' ? was.reply.bot_id : undefined, evidence: lastBasis(was?.kind === 'local' ? was.reply : undefined),
    })
  }
  /** "My numbers" in the workspace covers this chat too: switched off, the plan stays on this device, even when the AI asks for it. */
  const myPlan = () => sharing(scope) ? readPlan(scope) : null
  function run(plugin: PluginId, args: Record<string, unknown>, origin: PluginCard['origin'], cardId = id()): PluginCard | null {
    try { return runPlugin(plugin, args, myPlan(), origin, cardId) } catch (e) { if (e instanceof PluginProblem) return null; throw e }
  }
  /** Puts the message on screen, then either answers here or asks the AI. */
  function begin(live: ChatStatus, turn: ReturnType<typeof businessTurn> | null) {
    const words = text.trim()
    // Without the AI, only a sum the person's own numbers settle gets a card. The reply beside it is the same sum in words.
    const ran = choosePlugins(words, myPlan(), ALL_ON).filter(p => !turn || (p.plugin === 'break_even' && turn.reply.source === 'supplied')).slice(0, MAX_PLUGINS_PER_MESSAGE).map(p => run(p.plugin, p.args, 'auto')).filter((c): c is PluginCard => c !== null)
    // The plan's own numbers go with every message, but their card is only worth showing once.
    const shown = ran.filter(c => c.plugin !== 'my_numbers' || !items.some(i => i.kind === 'card' && i.card.plugin === 'my_numbers' && JSON.stringify(i.card.figures) === JSON.stringify(c.figures)))
    const you: Item = { kind: 'you', id: id(), text: words, question: turn?.question ?? words, photos: turn ? 0 : photos.length, spoken, plugins: ran.map(c => c.plugin) }
    const added: Item[] = [you, ...shown.map((card): Item => ({ kind: 'card', id: id(), card })), ...(turn ? [{ kind: 'local', id: id(), reply: turn.reply, automatic: target === 'auto', onDevice: false } as Item] : [])]
    const before = chat ?? { id: id(), title: titleFrom(words || 'About a photo'), updated: 0, items: [] }
    const now = { ...before, updated: Date.now(), items: [...before.items, ...added] }
    change(list => [now, ...list.filter(c => c.id !== now.id)])
    if (at !== now.id) setAt(now.id)
    const with_ = turn ? [] : photos, how = spoken ? 'voice' as const : 'typed' as const
    if (with_.length) { thumbs.current.set(you.id, with_.map(p => p.url)); sentPhotos.current.set(you.id, with_) }
    else if (photos.length) setHint({ text: 'Photos need AI answers, so yours wasn’t sent.' })
    setText(''); setSpoken(false); setPhotos([])
    requestAnimationFrame(() => { jump(); box.current?.focus({ preventScroll: true }) })
    if (!turn) void ask(live, now, ran, with_, how)
  }

  function requestFor(live: ChatStatus, c: Conversation, ran: PluginCard[], with_: Photo[], input: 'typed' | 'voice'): ChatRequest {
    const last = [...c.items].reverse().find((i): i is Extract<Item, { kind: 'answer' }> => i.kind === 'answer'), messages = messagesFor(c.items).messages, words = messages.at(-1)?.content ?? ''
    const skills = live.skills ? choose(switchedOn(readSkills(scope)), 'chat', words, live.skills.maxChars).slice(0, live.skills.max).map(({ name, text }) => ({ name, text })) : []
    return {
      consent: { chat: live.consent.chat, ...(with_.length ? { photo: live.consent.photo } : {}) }, providers: agreedNow.current.companies,
      advisor: target, shared: loadShared(scope), intensity: prefs.intensity, model: null, input, messages,
      photos: with_.map(p => ({ type: 'image/jpeg', width: p.ready.width, height: p.ready.height, data: toBase64(p.ready.bytes) })),
      plugins: ran, figures: c.items.flatMap(i => i.kind === 'reading' && i.confirmed ? i.figures : []).slice(-12), allowPluginRequests: true, continues: null,
      previous: last?.meta.intensity ? { advisor: last.meta.speaker ?? last.meta.advisor, intensity: last.meta.intensity } : null,
      maxCredits: priceFor(live, words, with_.length > 0), ...(skills.length ? { skills } : {}),
    }
  }
  async function ask(live: ChatStatus, c: Conversation, ran: PluginCard[], with_: Photo[], input: 'typed' | 'voice', same?: Retry) {
    const control = new AbortController()
    abort.current = control
    setPending({ chat: c.id, who: target === 'auto' || target === 'team' ? null : target, since: Date.now() })
    const request = same?.request ?? requestFor(live, c, ran, with_, input), requestId = same?.requestId ?? id()
    let result: ChatResult | null = await sendMessage(request, control.signal, undefined, requestId)
    if (result?.kind === 'plugin_request') {
      const first = result
      const more = first.asked.map(a => run(a.plugin, a.args, 'asked', a.id)).filter((x): x is PluginCard => x !== null)
      if (more.length) add(c.id, ...more.map((card): Item => ({ kind: 'card', id: id(), card })))
      result = await sendMessage({ ...request, photos: [], plugins: [...request.plugins, ...more].slice(-7), continues: first.requestId, allowPluginRequests: false, maxCredits: 0 }, control.signal)
      if (result?.kind === 'plugin_request') result = { kind: 'problem', code: 'unreadable', message: 'The AI kept asking for calculations instead of answering, so Drift stopped it.', credits: result.credits }
    }
    if (abort.current === control) abort.current = null
    setPending(null)
    retry.current = null
    if (result === null) { add(c.id, { kind: 'notice', id: id(), again: true, text: 'You stopped this answer. It may still count toward today.' }); void refresh(); return }
    if (result.kind === 'answer') {
      const seen: Item[] = result.photo ? [{ kind: 'reading', id: id(), ...result.photo, confirmed: false }] : []
      add(c.id, ...seen, { kind: 'answer', id: id(), text: result.text, meta: result.meta })
    } else if (result.kind === 'problem') {
      if (result.code === 'consent_required') keepAgreed({ companies: [] })
      // If the first try did arrive, sending it under the same number can't be charged twice.
      if (result.code === 'network') retry.current = { chat: c.id, requestId, request }
      add(c.id, { kind: 'notice', id: id(), again: nextStep(result.code) === 'again', text: result.message })
    }
    if (result.credits) setCredits(result.credits)
    if (!result.credits || result.kind === 'problem') void refresh()
  }
  /** Asks the last question again. Photos only while this page still holds them. */
  function again() {
    if (!chat || pending) return
    const n = chat.items.map(i => i.kind).lastIndexOf('you'), you = chat.items[n]
    if (you?.kind !== 'you') return
    const live = status
    if (!live || !usesAi(live)) return setHint({ text: standing(status, prefs.online)?.text ?? 'Still checking what’s available.' })
    const with_ = sentPhotos.current.get(you.id) ?? []
    if (you.photos > 0 && !with_.length) return setHint({ text: 'Add the photo again first. Photos aren’t kept after you leave the page.' })
    if (credits && credits.remaining < priceFor(live, you.text, with_.length > 0)) return setHint({ text: `Not enough credits left for this today. They come back at ${clock(credits.resetsAt)}.` })
    agreeFirst(live, 'chat', () => {
      const cards = chat.items.slice(n + 1).filter((i): i is Extract<Item, { kind: 'card' }> => i.kind === 'card' && i.card.origin !== 'asked')
      const now = { ...chat, updated: Date.now(), items: [...chat.items.slice(0, n + 1), ...cards] }
      const ran = you.plugins.map(p => cards.find(i => i.card.plugin === p)?.card ?? (p === 'my_numbers' ? run(p, {}, 'auto') : null)).filter((c): c is PluginCard => c !== null && (sharing(scope) || !pluginOf(c.plugin).needsPlan))
      change(list => list.map(c => c.id === chat.id ? now : c))
      void ask(live, now, ran, with_, you.spoken ? 'voice' : 'typed', retry.current?.chat === chat.id ? retry.current : undefined)
    })
  }

  function mayPick() {
    if (status && usesAi(status) && status.photos.open) return true
    setHint({ text: status?.ready && status.signedIn && !prefs.online ? 'Photos need AI answers, and you turned those off.' : closedWhy(status, status?.photos ?? NOT_READY.photos, 'Photos') })
    return false
  }
  function addPhotos(files: File[]) {
    const images = files.filter(f => f.type.startsWith('image/')), live = status
    if (!live) return
    if (!images.length) return setHint({ text: 'Only photos can be added here.' })
    agreeFirst(live, 'photo', async () => {
      const room = live.photos.maxPhotos - photos.length
      if (room <= 0) return setHint({ text: live.photos.maxPhotos === 1 ? 'One photo at a time. Remove the first one to add another.' : `Up to ${live.photos.maxPhotos} photos at a time.` })
      setPreparing(true)
      setHint(images.length > room ? { text: `Only ${room === 1 ? 'the first photo was' : `the first ${room} photos were`} added.` } : null)
      try {
        for (const file of images.slice(0, room)) {
          const ready = await prepareJpeg(file, { maxSide: live.photos.maxSide, maxBytes: live.photos.maxBytes, minSide: live.photos.minSide })
          setPhotos(list => [...list, { id: id(), ready, url: URL.createObjectURL(new Blob([ready.bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })) }])
        }
      } catch (e) { setHint({ text: e instanceof PhotoProblem ? e.message : 'That photo couldn’t be opened. Try another one.' }) } finally { setPreparing(false) }
    })
  }

  function record() {
    const live = status
    if (!live || !usesAi(live) || !live.voice.open) return setHint({ text: live?.ready && live.signedIn && !prefs.online ? 'Voice needs AI answers, and you turned those off.' : closedWhy(live, live?.voice ?? NOT_READY.voice, 'Voice') })
    if (!canRecord()) return setHint({ text: 'This browser can’t record here. You can type instead.' })
    if (credits && credits.remaining < live.voicePrice) return setHint({ text: `Not enough credits left for voice today. They come back at ${clock(credits.resetsAt)}.` })
    agreeFirst(live, 'voice', async () => {
      const mine = ++micRun.current
      setHint(null); setMic({ state: 'asking' })
      try {
        const r = await startRecording(live.voice.maxSeconds)
        if (mine !== micRun.current) return r.cancel()
        recording.current = r
        setMic({ state: 'recording', since: Date.now(), max: live.voice.maxSeconds, level: r.level })
        setTimeout(() => { if (mine === micRun.current && recording.current === r) void stopRecording(live) }, live.voice.maxSeconds * 1000)
      } catch (e) {
        if (mine !== micRun.current) return
        setMic({ state: 'idle' })
        setHint({ text: e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found. You can type instead.' : 'Drift can’t use the microphone. Allow it in your browser settings, or type instead.' })
      }
    })
  }
  async function stopRecording(live: ChatStatus) {
    const r = recording.current, mine = micRun.current
    if (!r) return
    recording.current = null
    setMic({ state: 'transcribing' })
    const wav = await r.stop().catch(() => null)
    if (mine !== micRun.current) return
    if (!wav) { setMic({ state: 'idle' }); return setHint({ text: 'Drift couldn’t hear anything, so nothing was sent.' }) }
    const control = new AbortController()
    abort.current = control
    const companies = agreedNow.current.companies
    const reply = await sendClip(wav, { consent: live.consent.voice, providers: companies.length ? companies : live.companies.map(c => c.id), maxCredits: Math.ceil((wav.length - 44) / 32_000 / 30) * live.voicePrice, signal: control.signal })
    if (abort.current === control) abort.current = null
    if (mine !== micRun.current) return
    setMic({ state: 'idle' })
    if (!reply) return
    if (reply.credits) setCredits(reply.credits); else void refresh()
    if (!reply.ok) return setHint({ text: reply.message })
    setText(t => (t.trim() ? t.trimEnd() + ' ' : '').concat(reply.text).slice(0, MAX_CHARS)); setSpoken(true)
    setHint({ text: 'Check the words, then press send.' })
    requestAnimationFrame(() => box.current?.focus())
  }
  function cancelMic() { micRun.current++; recording.current?.cancel(); recording.current = null; abort.current?.abort(); abort.current = null; setMic({ state: 'idle' }) }

  const strip = standing(status, prefs.online), days = useMemo(() => byDay(chats), [chats])
  const starters: readonly (readonly [string, string])[] = bot ? ADVISORS[bot.bot_id].ask.map(q => ['', q] as const) : STARTERS
  return <dialog ref={dialog} className="advisor-chat" aria-labelledby={title} data-empty={empty} data-leaving={leaving || undefined} data-drawer={drawer || undefined}
    onCancel={e => { e.preventDefault(); if (drawer) setDrawer(false); else close() }}>
    <ChatGalaxy empty={empty} />
    <div className="ac-side" {...inert(phone && !drawer)}>
      <WorkspaceRail bots={bots} current={target} business={talkTo} website={toWebsite}
        top={<div className="ac-brand"><DriftLogo size={19} showWordmark={false} /><b>Drift</b><button type="button" className="ac-round" aria-label="New chat" title="New chat" onClick={() => open(null)}><SquarePen size={17} aria-hidden /></button></div>}>
        <span className="rail-heading">Past chats</span>
        {!days.length && <p className="ac-none">Your chats will be listed here.</p>}
        {days.map(g => <section key={g.label} aria-label={g.label} className="ac-past"><h4>{g.label}</h4><ul>{g.chats.map(c => <li key={c.id} data-on={c.id === at || undefined}>
          <button type="button" aria-current={c.id === at || undefined} title={peek(c) || c.title} onClick={() => open(c.id)}><span>{c.title}</span></button>
          <button type="button" className="ac-bin" aria-label={`Delete chat: ${c.title}`} title="Delete" onClick={() => remove(c)}><Trash2 size={15} aria-hidden /></button>
        </li>)}</ul></section>)}
      </WorkspaceRail>
    </div>
    {drawer && <button type="button" className="ac-scrim" aria-label="Close the list" tabIndex={-1} onClick={() => setDrawer(false)} />}
    <section className="ac-main-pane" {...inert(phone && drawer)}>
      <header className="ac-top">
        <button type="button" className="ac-round ac-menu" aria-label="Chats and advisors" aria-expanded={drawer} onClick={() => setDrawer(true)}><Menu size={20} aria-hidden /></button>
        <h2 id={title} ref={heading} tabIndex={-1}><span>{chat?.title ?? 'Business chat'}</span><small>{place}</small></h2>
        {bot && <button type="button" className="ac-round" aria-label={`Change how ${place} looks`} title="Change look" onClick={() => onCustomize(bot.bot_id)}><Palette size={18} aria-hidden /></button>}
        <button type="button" className="ac-round ac-new" aria-label="Start a new chat" title="New chat" onClick={() => open(null)}><SquarePen size={18} aria-hidden /></button>
        <button type="button" className="ac-round" aria-label="Close chat" title="Close" onClick={() => close()}><X size={20} aria-hidden /></button>
      </header>
      <div className="ac-log" ref={scroller} role="log" aria-label="Business conversation" aria-live="polite" aria-relevant="additions" tabIndex={0}>
        <div className="ac-column">
          {empty ? <div className="ac-hello" key={String(target)}>
            {bot && <BotAvatar bot={bot} size={72} />}
            <h3>{bot ? `Hi, I’m ${place}.` : target === 'team' ? 'Let’s look at the bigger picture.' : 'What are you working on?'}</h3>
            <p>{bot ? ADVISORS[bot.bot_id].covers : target === 'team' ? 'One synthesized AI response from the team perspective.' : 'Ask freely. Drift routes your question to an advisor.'}</p>
          </div> : <Thread items={items} pending={waiting ? pending : null} cutBefore={usesAi(status) && messagesFor(items).cut} thumbs={thumbs.current} nameOf={nameOf} onAgain={again} onWebsite={toWebsite}
            onConfirm={(which, figures) => change(list => list.map(c => c.id === at ? { ...c, items: c.items.map(i => i.id === which && i.kind === 'reading' ? { ...i, figures, confirmed: true } : i) } : c))} />}
        </div>
      </div>
      <div className="ac-dock" ref={dock}>
        {hint ? <p className="ac-hint" role="status">{hint.text}{hint.undo && <button type="button" onClick={hint.undo}>Undo</button>}</p>
          : strip && <p className="ac-hint" data-standing>{strip.text}{strip.offer === 'signin' && onSignIn && <button type="button" onClick={() => close(onSignIn)}>Sign in</button>}{strip.offer === 'retry' && <button type="button" onClick={() => { setStatus(null); void refresh() }}>Check again</button>}{strip.offer === 'online' && <button type="button" onClick={() => choosePrefs({ online: true })}>Turn on</button>}</p>}
        <Composer contextKey={[scope, at ?? "new", target].join(":")} box={box} text={text} placeholder={bot ? `Message ${place}` : target === 'team' ? 'Ask the whole team' : 'Ask about your business'} busy={!!pending} canSend={something && !preparing && mic.state === 'idle'} price={cost > 0 ? creditsText(cost) : ''}
          mic={mic} photos={photos} preparing={preparing} level={prefs.intensity} status={status} onText={t => { setText(t); if (hint && !hint.undo) setHint(null) }} onSend={() => void send()} onStop={stop}
          onLevel={intensity => choosePrefs({ intensity })} mayPick={mayPick} onPhotos={addPhotos} onRemovePhoto={p => setPhotos(list => list.filter(x => x.id !== p))} onMic={record} onMicStop={() => { if (status) void stopRecording(status) }} onMicCancel={cancelMic} />
        <p className="ac-fine">{credits && <span className="ac-credit-balance">{credits.remaining} credits left · </span>}AI can make mistakes. <button type="button" onClick={() => setSheet('about')}>How your messages are handled</button></p>
      </div>
      {empty && <ul className="ac-starters" aria-label="Ideas to start with">{starters.map(([label, q]) => <li key={q}><button type="button" onClick={() => { setText(q); requestAnimationFrame(() => box.current?.focus()) }}>{label ? <><b>{label}</b><span>{q}</span></> : <span>{q}</span>}</button></li>)}</ul>}
    </section>
    {sheet && <ChatSheet view={sheet} status={status} credits={credits} online={prefs.online} agreedAlready={!!(agreed.chat || agreed.photo || agreed.voice)} onOnline={online => choosePrefs({ online })}
      onForget={() => { keepAgreed({ companies: [] }); setSheet(null); setHint({ text: 'Drift will ask before it sends anything again.' }) }} onAgree={companies => agree(sheet.slice(6) as 'chat' | 'photo' | 'voice', companies)} onClose={() => { afterAgree.current = null; setSheet(null) }} />}
  </dialog>
}
