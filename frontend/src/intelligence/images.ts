/**
 * AI pictures for a site: asks the site's own /api/intelligence/image route (free Workers AI
 * allocation) for each picture slot, then re-encodes every picture in the browser (smaller WebP or
 * JPEG, fixed size), so only bytes this code produced go into the page. Pictures are cached by
 * prompt, so an edit that keeps a section keeps its picture. Any failure keeps the illustration.
 */
import { CLOUD_CONSENT_VERSION } from './cloudProvider.ts'
import { imageSlots, MAX_PHOTO_URL, type SiteImages } from './site/renderer.ts'
import type { SiteDocument } from './site/document.ts'

const cache = new Map<string, string>()
let exhausted = false

export interface ImageStatus { ready: boolean }

export async function fetchImageStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<ImageStatus> {
  try {
    const res = await fetchImpl('/api/intelligence/capabilities', { credentials: 'same-origin' })
    const data = (await res.json()) as { freeImages?: { ready?: unknown } }
    return { ready: res.ok && data.freeImages?.ready === true }
  } catch {
    return { ready: false }
  }
}

function seedOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return Math.abs(h) % 2_000_000_000
}

/** Takes the glare and plastic look off a generated picture, in place: bright areas are eased back
 *  (they keep their order, so nothing goes flat grey), and strong colours are calmed a little.
 *  Shadows and midtones stay as they were. Pure, so it can be tested without a browser. */
export function naturalise(px: Uint8ClampedArray): void {
  const KNEE = 200
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2]
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const scale = l > KNEE ? (KNEE + (l - KNEE) * 0.72) / l : 1
    const sat = Math.max(r, g, b) - Math.min(r, g, b)
    const keep = 1 - 0.18 * Math.min(1, sat / 160)
    px[i] = (l + (r - l) * keep) * scale
    px[i + 1] = (l + (g - l) * keep) * scale
    px[i + 2] = (l + (b - l) * keep) * scale
  }
}

/** Decode → draw at a fixed size (4:3 crop) → re-encode. Returns a data: URL or null. */
async function reencode(jpegBase64: string, width: number): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(jpegBase64), c => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const height = Math.round((width * 3) / 4)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const srcH = Math.min(bitmap.height, Math.round((bitmap.width * 3) / 4))
    ctx.drawImage(bitmap, 0, Math.round((bitmap.height - srcH) / 2), bitmap.width, srcH, 0, 0, width, height)
    bitmap.close()
    const pixels = ctx.getImageData(0, 0, width, height)
    naturalise(pixels.data)
    ctx.putImageData(pixels, 0, 0)
    for (const [type, q] of [['image/webp', 0.8], ['image/jpeg', 0.8], ['image/jpeg', 0.6]] as const) {
      const url = canvas.toDataURL(type, q)
      if (url.startsWith(`data:${type};base64,`) && url.length <= MAX_PHOTO_URL) return url
    }
    return null
  } catch {
    return null
  }
}

/** Pictures already made for this site's slots (no network). */
export function cachedPictures(doc: SiteDocument): Map<string, string> {
  const out = new Map<string, string>()
  for (const slot of imageSlots(doc)) {
    const hit = cache.get(slot.prompt.trim().toLowerCase())
    if (hit) out.set(slot.key, hit)
  }
  return out
}

/** What the chat says after pictures are made: everything on a first pass, or just the pictures
 *  that changed after an edit (named by their card or section), so it never claims to have added
 *  pictures it only reused. */
export function picturesReply(doc: SiteDocument, hadBefore: ReadonlySet<string>, images: ReadonlyMap<string, string>, note: string | null): string {
  const tail = `${note ? ` ${note}` : ''} Undo goes back to the illustrations.`
  if (hadBefore.size === 0) return `Added ${images.size} AI picture${images.size === 1 ? '' : 's'}, made from the site’s own words.${note ? ` ${note}` : ''} Undo goes back to the illustrations.`
  const fresh = [...images.keys()].filter(k => !hadBefore.has(k))
  const label = (key: string) => {
    const [id, n] = key.split('/')
    const s = doc.page.sections.find(x => x.id === id)
    const title = n === undefined ? s?.heading : s?.items?.[Number(n)]?.title
    return `“${(title ?? id).slice(0, 40)}”`
  }
  if (fresh.length === 0) return `Kept the same pictures.${tail}`
  if (fresh.length > 3) return `Made ${fresh.length} new pictures; the rest stay the same.${tail}`
  const names = fresh.map(label)
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `Made a new picture for ${list}; the others stay the same.${tail}`
}

export type PictureResult = { images: SiteImages; made: number; note: string | null }

/** Makes (or reuses) pictures for the site's main slots. Never throws. */
export async function makePictures(doc: SiteDocument, signal: AbortSignal, onProgress?: (done: number, total: number) => void, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<PictureResult> {
  const slots = imageSlots(doc)
  const images = new Map<string, string>()
  let made = 0
  let note: string | null = null
  let done = 0
  const one = async (slot: (typeof slots)[number]) => {
    const key = slot.prompt.trim().toLowerCase()
    const hit = cache.get(key)
    if (hit) {
      images.set(slot.key, hit)
    } else if (!exhausted && !signal.aborted) {
      try {
        const res = await fetchImpl('/api/intelligence/image', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'x-drift-request': 'intelligence' },
          body: JSON.stringify({ requestId: `img_${seedOf(key).toString(36)}_${Date.now().toString(36)}`.slice(0, 64), consentVersion: CLOUD_CONSENT_VERSION, prompt: slot.prompt.slice(0, 300), style: 'photo', seed: seedOf(key) }),
          signal,
        })
        const data = (await res.json().catch(() => ({}))) as { image?: string; message?: string }
        if (res.status === 429) {
          exhausted = true
          note = data.message ?? 'Today’s free pictures are used up, so some sections use illustrations.'
        } else if (res.ok && typeof data.image === 'string') {
          const url = await reencode(data.image, slot.key.includes('/') ? 800 : 1024)
          if (url) {
            cache.set(key, url)
            images.set(slot.key, url)
            made++
          }
        }
      } catch {
        /* keep the illustration */
      }
    }
    done++
    onProgress?.(done, slots.length)
  }
  // Two at a time: quick enough, gentle on the free allocation.
  for (let i = 0; i < slots.length; i += 2) await Promise.all(slots.slice(i, i + 2).map(one))
  return { images, made, note }
}
