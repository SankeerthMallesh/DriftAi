/** A small reader for XML and HTML. It only pulls words out: nothing in the file is run or loaded. */
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', times: '×', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', ntilde: 'ñ' }

export const unescape = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (all, e: string) => {
  if (e[0] !== '#') return NAMED[e] ?? all
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''
})

export interface Tag { name: string; open: boolean; close: boolean; attrs: string }

/** Walks the tags and the words between them, in order. */
export function walk(xml: string, onTag: (t: Tag) => void, onText: (s: string) => void) {
  let at = 0
  while (at < xml.length) {
    const lt = xml.indexOf('<', at)
    if (lt < 0) { onText(unescape(xml.slice(at))); return }
    if (lt > at) onText(unescape(xml.slice(at, lt)))
    if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); at = e < 0 ? xml.length : e + 3; continue }
    if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt); onText(xml.slice(lt + 9, e < 0 ? undefined : e)); at = e < 0 ? xml.length : e + 3; continue }
    const gt = xml.indexOf('>', lt)
    if (gt < 0) return
    const inner = xml.slice(lt + 1, gt)
    at = gt + 1
    const m = /^(\/?)([\w:.-]+)/.exec(inner)
    if (!m) { if (!/^[!?]/.test(inner)) { onText('<'); at = lt + 1 } continue }
    const self = inner.endsWith('/')
    onTag({ name: m[2], open: !m[1], close: !!m[1] || self, attrs: inner.slice(m[0].length) })
  }
}

export const attr = (attrs: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)
  return m ? unescape(m[1] ?? m[2]) : undefined
}

/** Blank lines and stray spaces add nothing for the reader and take room. */
export const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[ \u00a0]+/g, ' ').replace(/ *([\t\n]) */g, '$1').replace(/\t+(?=\n|$)/g, '').replace(/\n{3,}/g, '\n\n').trim()

const BLOCK = /^(p|div|br|li|tr|h[1-6]|table|ul|ol|section|article|header|footer|blockquote|pre|hr|title|dt|dd|option)$/
export function htmlText(html: string): string {
  let out = '', skip = ''
  walk(html, t => {
    const n = t.name.toLowerCase()
    if (skip) { if (t.close && n === skip) skip = ''; return }
    if (/^(script|style|noscript|svg|template)$/.test(n)) { if (t.open && !t.close) skip = n; return }
    if (BLOCK.test(n)) out += '\n'
    else if (t.close && /^t[dh]$/.test(n)) out += '\t'
  }, s => { if (!skip) out += s.replace(/\s+/g, ' ') })
  return tidy(out)
}
