/** Microphone recording to a small WAV that the server can measure exactly: 16 kHz, mono, 16-bit. */
export const RATE = 16_000

export function toWav(samples: Float32Array): Blob {
  const b = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(b)
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  tag(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true)
  v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([b], { type: 'audio/wav' })
}

/**
 * Notices when someone starts and stops talking, from loudness alone. The background level is
 * learned as it goes, so a noisy shop doesn't read as speech.
 */
export class TalkDetector {
  heard = false
  private floor = 0.01
  private loudFor = 0
  private quietFor = 0
  private quietMs: number
  constructor(quietMs = 1300) { this.quietMs = quietMs }
  /** Returns true once the person has talked and then gone quiet. */
  add(level: number, ms: number): boolean {
    const loud = level > Math.max(0.018, this.floor * 2.6)
    if (loud) {
      this.loudFor += ms
      this.quietFor = 0
      if (this.loudFor >= 180) this.heard = true
    } else {
      this.floor = this.floor * 0.95 + level * 0.05
      this.quietFor += ms
      if (this.quietFor > 300) this.loudFor = 0
    }
    return this.heard && this.quietFor >= this.quietMs
  }
}

export interface Recording { stop: () => Promise<Blob | null>; cancel: () => void }
interface Options {
  maxSeconds: number
  /** Called about 20 times a second with loudness (0 to 1) and seconds so far. */
  onLevel?: (level: number, seconds: number) => void
  /** The time limit was reached, or (with `untilQuiet`) the person stopped talking. */
  onEnd: (reason: 'limit' | 'quiet' | 'nothing') => void
  untilQuiet?: boolean
}

export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

export function micProblem(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked. Allow it for this site in your browser’s settings, then try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found on this device.'
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.'
  return 'The microphone couldn’t start. Try again.'
}

/** Rejects with the browser's own error when the microphone isn't allowed or missing. */
export async function record(o: Options): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  let ctx: AudioContext | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  const release = () => {
    clearInterval(timer)
    stream.getTracks().forEach(t => t.stop())
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
  }
  try {
    ctx = new AudioContext()
    await ctx.resume().catch(() => {})
    const meter = ctx.createAnalyser()
    meter.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(meter)
    const rec = new MediaRecorder(stream)
    const parts: Blob[] = []
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    const wave = new Float32Array(meter.fftSize)
    const talk = new TalkDetector()
    const began = performance.now()
    let last = began
    let ended = false
    const end = (why: 'limit' | 'quiet' | 'nothing') => {
      if (ended) return
      ended = true
      clearInterval(timer)
      o.onEnd(why)
    }
    rec.start(250)
    timer = setInterval(() => {
      const now = performance.now()
      meter.getFloatTimeDomainData(wave)
      let sum = 0
      for (const x of wave) sum += x * x
      const level = Math.sqrt(sum / wave.length)
      const seconds = (now - began) / 1000
      o.onLevel?.(Math.min(1, level * 5), seconds)
      const quiet = talk.add(level, now - last)
      last = now
      if (o.untilQuiet && quiet) end('quiet')
      else if (o.untilQuiet && !talk.heard && seconds > 15) end('nothing')
      // Half a second under the server's limit, so rounding never pushes it over.
      else if (seconds >= o.maxSeconds - 0.5) end(o.untilQuiet && !talk.heard ? 'nothing' : 'limit')
    }, 50)
    return {
      async stop() {
        ended = true
        clearInterval(timer)
        try {
          if (rec.state !== 'inactive') await new Promise<void>(done => { rec.onstop = () => done(); rec.stop() })
          stream.getTracks().forEach(t => t.stop())
          if (!parts.length) return null
          const sound = await ctx!.decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer())
          const length = Math.min(Math.ceil(sound.duration * RATE), o.maxSeconds * RATE)
          // Under a third of a second is a slip of the finger, not a sentence.
          if (length < RATE / 3) return null
          const off = new OfflineAudioContext(1, length, RATE)
          const src = off.createBufferSource()
          src.buffer = sound
          src.connect(off.destination)
          src.start()
          return toWav((await off.startRendering()).getChannelData(0))
        } catch {
          return null
        } finally {
          release()
        }
      },
      cancel() {
        ended = true
        if (rec.state !== 'inactive') rec.stop()
        release()
      },
    }
  } catch (e) {
    release()
    throw e
  }
}
