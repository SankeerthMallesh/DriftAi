/** Files from before 2007 (.doc, .xls, .ppt), Outlook emails (.msg) and RTF. */
import { tidy } from './markup.ts'
import { many, type Found } from './office.ts'
import { Unreadable } from './problem.ts'
import { line, lookOf, MAX_COLUMNS, MAX_ROWS, shown, type Look } from './sheet.ts'

const cp1252 = new TextDecoder('windows-1252'), utf16 = new TextDecoder('utf-16le')
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** The small file system these formats keep their parts in. */
export function parts(data: Uint8Array): Map<string, Uint8Array> {
  const v = view(data)
  const size = 1 << v.getUint16(30, true), small = 1 << v.getUint16(32, true)
  if (size !== 512 && size !== 4096) throw new Unreadable('damaged')
  const sector = (n: number) => data.subarray((n + 1) * size, (n + 2) * size)
  const max = Math.ceil(data.length / size)
  const fatAt: number[] = []
  for (let i = 0; i < 109; i++) { const n = v.getUint32(76 + i * 4, true); if (n < max) fatAt.push(n) }
  let more = v.getUint32(68, true)
  for (let guard = 0; more < max && guard < max; guard++) {
    const s = sector(more), sv = view(s)
    if (s.length < size) break
    for (let i = 0; i < size / 4 - 1; i++) { const n = sv.getUint32(i * 4, true); if (n < max) fatAt.push(n) }
    more = sv.getUint32(size - 4, true)
  }
  const table = (list: Uint8Array[]) => { const out: number[] = []; for (const s of list) { const sv = view(s); for (let i = 0; i + 4 <= s.length; i += 4) out.push(sv.getUint32(i, true)) } return out }
  const fat = table(fatAt.map(sector))
  const chain = (start: number, next: number[], get: (n: number) => Uint8Array) => {
    const list: Uint8Array[] = []
    for (let n = start; n < next.length && list.length <= next.length; n = next[n]) list.push(get(n))
    return list
  }
  const join = (list: Uint8Array[]) => { const out = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of list) { out.set(x, at); at += x.length } return out }
  const dir = join(chain(v.getUint32(48, true), fat, sector)), dv = view(dir)
  const miniFat = table(chain(v.getUint32(60, true), fat, sector))
  let mini = new Uint8Array()
  const out = new Map<string, Uint8Array>()
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const kind = dir[at + 66], start = dv.getUint32(at + 116, true), length = dv.getUint32(at + 120, true)
    if (kind === 5) mini = join(chain(start, fat, sector))
    if (kind !== 2) continue
    const name = utf16.decode(dir.subarray(at, at + Math.max(0, Math.min(64, dv.getUint16(at + 64, true)) - 2)))
    const body = length < 4096 ? join(chain(start, miniFat, n => mini.subarray(n * small, (n + 1) * small))) : join(chain(start, fat, sector))
    // An attached email inside an email has parts with the same names. The first is the outer one.
    if (!out.has(name)) out.set(name, body.subarray(0, length))
  }
  return out
}

export function legacy(data: Uint8Array): Found {
  const p = parts(data)
  if (p.has('EncryptedPackage')) throw new Unreadable('password')
  const doc = p.get('WordDocument'), xls = p.get('Workbook') ?? p.get('Book'), ppt = p.get('PowerPoint Document')
  if (doc) return oldWord(doc, p)
  if (xls) return oldExcel(xls)
  if (ppt) return oldSlides(ppt)
  if (p.has('__substg1.0_1000001F') || p.has('__substg1.0_1000001E')) return outlook(p)
  throw new Unreadable('unknown')
}

function oldWord(doc: Uint8Array, p: Map<string, Uint8Array>): Found {
  const v = view(doc), flags = v.getUint16(10, true)
  if (flags & 0x100) throw new Unreadable('password')
  const table = p.get(flags & 0x200 ? '1Table' : '0Table')
  if (!table || doc.length < 0x1aa) throw new Unreadable('unknown')
  const from = v.getUint32(0x1a2, true), clx = table.subarray(from, from + v.getUint32(0x1a6, true)), c = view(clx)
  let at = 0
  while (at < clx.length && clx[at] === 1) at += 3 + c.getUint16(at + 1, true)
  if (clx[at] !== 2) throw new Unreadable('damaged')
  const n = (c.getUint32(at + 1, true) - 4) / 12
  at += 5
  const wanted = v.getUint32(0x4c, true)
  let text = ''
  for (let i = 0; i < n; i++) {
    const a = c.getUint32(at + i * 4, true), b = Math.min(wanted, c.getUint32(at + i * 4 + 4, true))
    if (b <= a) break
    const fc = c.getUint32(at + (n + 1) * 4 + i * 8 + 2, true)
    if (fc & 0x40000000) { const s = (fc & 0x3fffffff) / 2; text += cp1252.decode(doc.subarray(s, s + b - a)) }
    else text += utf16.decode(doc.subarray(fc, fc + (b - a) * 2))
  }
  // Fields keep their instructions next to the words they show. Only the words stay.
  while (/\x13[^\x13\x15]*\x15/.test(text)) text = text.replace(/\x13[^\x13\x15]*\x15/g, f => f.includes('\x14') ? f.slice(f.indexOf('\x14') + 1, -1) : '')
  return { text: tidy(text.replace(/\x07\x07/g, '\n').replace(/\x07/g, '\t').replace(/[\r\x0b\x0c]/g, '\n').replace(/[\x00-\x08\x0e-\x1f]/g, '')), about: 'Word document' }
}

