/**
 * Takes the place of src/chat/recorder.ts in the demo. There is no server to turn a recording into
 * text, so the browser's own speech-to-text listens instead. The "recording" it hands back holds the
 * words, and server.ts reads them out again where the real server would transcribe the sound.
 */
import type { Recording } from '../src/chat/recorder.ts'
export { RATE, toWav, type Recording } from '../src/chat/recorder.ts'

interface Heard { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean
  start(): void; stop(): void; abort(): void
  onstart: (() => void) | null; onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null; onresult: ((e: Heard) => void) | null
}
type Permissions = { state(name: string): unknown }
type Make = new () => Recognition
const w = window as unknown as { SpeechRecognition?: Make; webkitSpeechRecognition?: Make; claude?: { use(n: string): Promise<Permissions | null> } }
const Listener = w.SpeechRecognition ?? w.webkitSpeechRecognition

const NOT_HERE = 'Voice needs Safari or Chrome. The Claude app doesn’t let pages use the microphone. Open this page’s link in your browser, or use the microphone key on your phone’s keyboard.'
const WHY: Record<string, string> = {
  'service-not-allowed': NOT_HERE,
  'language-not-supported': 'This browser can’t turn your language into text yet. You can still type.',
  'audio-capture': 'No microphone was found, or another app is using it.',
  network: 'The browser’s speech service couldn’t be reached. Check your connection and try again.',
}
class Problem extends Error {}
async function problem(error: string): Promise<Problem> {
  if (error !== 'not-allowed') return new Problem(WHY[error] ?? 'The microphone couldn’t start. Try again.')
  const allowed = await Promise.race([w.claude?.use('permissions').then(p => p?.state('speech')), new Promise(r => setTimeout(r, 800))]).catch(() => null)
  return new Problem(allowed === 'unavailable' ? NOT_HERE : 'The microphone isn’t allowed yet. If you’re in the Claude app, open this page’s link in Safari or Chrome. In a browser, allow the microphone for this page and for claude.ai, then try again.')
}
export const micProblem = (e: unknown) => e instanceof Problem ? e.message : 'The microphone couldn’t start. Try again.'
export const canRecord = () => true

/** Starts listening, or says why it can't. */
function begin(set: (r: Recognition) => void): Promise<Recognition> {
  return new Promise((ok, bad) => {
    if (!Listener) return bad(new Problem(NOT_HERE))
    const r = new Listener()
    r.lang = navigator.language || 'en-US'
    r.interimResults = true
    // Android repeats itself when asked to keep going.
    r.continuous = !/Android/i.test(navigator.userAgent)
    let on = false
    r.onstart = () => { on = true; ok(r) }
    r.onerror = e => { if (!on) void problem(e.error).then(bad) }
    r.onend = () => { if (!on) setTimeout(() => bad(new Problem('The microphone couldn’t start. Try again.')), 1000) }
    set(r)
    try { r.start() } catch (e) { bad(e) }
  })
}

/** Asks for the microphone from the tap itself, before a call says hello. Claude's page may reload once it's allowed. */
export async function checkMic(): Promise<void> {
  const r = await begin(() => {})
  await new Promise<void>(done => { r.onend = () => done(); r.onerror = null; setTimeout(done, 1000); r.abort() })
}

interface Options { maxSeconds: number; onLevel?: (level: number, seconds: number) => void; onEnd: (reason: 'limit' | 'quiet' | 'nothing') => void; untilQuiet?: boolean }
export async function record(o: Options): Promise<Recording> {
  const began = performance.now()
  const seconds = () => (performance.now() - began) / 1000
  let words = '', changed = began, level = 0, failed = '', over = false, closed: (() => void) | null = null
  let now: Recognition
  const end = (why: 'limit' | 'quiet' | 'nothing') => { if (!over) { over = true; clearInterval(timer); o.onEnd(why) } }
  const follow = (r: Recognition) => {
    now = r
    r.onresult = e => {
      const next = Array.from(e.results, x => x[0].transcript.trim()).filter(Boolean).join(' ')
      if (next !== words) { words = next; changed = performance.now(); level = 0.7 }
    }
    r.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') failed = e.error }
    r.onend = () => {
      closed?.()
      if (over) return
      // Browsers give up after a few silent seconds. Keep going as long as Drift would.
      if (!words && !failed && seconds() < 15) begin(() => {}).then(n => { if (over) n.abort(); else follow(n) }, () => end('nothing'))
      else end(words || failed ? (o.untilQuiet ? 'quiet' : 'limit') : o.untilQuiet ? 'nothing' : 'limit')
    }
  }
  follow(await begin(() => {}))
  const timer = setInterval(() => {
    // The browser doesn't share loudness, so the ring moves when it hears words.
    level *= 0.9
    o.onLevel?.(level, seconds())
    if (o.untilQuiet && words && performance.now() - changed > 1600) end('quiet')
    else if (seconds() >= o.maxSeconds - 0.5) end(words || !o.untilQuiet ? 'limit' : 'nothing')
  }, 50)
  return {
    async stop() {
      over = true
      clearInterval(timer)
      // The last words arrive just after it stops.
      await new Promise<void>(done => { closed = done; setTimeout(done, 1500); try { now.stop() } catch { done() } })
      return new Blob([JSON.stringify(failed && !words ? { ok: false, error: 'voice', message: (await problem(failed)).message } : { ok: true, text: words })])
    },
    cancel() { over = true; clearInterval(timer); try { now.abort() } catch { /* already off */ } },
  }
}
