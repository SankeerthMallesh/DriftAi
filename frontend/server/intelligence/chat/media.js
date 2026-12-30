/** Checks on photos and voice clips before anything is reserved or sent. Only headers are read. */
export const PHOTO_LIMITS = Object.freeze({ maxPhotos: 1, maxBytes: 307_200, maxSide: 1280, minSide: 64 })
export const WAV_RATE = 16_000

/** Marks with no length after them. A browser never writes one before the size, and one could hide the real size. */
const LONE = mark => mark <= 0x01 || mark === 0xff || (mark >= 0xd0 && mark <= 0xd9)

/** '' when the photo is a plain JPEG of the stated size with no hidden details, else the reason. */
export function photoProblem(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || !Object.keys(p).every(k => ['type', 'width', 'height', 'data'].includes(k))) return 'shape'
  if (p.type !== 'image/jpeg' || typeof p.data !== 'string' || p.data.length % 4 || p.data.length > Math.ceil(PHOTO_LIMITS.maxBytes / 3) * 4) return 'type'
  let b
  try { b = atob(p.data) } catch { return 'data' }
  const at = i => b.charCodeAt(i), word = i => at(i) * 256 + at(i + 1)
  if (b.length < 200 || word(0) !== 0xffd8 || word(b.length - 2) !== 0xffd9) return 'data'
  for (let i = 2; i + 9 < b.length;) {
    if (at(i) !== 0xff) return 'data'
    const mark = at(i + 1), size = word(i + 2)
    // Place, camera and comment blocks. Drift's own page removes them, so a photo that has one did not come from it.
    if (mark === 0xe1 || mark === 0xed || mark === 0xfe) return 'details'
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const h = word(i + 5), w = word(i + 7)
      return w === p.width && h === p.height && Math.max(w, h) <= PHOTO_LIMITS.maxSide && Math.min(w, h) >= PHOTO_LIMITS.minSide ? '' : 'size'
    }
    if (mark === 0xda || size < 2 || LONE(mark)) return 'data'
    i += 2 + size
  }
  return 'data'
}

/** Width and height written in a JPEG, or null when it has none. */
export function jpegSides(data) {
  let b
  try { b = atob(data) } catch { return null }
  const at = i => b.charCodeAt(i), word = i => at(i) * 256 + at(i + 1)
  for (let i = 2; i + 9 < b.length;) {
    if (at(i) !== 0xff) return null
    const mark = at(i + 1), size = word(i + 2)
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { width: word(i + 7), height: word(i + 5) }
    if (mark === 0xda || size < 2 || LONE(mark)) return null
    i += 2 + size
  }
  return null
}

/** Seconds of sound in a clip recorded by Drift's page, or 0 when it is anything else. */
export function wavSeconds(bytes) {
  if (bytes.byteLength < 44 + WAV_RATE / 5) return 0
  const v = new DataView(bytes.buffer, bytes.byteOffset, 44), tag = i => String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3])
  const ok = tag(0) === 'RIFF' && tag(8) === 'WAVE' && tag(12) === 'fmt ' && tag(36) === 'data' && v.getUint32(16, true) === 16
    && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === WAV_RATE && v.getUint16(34, true) === 16 && v.getUint32(40, true) === bytes.byteLength - 44
  return ok ? (bytes.byteLength - 44) / (WAV_RATE * 2) : 0
}
export function base64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64()
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
