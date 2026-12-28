/** Word, Excel, PowerPoint, OpenDocument and EPUB files. */
import { attr, htmlText, tidy, walk } from './markup.ts'
import { line, lookOf, MAX_COLUMNS, MAX_ROWS, shown, type Look } from './sheet.ts'
import type { Zip } from './zip.ts'

export interface Found { text: string; about: string }
export const many = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

/** The other parts a document points to, by their short name. */
async function links(zip: Zip, part: string): Promise<Map<string, string>> {
  const slash = part.lastIndexOf('/')
  const dir = part.slice(0, slash + 1)
  const out = new Map<string, string>()
  walk(await zip.text(`${dir}_rels/${part.slice(slash + 1)}.rels`) ?? '', t => {
    const id = attr(t.attrs, 'Id'), to = attr(t.attrs, 'Target')
    if (t.name.endsWith('Relationship') && id && to) out.set(id, new URL(to, `http://x/${dir}`).pathname.slice(1))
  }, () => {})
  return out
}

export async function word(zip: Zip): Promise<Found> {
  const parts = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'].filter(p => zip.has(p))
  let text = ''
  for (const p of parts) text += wordText(await zip.text(p) ?? '') + '\n'
  return { text: tidy(text), about: 'Word document' }
}
function wordText(xml: string): string {
  let out = '', take = false, cells = 0, skip = 0
  walk(xml, t => {
    // The same words again, for old versions of Word.
    if (t.name === 'mc:Fallback') { if (t.open && !t.close) skip++; else if (!t.open) skip--; return }
    if (skip) return
    if (t.name === 'w:t') take = t.open && !t.close
    else if (t.name === 'w:tab' && t.open && !/w:val=/.test(t.attrs)) out += '\t'
    else if ((t.name === 'w:br' || t.name === 'w:cr') && t.open) out += cells ? ' ' : '\n'
    else if (t.name === 'w:tc') { if (t.open) cells++; else { cells--; out += '\t' } }
    else if (t.name === 'w:p' && t.close) out += cells ? ' ' : '\n'
    else if (t.name === 'w:tr' && t.close) out += '\n'
  }, s => { if (take && !skip) out += s })
  return out
}

export async function slides(zip: Zip): Promise<Found> {
  const rel = await links(zip, 'ppt/presentation.xml')
  const order: string[] = []
  walk(await zip.text('ppt/presentation.xml') ?? '', t => {
    const to = t.name === 'p:sldId' && t.open && rel.get(attr(t.attrs, 'r:id') ?? '')
    if (to) order.push(to)
  }, () => {})
  let text = ''
  for (const [i, part] of order.slice(0, 300).entries()) {
    text += `\nSlide ${i + 1}:\n${drawn(await zip.text(part) ?? '')}\n`
    const notes = [...(await links(zip, part)).values()].find(p => p.includes('notesSlide'))
    // A notes page also repeats its own page number.
    const said = notes ? tidy(drawn(await zip.text(notes) ?? '')).replace(/(^|\n)\d+$/, '') : ''
    if (said) text += `Speaker notes: ${said}\n`
  }
  return { text: order.length && /\n(?!Slide \d+:)[^\n]/.test(text) ? tidy(text) : '', about: many(order.length, 'slide') }
}
function drawn(xml: string): string {
  let out = '', take = false, cells = 0
  walk(xml, t => {
    if (t.name === 'a:t') take = t.open && !t.close
    else if (t.name === 'a:tc') { if (t.open) cells++; else { cells--; out += '\t' } }
    else if (t.name === 'a:br') out += '\n'
    else if ((t.name === 'a:p' && t.close)) out += cells ? ' ' : '\n'
    else if (t.name === 'a:tr' && t.close) out += '\n'
  }, s => { if (take) out += s })
  return out
}

const column = (ref: string) => { let n = 0; for (const c of ref) { const k = c.charCodeAt(0) - 64; if (k < 1 || k > 26) break; n = n * 26 + k } return n - 1 }