/** Reads across the pieces a long record is split into. */
class Pieces {
  private i = 0
  private at = 0
  private readonly list: Uint8Array[]
  constructor(list: Uint8Array[]) { this.list = list }
  get done() { return this.i >= this.list.length || (this.i === this.list.length - 1 && this.at >= this.list[this.i].length) }
  byte(): number {
    while (this.i < this.list.length && this.at >= this.list[this.i].length) { this.i++; this.at = 0 }
    return this.i < this.list.length ? this.list[this.i][this.at++] : 0
  }
  u16() { return this.byte() | (this.byte() << 8) }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0 }
  skip(n: number) { while (n-- > 0 && !this.done) this.byte() }
  string(): string {
    const n = this.u16()
    let flags = this.byte()
    const runs = flags & 8 ? this.u16() : 0, extra = flags & 4 ? this.u32() : 0
    let s = ''
    for (let i = 0; i < n && !this.done; i++) {
      // Each new piece says again how wide its letters are.
      if (this.at >= this.list[this.i].length) { this.i++; this.at = 0; flags = this.byte() }
      s += String.fromCharCode(flags & 1 ? this.u16() : this.byte())
    }
    this.skip(runs * 4 + extra)
    return s
  }
}

function oldExcel(b: Uint8Array): Found {
  const v = view(b), sheets: { at: number; name: string; hidden: boolean }[] = []
  const codes = new Map<number, string>(), looks: Look[] = []
  let shared: string[] = [], from1904 = false
  const plain = (at: number, n: number, wide: boolean) => wide ? utf16.decode(b.subarray(at, at + n * 2)) : cp1252.decode(b.subarray(at, at + n))
  if (v.getUint16(0, true) !== 0x809 || v.getUint16(4, true) !== 0x600) throw new Unreadable('unknown')
  const formats: number[] = []
  for (let at = 0; at + 4 <= b.length;) {
    const id = v.getUint16(at, true), n = v.getUint16(at + 2, true), d = at + 4
    if (id === 0x2f) throw new Unreadable('password')
    if (id === 0x0a) break
    if (id === 0x22) from1904 = v.getUint16(d, true) === 1
    else if (id === 0x85 && b[d + 5] === 0) sheets.push({ at: v.getUint32(d, true), hidden: (b[d + 4] & 3) !== 0, name: plain(d + 8, b[d + 6], (b[d + 7] & 1) === 1) })
    else if (id === 0x41e) codes.set(v.getUint16(d, true), plain(d + 5, v.getUint16(d + 2, true), (b[d + 4] & 1) === 1))
    else if (id === 0xe0) formats.push(v.getUint16(d + 2, true))
    else if (id === 0xfc) {
      const list = [b.subarray(d, d + n)]
      let next = d + n
      while (next + 4 <= b.length && v.getUint16(next, true) === 0x3c) { const k = v.getUint16(next + 2, true); list.push(b.subarray(next + 4, next + 4 + k)); next += 4 + k }
      const r = new Pieces(list)
      r.u32()
      const count = r.u32()
      shared = []
      while (shared.length < count && !r.done) shared.push(r.string())
    }
    at = d + n
  }
  for (const f of formats) looks.push(lookOf(f, codes.get(f)))
  const rk = (x: number) => {
    let n: number
    if (x & 2) n = x >> 2
    else { const w = new DataView(new ArrayBuffer(8)); w.setUint32(4, (x & 0xfffffffc) >>> 0, true); n = w.getFloat64(0, true) }
    return x & 1 ? n / 100 : n
  }
  let text = '', total = 0
  for (const s of sheets) {
    const rows = new Map<number, string[]>()
    const put = (r: number, c: number, x: string) => { if (c >= MAX_COLUMNS) return; let row = rows.get(r); if (!row) { if (total >= MAX_ROWS) return; rows.set(r, row = []); total++ } row[c] = x }
    let wait: [number, number] | null = null, depth = 0
    for (let at = s.at; at + 4 <= b.length;) {
      const id = v.getUint16(at, true), n = v.getUint16(at + 2, true), d = at + 4
      at = d + n
      if (at > b.length) break
      // A chart inside the sheet has its own begin and end.
      if (id === 0x809) { depth++; continue }
      if (id === 0x0a) { if (--depth <= 0) break; continue }
      if (depth !== 1 || n < 6) continue
      const r = v.getUint16(d, true), c = v.getUint16(d + 2, true), look = looks[v.getUint16(d + 4, true)]
      if (id === 0xfd) put(r, c, shared[v.getUint32(d + 6, true)] ?? '')
      else if (id === 0x203) put(r, c, shown(v.getFloat64(d + 6, true), look, from1904))
      else if (id === 0x27e) put(r, c, shown(rk(v.getInt32(d + 6, true)), look, from1904))
      else if (id === 0xbd) for (let i = 0; i < (n - 6) / 6; i++) put(r, c + i, shown(rk(v.getInt32(d + 6 + i * 6, true)), looks[v.getUint16(d + 4 + i * 6, true)], from1904))
      else if (id === 0x204) put(r, c, plain(d + 9, v.getUint16(d + 6, true), (b[d + 8] & 1) === 1))
      else if (id === 0x205) { if (!b[d + 7]) put(r, c, b[d + 6] ? 'TRUE' : 'FALSE') }
      else if (id === 0x06) {
        if (v.getUint16(d + 12, true) !== 0xffff) put(r, c, shown(v.getFloat64(d + 6, true), look, from1904))
        else if (b[d + 6] === 0) wait = [r, c]
        else if (b[d + 6] === 1) put(r, c, b[d + 8] ? 'TRUE' : 'FALSE')
      } else if (id === 0x207 && wait) { put(...wait, plain(d + 3, v.getUint16(d, true), (b[d + 2] & 1) === 1)); wait = null }
    }
    const body = [...rows].sort((x, y) => x[0] - y[0]).map(x => line(x[1])).filter(Boolean).join('\n')
    if (body) text += `\nSheet “${s.name}”${s.hidden ? ' (hidden)' : ''}:\n${body}\n`
  }
  return { text: tidy(text), about: many(sheets.length, 'sheet') }
}

