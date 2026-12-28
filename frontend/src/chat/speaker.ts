/**
 * Reads a reply aloud with the voice built into the browser: free, and no text leaves for a voice
 * service of Drift's. Pausing is done here, sentence by sentence, because the browser's own pause
 * stops for good on Android. Resuming starts the current sentence again.
 */
export type SpeakerState = 'idle' | 'playing' | 'paused'

/** Plain words for the voice: no emoji, markdown marks or bare links. */
export function forVoice(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3]/gu, '')
    .replace(/^[ \t|:-]*-[ \t|:-]*\n?$/gm, '')
    .replace(/^[ \t]*[-•][ \t]+/gm, '')
    .replace(/^[ \t]*\|[ \t]*|[ \t]*\|[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ', ')
    .replace(/[*_`#>]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** Short pieces, so pausing loses little and long replies aren't cut off by the browser. */
export function sentences(text: string): string[] {
  const out: string[] = []
  // A full stop inside a number ("$3.50") has no space after it, so it never splits.
  for (const part of forVoice(text).split(/(?<=[.!?…])\s+|\n+/)) {
    let rest = part.trim()
    while (rest.length > 200) {
      const at = Math.max(rest.lastIndexOf(', ', 200), rest.lastIndexOf(' ', 200))
      const cut = at > 40 ? at + 1 : 200
      out.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest)
  }
  return out
}

type Synth = Pick<SpeechSynthesis, 'speak' | 'cancel' | 'getVoices'>

export class Speaker {
  state: SpeakerState = 'idle'
  /** Which message is being read. */
  id: string | null = null
  private parts: string[] = []
  private at = 0
  /** Goes up on every change, so a late event from a canceled sentence is ignored. */
  private turn = 0
  /** Some devices accept speech but have no voice and never say so. */
  private silent: ReturnType<typeof setTimeout> | undefined
  private done: ((finished: boolean) => void) | null = null
  private synth: Synth | null
  private make: (text: string) => SpeechSynthesisUtterance
  private changed: () => void

  constructor(changed: () => void, synth: Synth | null = typeof speechSynthesis === 'undefined' ? null : speechSynthesis, make = (t: string) => new SpeechSynthesisUtterance(t)) {
    this.changed = changed
    this.synth = synth
    this.make = make
  }

  get available() { return this.synth !== null }

  /** Resolves true when it was read to the end, false when it was stopped or couldn't be read. */
  play(id: string, text: string): Promise<boolean> {
    this.stop()
    if (!this.synth) return Promise.resolve(false)
    this.parts = sentences(text)
    this.at = 0
    this.id = id
    if (!this.parts.length) {
      this.id = null
      return Promise.resolve(true)
    }
    return new Promise(done => {
      this.done = done
      this.set('playing')
      this.next()
    })
  }

  pause() {
    if (this.state !== 'playing') return
    this.turn++
    clearTimeout(this.silent)
    this.synth?.cancel()
    this.set('paused')
  }

  resume() {
    if (this.state !== 'paused') return
    this.set('playing')
    this.next()
  }

  stop() { this.finish(false) }

  private finish(ok: boolean) {
    this.turn++
    clearTimeout(this.silent)
    if (!ok) this.synth?.cancel()
    const done = this.done
    this.done = null
    this.id = null
    if (this.state !== 'idle') this.set('idle')
    done?.(ok)
  }

  private next() {
    const text = this.parts[this.at]
    if (text === undefined) return this.finish(true)
    const turn = ++this.turn
    const u = this.make(text)
    const lang = typeof navigator === 'undefined' ? '' : navigator.language
    const voices = this.synth!.getVoices().filter(v => lang && v.lang.slice(0, 2) === lang.slice(0, 2))
    // Better-sounding built-in voices, when the device has one.
    const voice = voices.find(v => v.localService && /natural|enhanced|premium|samantha|aria/i.test(v.name)) ?? voices.find(v => v.localService && v.default)
    if (voice) u.voice = voice
    if (lang) u.lang = lang
    u.rate = 1.03
    u.pitch = 1.05
    u.onend = () => {
      if (turn !== this.turn) return
      this.at++
      this.next()
    }
    u.onerror = () => { if (turn === this.turn) this.finish(false) }
    clearTimeout(this.silent)
    this.silent = setTimeout(() => { if (turn === this.turn) this.finish(false) }, 5000)
    u.onstart = () => clearTimeout(this.silent)
    this.synth!.speak(u)
  }

  private set(state: SpeakerState) {
    this.state = state
    this.changed()
  }
}