export async function workbook(zip: Zip): Promise<Found> {
  const rel = await links(zip, 'xl/workbook.xml')
  const sheets: { name: string; part: string; hidden: boolean }[] = []
  let from1904 = false
  walk(await zip.text('xl/workbook.xml') ?? '', t => {
    if (!t.open) return
    const tag = t.name.replace(/^\w+:/, '')
    if (tag === 'workbookPr') from1904 = /^(1|true)$/.test(attr(t.attrs, 'date1904') ?? '')
    const part = tag === 'sheet' && rel.get(attr(t.attrs, '\\w+:id') ?? '')
    if (part) sheets.push({ name: attr(t.attrs, 'name') ?? 'Sheet', part, hidden: /hidden/i.test(attr(t.attrs, 'state') ?? '') })
  }, () => {})

  const shared: string[] = []
  let take = false, sound = false, now = ''
  walk(await zip.text('xl/sharedStrings.xml') ?? '', t => {
    const tag = t.name.replace(/^\w+:/, '')
    if (tag === 't') take = t.open && !t.close && !sound
    else if (tag === 'rPh') sound = t.open && !t.close
    else if (tag === 'si') { if (t.open) now = ''; if (t.close) shared.push(now) }
  }, s => { if (take) now += s })

  const codes = new Map<number, string>(), looks: Look[] = []
  let inXfs = false
  walk(await zip.text('xl/styles.xml') ?? '', t => {
    const tag = t.name.replace(/^\w+:/, '')
    if (tag === 'numFmt' && t.open) codes.set(Number(attr(t.attrs, 'numFmtId')), attr(t.attrs, 'formatCode') ?? '')
    else if (tag === 'cellXfs') inXfs = t.open && !t.close
    else if (tag === 'xf' && t.open && inXfs) { const id = Number(attr(t.attrs, 'numFmtId')); looks.push(lookOf(id, codes.get(id))) }
  }, () => {})

  let text = '', rows = 0
  for (const s of sheets) {
    if (rows >= MAX_ROWS) break
    let body = '', cells: string[] = [], at = -1, kind = '', look: Look, value = '', on = false
    const xml = zip.has(s.part) ? await zip.text(s.part) ?? '' : ''
    walk(xml, t => {
      if (rows >= MAX_ROWS) return
      const tag = t.name.replace(/^\w+:/, '')
      if (tag === 'row') {
        if (t.open) { cells = []; at = -1 }
        if (t.close) { const l = line(cells); if (l) { body += l + '\n'; rows++ } }
      } else if (tag === 'c') {
        if (t.open) { const ref = attr(t.attrs, 'r'); at = ref ? column(ref) : at + 1; kind = attr(t.attrs, 't') ?? 'n'; look = looks[Number(attr(t.attrs, 's') ?? 0)]; value = '' }
        if (t.close && value !== '' && at >= 0 && at < MAX_COLUMNS) cells[at] = kind === 's' ? shared[Number(value)] ?? '' : kind === 'n' ? shown(Number(value), look, from1904) : kind === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : value
      } else if (tag === 'v' || tag === 't') on = t.open && !t.close
    }, x => { if (on) value += x })
    if (body) text += `\nSheet “${s.name}”${s.hidden ? ' (hidden)' : ''}:\n${body}`
  }
  return { text: tidy(text), about: many(sheets.length, 'sheet') }
}

/** LibreOffice and OpenOffice files keep everything in one part. */
export async function openDocument(zip: Zip): Promise<Found> {
  const xml = await zip.text('content.xml') ?? ''
  const kind = /<office:spreadsheet/.test(xml) ? 'spreadsheet' : /<office:presentation/.test(xml) ? 'presentation' : 'document'
  let out = '', cells: string[] = [], cell = '', repeat = 1, inCell = 0, para = 0, skip = 0, rows = 0, pages = 0
  const put = (s: string) => { if (inCell) cell += s; else out += s }
  walk(xml, t => {
    if (/^(office:annotation|text:tracked-changes)$/.test(t.name)) { if (t.open && !t.close) skip++; else if (!t.open) skip--; return }
    if (skip || rows >= MAX_ROWS) return
    if (t.name === 'text:p' || t.name === 'text:h') { if (t.open && !t.close) para++; else { if (!t.open) para--; put(inCell ? ' ' : '\n') } }
    else if (t.name === 'text:s' && t.open) put(' '.repeat(Math.min(20, Number(attr(t.attrs, 'text:c') ?? 1) || 1)))
    else if (t.name === 'text:tab' && t.open) put('\t')
    else if (t.name === 'text:line-break' && t.open) put(inCell ? ' ' : '\n')
    else if (t.name === 'draw:page' && t.open) out += `\nSlide ${++pages}:\n`
    else if (t.name === 'table:table' && t.open && kind === 'spreadsheet') { out += `\nSheet “${attr(t.attrs, 'table:name') ?? 'Sheet'}”:\n`; pages++ }
    else if (t.name === 'table:table-row') { if (t.open) cells = []; if (t.close) { const l = line(cells); if (l) { out += l + '\n'; rows++ } } }
    else if (t.name === 'table:table-cell' || t.name === 'table:covered-table-cell') {
      if (t.open) { inCell++; cell = ''; repeat = Number(attr(t.attrs, 'table:number-columns-repeated') ?? 1) || 1 }
      if (t.close) { inCell--; for (let i = 0; i < repeat && cells.length < MAX_COLUMNS; i++) cells.push(cell) }
    }
  }, s => { if (para && !skip) put(s) })
  return { text: tidy(out), about: kind === 'document' ? 'document' : many(pages, kind === 'presentation' ? 'slide' : 'sheet') }
}

export async function book(zip: Zip): Promise<Found> {
  const root = attr((await zip.text('META-INF/container.xml') ?? '').match(/<rootfile\b[^>]*>/)?.[0] ?? '', 'full-path') ?? ''
  const files = new Map<string, string>(), order: string[] = []
  walk(await zip.text(root) ?? '', t => {
    const tag = t.name.replace(/^\w+:/, '')
    if (!t.open) return
    if (tag === 'item') files.set(attr(t.attrs, 'id') ?? '', decodeURIComponent(new URL(attr(t.attrs, 'href') ?? '', `http://x/${root}`).pathname.slice(1)))
    else if (tag === 'itemref') order.push(files.get(attr(t.attrs, 'idref') ?? '') ?? '')
  }, () => {})
  let text = ''
  for (const p of order) { if (text.length > 2_000_000) break; if (zip.has(p)) text += htmlText(await zip.text(p) ?? '') + '\n\n' }
  return { text: tidy(text), about: 'e-book' }
}
