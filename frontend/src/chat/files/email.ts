/** Saved emails (.eml). Attachments are named, not opened. */
import { htmlText, tidy } from './markup.ts'
import type { Found } from './office.ts'

const letters = (b: Uint8Array, set = 'utf-8') => { try { return new TextDecoder(set).decode(b) } catch { return new TextDecoder().decode(b) } }
const raw = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0) & 255)
const unQ = (s: string) => raw(s.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))))
const un64 = (s: string) => { try { return raw(atob(s.replace(/[^a-z0-9+/]/gi, ''))) } catch { return new Uint8Array() } }
const header = (s: string) => s.replace(/(\?=)\s+(=\?)/g, '$1$2').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, set: string, how: string, x: string) => letters(how.toLowerCase() === 'b' ? un64(x) : unQ(x.replace(/_/g, ' ')), set))

function split(s: string) {
  const m = /\r?\n\r?\n/.exec(s), top = (m ? s.slice(0, m.index) : s).replace(/\r?\n[ \t]+/g, ' ')
  return { get: (n: string) => new RegExp(`^${n}:\\s*(.*)$`, 'im').exec(top)?.[1].trim() ?? '', body: m ? s.slice(m.index + m[0].length) : '' }
}

export function email(b: Uint8Array): Found {
  const s = Array.from({ length: Math.ceil(b.length / 8192) }, (_, i) => String.fromCharCode(...b.subarray(i * 8192, (i + 1) * 8192))).join('')
  const plain: string[] = [], html: string[] = [], attached: string[] = []
  const visit = (part: string, depth: number) => {
    const { get, body } = split(part), type = get('content-type') || 'text/plain'
    const edge = /boundary="?([^";]+)"?/i.exec(type)?.[1]
    if (/^multipart\//i.test(type) && edge && depth < 8) { for (const x of body.split(`--${edge}`).slice(1)) if (!x.startsWith('--')) visit(x.replace(/^\r?\n/, ''), depth + 1); return }
    const name = /(?:file)?name="?([^";]+)"?/i.exec(`${get('content-disposition')};${type}`)?.[1]
    if (/^attachment/i.test(get('content-disposition')) || !/^text\//i.test(type)) { if (name) attached.push(header(name)); return }
    const how = get('content-transfer-encoding').toLowerCase()
    const text = letters(how === 'base64' ? un64(body) : how === 'quoted-printable' ? unQ(body) : raw(body), /charset="?([^";\s]+)/i.exec(type)?.[1])
    if (/^text\/html/i.test(type)) html.push(htmlText(text)); else plain.push(text)
  }
  visit(s, 0)
  const top = split(s)
  const lines = ['From', 'To', 'Date', 'Subject'].map(k => [k, header(top.get(k))]).filter(x => x[1]).map(x => x.join(': '))
  if (attached.length) lines.push(`Attachments, not opened: ${attached.join(', ')}`)
  return { text: tidy(`${lines.join('\n')}\n\n${plain.join('').trim() ? plain.join('\n') : html.join('\n')}`), about: 'email' }
}
