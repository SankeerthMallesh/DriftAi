/**
 * Voice messages. The microphone is opened only while recording and let go straight after. The clip is
 * rewritten in the browser as plain 16 kHz mono sound, and a silent one is never sent.
 */
export const RATE = 16_000

/** 16-bit mono WAV bytes from samples between -1 and 1. */
export function encodeWav(samples: Float32Array, rate = RATE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(out.buffer)
  const word = (at: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVE'); word(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return out
}

/** True when nothing in the clip is louder than room noise: no tenth of a second reaches a speaking level. */
export function isSilent(samples: Float32Array, rate = RATE): boolean {
  const step = Math.max(1, Math.floor(rate / 10))
  for (let at = 0; at < samples.length; at += step) {
    const end = Math.min(samples.length, at + step)
    let sum = 0
    for (let i = at; i < end; i++) sum += samples[i] * samples[i]
    if (Math.sqrt(sum / (end - at)) > 0.008) return false
  }
  return true
}

export interface Recording {
  /** 0 to 1, for the level meter. */
  level(): number
  /** Ends the recording. Null when it was too short or silent. */
  stop(): Promise<Uint8Array<ArrayBuffer> | null>
  cancel(): void
}
export const canRecord = (): boolean => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

export async function startRecording(maxSeconds: number): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const release = () => stream.getTracks().forEach(t => t.stop())
  try {
    const context = new AudioContext()
    const meter = context.createAnalyser()
    meter.fftSize = 512
    context.createMediaStreamSource(stream).connect(meter)
    const heard = new Float32Array(meter.fftSize)
    const recorder = new MediaRecorder(stream)
    const parts: Blob[] = []
    recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    const ended = new Promise<void>(done => { recorder.onstop = () => done() })
    recorder.start(500)
    const finish = async () => { if (recorder.state !== 'inactive') recorder.stop(); await ended; release() }
    return {
      level() {
        meter.getFloatTimeDomainData(heard)
        let sum = 0
        for (const s of heard) sum += s * s
        return Math.min(1, Math.sqrt(sum / heard.length) * 7)
      },
      async stop() {
        await finish()
        try {
          const sound = await context.decodeAudioData(await new Blob(parts, { type: recorder.mimeType }).arrayBuffer())
          const seconds = Math.min(maxSeconds, sound.duration)
          if (seconds < 0.5) return null
          const offline = new OfflineAudioContext(1, Math.floor(seconds * RATE), RATE)
          const source = offline.createBufferSource()
          source.buffer = sound
          source.connect(offline.destination)
          source.start()
          const samples = (await offline.startRendering()).getChannelData(0)
          return isSilent(samples) ? null : encodeWav(samples)
        } finally { void context.close() }
      },
      cancel() { void finish().then(() => context.close()) },
    }
  } catch (error) { release(); throw error }
}
