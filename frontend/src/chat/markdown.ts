/**
 * Reads an answer's simple formatting: bold, lists, small tables and code. Rich.tsx shows it as text
 * inside React elements, so nothing an AI writes can become a link, an image or a script.
 */
export type Block =
  | { kind: 'p'; text: string } | { kind: 'h'; text: string } | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: { text: string; deep: boolean }[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

const LIST = /^(\s*)(?:([-*•])|(\d{1,3})[.)])\s+(.+)$/
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
const isRule = (l: string | undefined) => !!l && l.includes('-') && l.includes('|') && /^[\s|:-]+$/.test(l)

export function blocks(answer: string): Block[] {
  const out: Block[] = [], lines = answer.replace(/\r/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/\\[()[\]]/g, '').split('\n')
  let para: string[] = []
  const flush = () => { if (para.length) out.push({ kind: 'p', text: para.join('\n') }); para = [] }
  for (let n = 0; n < lines.length; n++) {
    const l = lines[n], item = LIST.exec(l), last = out.at(-1)
    if (/^\s*```/.test(l)) {
      flush()
      const code: string[] = []
      while (++n < lines.length && !/^\s*```/.test(lines[n])) code.push(lines[n])
      out.push({ kind: 'code', text: code.join('\n') })
    } else if (l.includes('|') && isRule(lines[n + 1])) {
      flush()
      const head = cells(l), rows: string[][] = []
      n++
      while (n + 1 < lines.length && lines[n + 1].includes('|')) { const r = cells(lines[++n]); rows.push(head.map((_, c) => r[c] ?? '')) }
      out.push({ kind: 'table', head, rows })
    } else if (/^\s*#{1,6}\s+\S/.test(l)) {
      flush()
      out.push({ kind: 'h', text: l.replace(/^\s*#+\s+/, '').replace(/\s*#+\s*$/, '') })
    } else if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l)) flush()
    else if (item) {
      const open = para.length === 0 && last?.kind === 'list' ? last : null
      flush()
      const ordered = !!item[3], deep = item[1].length >= 2 && !!open
      if (open && (deep || open.ordered === ordered)) open.items.push({ text: item[4], deep })
      else out.push({ kind: 'list', ordered, start: Number(item[3] ?? 1), items: [{ text: item[4], deep: false }] })
    } else if (!l.trim()) flush()
    else if (/^\s{2,}\S/.test(l) && para.length === 0 && last?.kind === 'list') last.items.at(-1)!.text += `\n${l.trim()}`
    else para.push(l.replace(/^\s*>\s?/, ''))
  }
  flush()
  return out
}

/** Marks need a word right inside them, so "5 * 3 * 2" stays a sum. */
export const MARK = /`([^`\n]+)`|\*\*(\S(?:[^\n]*?\S)?)\*\*|__(\S(?:[^\n]*?\S)?)__|(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])|\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g
