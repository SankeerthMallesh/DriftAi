/** Reads ZIP archives, which is what Word, Excel, PowerPoint, OpenDocument and EPUB files are inside. */
import { Unreadable } from './problem.ts'

/** The most one part may unpack to, so a small file can't fill the device's memory. */
const MAX_PART = 24 * 1024 * 1024
const MAX_TOTAL = 80 * 1024 * 1024
const MAX_ENTRIES = 20_000

interface Entry { at: number; packed: number; method: number; locked: boolean }

export class Zip {
  readonly names: string[]
  private total = 0
  private readonly data: Uint8Array
  private readonly entries: Map<string, Entry>
  constructor(data: Uint8Array) {
    this.data = data
    this.entries = list(data)
    this.names = [...this.entries.keys()]
  }

  has(name: string) { return this.entries.has(name) }

  async bytes(name: string): Promise<Uint8Array | null> {
    const e = this.entries.get(name)
    if (!e) return null
    if (e.locked) throw new Unreadable('password')
    const v = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength)
    if (e.at + 30 > this.data.length || v.getUint32(e.at, true) !== 0x04034b50) throw new Unreadable('damaged')
    const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true)
    const packed = this.data.subarray(from, from + e.packed)
    if (e.method === 0) return this.count(packed)
    if (e.method !== 8) throw new Unreadable('damaged')
    const out: Uint8Array[] = []
    let size = 0
    const reader = new Blob([packed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.length
        if (size > MAX_PART) { void reader.cancel().catch(() => {}); throw new Unreadable('big') }
        out.push(value)
      }
    } catch (e) {
      throw e instanceof Unreadable ? e : new Unreadable('damaged')
    }
    const all = new Uint8Array(size)
    let at = 0
    for (const part of out) { all.set(part, at); at += part.length }
    return this.count(all)
  }

  async text(name: string): Promise<string | null> {
    const b = await this.bytes(name)
    return b && decode(b)
  }

  private count(b: Uint8Array) {
    this.total += b.length
    if (this.total > MAX_TOTAL) throw new Unreadable('big')
    return b
  }
}

function list(data: Uint8Array): Map<string, Entry> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let end = data.length - 22
  const stop = Math.max(0, end - 65_536)
  while (end >= stop && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < stop || end < 0) throw new Unreadable('damaged')
  const count = Math.min(v.getUint16(end + 10, true), MAX_ENTRIES)
  let at = v.getUint32(end + 16, true)
  const out = new Map<string, Entry>()
  for (let i = 0; i < count && at + 46 <= data.length && v.getUint32(at, true) === 0x02014b50; i++) {
    const n = v.getUint16(at + 28, true)
    const name = decode(data.subarray(at + 46, at + 46 + n))
    if (!name.endsWith('/')) out.set(name, { at: v.getUint32(at + 42, true), packed: v.getUint32(at + 20, true), method: v.getUint16(at + 10, true), locked: (v.getUint16(at + 8, true) & 1) === 1 })
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
  }
  return out
}

/** Bytes to text: marked UTF-8 or UTF-16, then plain UTF-8, then the old Windows letters. */
export function decode(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) }
}
