import { Mic, MicOff, Pause, PhoneOff, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import BotAvatar from '../BotAvatar.tsx'
import type { Bot } from '../types.ts'
import { transcribeSpeech, type ChatResult, type Credits } from '../intelligence/workersAi.ts'
import { micProblem, record, type Recording } from './recorder.ts'
import { forVoice, type Speaker } from './speaker.ts'

type Phase = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'stopped'
const LABEL: Record<Phase, string> = { connecting: 'Connecting…', listening: 'I’m listening', thinking: 'Thinking…', speaking: 'Speaking', muted: 'Muted', stopped: 'Paused' }

interface Props {
  bot: Bot
  title: string
  speaker: Speaker
  voice: { maxSeconds: number; secondsPerCredit: number }
  answerCredits: number
  left: number | null
  answer: (words: string, signal: AbortSignal) => Promise<ChatResult>
  onCredits: (c?: Partial<Credits>) => void
  onClose: () => void
}

/**
 * A hands-free conversation: listen until the person goes quiet, write it down, answer, read the
 * answer aloud, listen again. The microphone is off while Drift thinks and speaks, so it never
 * hears itself. Everything said is added to the chat as text.
 */
export default function CallScreen({ bot, title, speaker, voice, answerCredits, left, answer, onCredits, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), ring = useRef<HTMLSpanElement>(null)
  const [phase, setPhase] = useState<Phase>('connecting')
  const [said, setSaid] = useState('')
  const [problem, setProblem] = useState('')
  const [round, setRound] = useState(0)
  const [paused, setPaused] = useState(false)
  const latest = useRef({ answer, onCredits })
  latest.current = { answer, onCredits }

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  // One effect run is one stretch of the call. Mute, a problem or closing ends it; `round` starts the next.
  useEffect(() => {
    if (round < 0) return
    const stop = new AbortController()
    let rec: Recording | null = null
    const over = () => stop.signal.aborted

    async function listen(): Promise<Blob | null | 'nothing'> {
      let end: (why: 'limit' | 'quiet' | 'nothing') => void = () => {}
      const ended = new Promise<'limit' | 'quiet' | 'nothing' | 'over'>(done => { end = done; stop.signal.addEventListener('abort', () => done('over'), { once: true }) })
      const r = await record({ maxSeconds: Math.min(30, voice.maxSeconds), untilQuiet: true, onEnd: end, onLevel: l => { if (ring.current) ring.current.style.transform = `scale(${1 + l * 0.32})` } })
      if (over()) { r.cancel(); return null }
      rec = r
      setPhase('listening')
      const why = await ended
      rec = null
      if (why === 'over' || why === 'nothing') { r.cancel(); return why === 'nothing' ? 'nothing' : null }
      return r.stop()
    }
    async function speak(text: string) {
      setPhase('speaking')
      setPaused(false)
      await speaker.play('call', text)
    }
    async function run() {
      if (round === 0) {
        // This first line also unlocks sound on iPhones, which need speech to start from a tap.
        setSaid('Hi! I’m here. What’s on your mind?')
        await speak('Hi! I’m here. What’s on your mind?')
      }
      let blanks = 0
      while (!over()) {
        const wav = await listen()
        if (over()) return
        if (wav === 'nothing') { setPhase('stopped'); setProblem('I didn’t hear anything, so I stopped listening.'); return }
        if (!wav) continue
        setPhase('thinking')
        const heard = await transcribeSpeech(wav, true, stop.signal)
        latest.current.onCredits(heard.credits)
        if (over()) return
        if (!heard.ok) { setPhase('stopped'); setProblem(heard.message); return }
        // Noise that holds no words still uses the free allowance, so it doesn't listen forever.
        if (!heard.text) {
          if (++blanks < 3) continue
          setPhase('stopped'); setProblem('I couldn’t make out any words, so I stopped listening.'); return
        }
        blanks = 0
        setSaid(`You: ${heard.text}`)
        const reply = await latest.current.answer(heard.text, stop.signal)
        if (over()) return
        if (!reply.ok) { setPhase('stopped'); setProblem(reply.message); return }
        setSaid(forVoice(reply.text))
        await speak(reply.text)
      }
    }
    run().catch(e => { if (!over()) { setPhase('stopped'); setProblem(micProblem(e)) } })
    return () => {
      stop.abort()
      rec?.cancel()
      speaker.stop()
    }
  }, [round, speaker, voice.maxSeconds])

  const next = useRef(1)
  const go = () => { setProblem(''); setPhase('connecting'); setRound(next.current++) }
  const mute = () => { setPhase('muted'); setRound(-1) }
  const quiet = phase === 'muted' || phase === 'stopped'
  const perTurn = answerCredits + 1
  return (
    <dialog ref={dialog} className="dcall" aria-label={`Voice call with ${title}`} onCancel={e => { e.preventDefault(); onClose() }}>
      <p className="dcall-title">{title}</p>
      <span className="dcall-ring" data-phase={paused ? 'paused' : phase}><i ref={ring} aria-hidden /><BotAvatar bot={bot} size={148} state={phase === 'thinking' ? 'thinking' : undefined} /></span>
      <p className="dcall-phase" role="status">{paused ? 'Paused' : LABEL[phase]}</p>
      <p className="dcall-said">{said}</p>
      {problem && <p className="dcall-problem" role="alert">{problem}</p>}
      <div className="dcall-buttons">
        <div><button type="button" aria-label={quiet ? 'Turn microphone on' : 'Mute'} aria-pressed={quiet} onClick={quiet ? go : mute}>{quiet ? <MicOff size={24} aria-hidden /> : <Mic size={24} aria-hidden />}</button><span aria-hidden>{quiet ? 'Talk' : 'Mute'}</span></div>
        <div><button type="button" aria-label={paused ? 'Continue speaking' : 'Pause speaking'} disabled={phase !== 'speaking'} onClick={() => { if (paused) speaker.resume(); else speaker.pause(); setPaused(!paused) }}>{paused ? <Play size={24} aria-hidden /> : <Pause size={24} aria-hidden />}</button><span aria-hidden>{paused ? 'Continue' : 'Pause'}</span></div>
        <div><button type="button" className="dcall-end" aria-label="End call" onClick={onClose}><PhoneOff size={24} aria-hidden /></button><span aria-hidden>End</span></div>
      </div>
      <p className="dchat-small">About {perTurn} credits each time you speak{left === null ? '' : ` · ${left} left`}</p>
    </dialog>
  )
}
