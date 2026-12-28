/** The days a page was saved, kept as dates and counts only. */
const daysKey = (scope: string) => 'drift-site-days:' + scope
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function readDays(scope: string): Record<string, number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(daysKey(scope)) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, n]) => /^\d{4}-\d\d-\d\d$/.test(k) && Number.isInteger(n) && (n as number) > 0)) as Record<string, number> : {}
  } catch { return {} }
}
export function noteSave(scope: string, now = new Date()) {
  const days = readDays(scope), today = dayOf(now)
  days[today] = (days[today] ?? 0) + 1
  try { localStorage.setItem(daysKey(scope), JSON.stringify(Object.fromEntries(Object.entries(days).sort().slice(-400)))) } catch { /* the page itself was saved; only this mark is lost */ }
}