function oldSlides(b: Uint8Array): Found {
  const v = view(b), found: string[] = []
  let count = 0
  const read = (at: number, end: number, depth: number) => {
    while (at + 8 <= end) {
      const kind = v.getUint16(at + 2, true), n = v.getUint32(at + 4, true), d = at + 8, stop = Math.min(end, d + n)
      if (kind === 1006) count++
      if (kind === 4000) found.push(utf16.decode(b.subarray(d, stop - ((stop - d) % 2))))
      else if (kind === 4008) found.push(cp1252.decode(b.subarray(d, stop)))
      // 1016 is the design template, which only holds "Click to edit" text.
      else if ((b[at] & 15) === 15 && kind !== 1016 && depth < 20) read(d, stop, depth + 1)
      at = d + n
    }
  }
  read(0, b.length, 0)
  const seen = new Set<string>()
  const text = found.map(s => s.replace(/[\r\x0b]/g, '\n').trim()).filter(s => s && s !== '*' && !seen.has(s) && seen.add(s)).join('\n')
  return { text: tidy(text), about: many(count, 'slide') }
}

function outlook(p: Map<string, Uint8Array>): Found {
  const get = (id: string) => { const w = p.get(`__substg1.0_${id}001F`); if (w) return utf16.decode(w); const a = p.get(`__substg1.0_${id}001E`); return a ? cp1252.decode(a) : '' }
  const top = [['From', '0C1A'], ['To', '0E04'], ['Subject', '0037']].map(([k, id]) => [k, get(id)]).filter(x => x[1]).map(x => x.join(': '))
  return { text: tidy(`${top.join('\n')}\n\n${get('1000')}`), about: 'email' }
}

/** Groups that hold settings or pictures instead of words. */
const HIDDEN = /^(fonttbl|colortbl|stylesheet|info|pict|object|header\w?|footer\w?|themedata|datastore|listtable|listoverridetable|rsidtbl|generator|fldinst|latentstyles|xmlnstbl)$/
export function rtf(b: Uint8Array): Found {
  const s = Array.from({ length: Math.ceil(b.length / 8192) }, (_, i) => String.fromCharCode(...b.subarray(i * 8192, (i + 1) * 8192))).join('')
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi
  const stack: { off: boolean; uc: number }[] = []
  let now = { off: false, uc: 1 }, out = '', eat = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const [, name, num, hex, sign, brace, words] = m
    if (brace === '{') { stack.push(now); now = { ...now }; eat = 0 }
    else if (brace) { now = stack.pop() ?? now; eat = 0 }
    else if (name) {
      if (name === 'bin') re.lastIndex += Math.max(0, Number(num ?? 0))
      else if (HIDDEN.test(name)) now.off = true
      else if (name === 'uc') now.uc = Number(num ?? 1)
      else if (now.off) continue
      else if (name === 'u') { out += String.fromCharCode(Number(num) & 0xffff); eat = now.uc }
      else if (/^(par|line|row|sect|page)$/.test(name)) out += '\n'
      else if (/^(tab|cell)$/.test(name)) out += '\t'
      else out += ({ emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•' } as Record<string, string>)[name] ?? ''
    } else if (sign === '*') now.off = true
    else if (now.off) continue
    else if (hex) { if (eat) eat--; else out += cp1252.decode(Uint8Array.of(parseInt(hex, 16))) }
    else if (sign) out += sign === '~' ? ' ' : sign === '_' ? '-' : '\\{}'.includes(sign) ? sign : sign === '\n' || sign === '\r' ? '\n' : ''
    else if (words) { out += words.slice(eat); eat = Math.max(0, eat - words.length) }
  }
  return { text: tidy(out), about: 'document' }
}
