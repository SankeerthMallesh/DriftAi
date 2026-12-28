/** Turning stored spreadsheet values back into what the person sees in the cell. */
export const MAX_COLUMNS = 80
export const MAX_ROWS = 30_000

const BUILT_IN: Record<number, 'date' | 'time' | 'both' | 'percent'> = { 9: 'percent', 10: 'percent', 14: 'date', 15: 'date', 16: 'date', 17: 'date', 18: 'time', 19: 'time', 20: 'time', 21: 'time', 22: 'both', 45: 'time', 46: 'time', 47: 'time' }
export type Look = 'date' | 'time' | 'both' | 'percent' | undefined

export function lookOf(id: number, code?: string): Look {
  if (code === undefined) return BUILT_IN[id]
  const c = code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '')
  if (c.includes('%')) return 'percent'
  const date = /[yd]/i.test(c), time = /[hs]/i.test(c)
  return date && time ? 'both' : date || (/m/i.test(c) && !time && !/[0#?]/.test(c)) ? 'date' : time ? 'time' : undefined
}

const short = (n: number) => String(Number(n.toPrecision(12)))

export function shown(n: number, look: Look, from1904 = false): string {
  if (!Number.isFinite(n)) return ''
  if (look === 'percent') return `${short(n * 100)}%`
  if (!look || n < 0 || n > 2_958_466) return short(n)
  // Excel counts a 29 February 1900 that never happened.
  const day = from1904 ? n + 1462 : n < 60 ? n + 1 : n
  const iso = new Date(Math.round((day - 25_569) * 86_400) * 1000).toISOString()
  const time = iso.slice(11, 19).replace(/:00$/, '')
  if (look === 'time') return n >= 1 ? short(n * 24) + ' hours' : time
  return look === 'date' || time === '00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`
}

const quote = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return /[",]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
/** One row as CSV, without the empty cells at its end. */
export function line(cells: (string | undefined)[]): string {
  let n = Math.min(cells.length, MAX_COLUMNS)
  while (n && !cells[n - 1]?.trim()) n--
  return Array.from({ length: n }, (_, i) => quote(cells[i] ?? '')).join(',')
}
