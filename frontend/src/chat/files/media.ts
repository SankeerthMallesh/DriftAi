/** Sound recordings and videos. */
import { shrink, type Photo } from '../attach.ts'
import { toWav } from '../recorder.ts'

const RATE = 16_000
const MAX_SOUND_FILE = 80 * 1024 * 1024
export interface Sound { wav: Blob; seconds: number; cut: boolean }

/** The first `maxSeconds` of the sound, ready to be written down. Null when there is none this browser can play. */
export async function soundFrom(file: Blob, maxSeconds: number): Promise<Sound | null> {
  if (file.size > MAX_SOUND_FILE) return null
  try {
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer())
    // Just under the server's limit, so rounding never pushes it over.
    const seconds = Math.min(sound.duration, maxSeconds - 0.5)
    if (seconds < 0.3) return null
    const off = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE), src = off.createBufferSource()
    src.buffer = sound
    src.connect(off.destination)
    src.start()
    const samples = (await off.startRendering()).getChannelData(0)
    if (!samples.some(x => Math.abs(x) > 0.004)) return null
    return { wav: toWav(samples), seconds, cut: sound.duration > seconds + 0.5 }
  } catch { return null }
}

/** One picture from a video, a little way in, because many start on black. */
export async function stillFrom(file: Blob, name: string): Promise<Photo | null> {
  const v = document.createElement('video'), url = URL.createObjectURL(file)
  const once = (ok: string) => new Promise<void>((yes, no) => {
    const t = setTimeout(() => no(new Error('slow')), 12_000)
    v.addEventListener(ok, () => { clearTimeout(t); yes() }, { once: true })
    v.addEventListener('error', () => { clearTimeout(t); no(new Error('video')) }, { once: true })
  })
  try {
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    const ready = once('loadeddata')
    v.src = url
    await ready
    const there = once('seeked')
    v.currentTime = Number.isFinite(v.duration) ? Math.min(1.5, v.duration / 3) : 0.5
    await there
    return await shrink(v, v.videoWidth, v.videoHeight, name)
  } catch { return null } finally {
    v.removeAttribute('src')
    v.load()
    URL.revokeObjectURL(url)
  }
}
