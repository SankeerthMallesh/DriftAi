/** Smooth lines that never rise above or dip below the real points (a monotone curve). */
export interface Dot { x: number; y: number }
const r = (n: number) => Math.round(n * 100) / 100
export function curve(p: Dot[]): string {
  if (!p.length) return ''
  if (p.length === 1) return `M${r(p[0].x)},${r(p[0].y)}`
  const slope = p.slice(1).map((b, n) => (b.y - p[n].y) / (b.x - p[n].x || 1))
  const at = p.map((_, n) => n === 0 ? slope[0] : n === p.length - 1 ? slope[n - 1] : slope[n - 1] * slope[n] <= 0 ? 0 : 2 / (1 / slope[n - 1] + 1 / slope[n]))
  return p.slice(1).reduce((d, b, n) => { const a = p[n], h = (b.x - a.x) / 3; return `${d}C${r(a.x + h)},${r(a.y + h * at[n])} ${r(b.x - h)},${r(b.y - h * at[n + 1])} ${r(b.x)},${r(b.y)}` }, `M${r(p[0].x)},${r(p[0].y)}`)
}
/** A round top for the axis and evenly spaced steps up to it. */
export function ticks(max: number, steps = 4): number[] {
  const rough = Math.max(1, max) / steps, unit = 10 ** Math.floor(Math.log10(rough)), step = Math.max(1, [1, 2, 2.5, 5, 10].map(m => m * unit).find(s => s >= rough && Number.isInteger(s)) ?? Math.ceil(rough))
  return Array.from({ length: steps + 1 }, (_, n) => n * step)
}

/** Circles whose AREA follows the number, packed by hand-picked places: the biggest left, the rest around it. */
export function bubbles(shares: number[], w = 250, h = 214): { x: number; y: number; r: number }[] {
  if (!shares.length) return []
  const top = Math.max(...shares), size = (s: number, big: number) => Math.max(17, big * Math.sqrt(s / top))
  const big = shares.length === 1 ? 92 : 74, rs = shares.map(s => size(s, big)), [a, b = 0, c = 0, d = 0] = rs
  const first = { x: shares.length === 1 ? w / 2 : a + 4, y: shares.length === 1 ? h / 2 : h * .52, r: a }
  // Neighbours touch by the same small amount, so no circle ever covers another one's number.
  const TOUCH = 5, beside = (radius: number, angle: number) => ({ x: first.x + Math.cos(angle) * (a + radius - TOUCH), y: first.y + Math.sin(angle) * (a + radius - TOUCH), r: radius })
  const apart = (p: number, q: number) => { const m = a + p - TOUCH, n = a + q - TOUCH, o = p + q - TOUCH; return Math.acos(Math.max(-1, Math.min(1, (m * m + n * n - o * o) / (2 * m * n)))) }
  const out = [first], lean = c ? apart(b, c) * (d ? .5 : .55) : 0
  if (b) out.push(beside(b, d ? lean * .35 : lean))
  if (c) out.push(beside(c, (d ? lean * .35 : lean) - apart(b, c)))
  if (d) out.push(beside(d, lean * .35 + apart(b, d)))
  // Keep the whole group inside the box.
  const left = Math.min(...out.map(o => o.x - o.r)), right = Math.max(...out.map(o => o.x + o.r)), up = Math.min(...out.map(o => o.y - o.r)), down = Math.max(...out.map(o => o.y + o.r))
  const k = Math.min(1, w / (right - left), h / (down - up)), dx = (w - (right - left) * k) / 2 - left * k, dy = (h - (down - up) * k) / 2 - up * k
  return out.map(o => ({ x: r(o.x * k + dx), y: r(o.y * k + dy), r: r(o.r * k) }))
}

/** Land on a coarse grid: for every 5 degrees of latitude, from 75 north to 50 south, the stretches of longitude with land. Drawn by hand, for decoration. */
const LAND: [number, number][][] = [
  [[-125, -90], [-60, -20], [15, 20], [55, 60], [85, 115]],
  [[-160, -100], [-95, -70], [-52, -25], [18, 32], [50, 180]],
  [[-165, -90], [-75, -65], [-52, -40], [-23, -15], [12, 178]],
  [[-160, -95], [-78, -65], [-46, -43], [6, 12], [18, 165]],
  [[-133, -93], [-80, -60], [-6, -3], [9, 14], [22, 137], [156, 162]],
  [[-128, -56], [-9, 1], [6, 140]],
  [[-124, -65], [0, 135], [141, 144]],
  [[-124, -73], [-8, -1], [9, 18], [21, 24], [27, 48], [52, 126], [140, 142]],
  [[-121, -77], [-6, 10], [36, 120], [127, 129], [134, 140]],
  [[-114, -94], [-83, -81], [-10, 48], [50, 121], [130, 132]],
  [[-111, -98], [-81, -79], [-15, 55], [69, 90], [94, 116], [121, 121]],
  [[-105, -88], [-77, -70], [-17, 38], [43, 58], [73, 85], [94, 109]],
  [[-97, -84], [-16, 42], [45, 52], [75, 80], [97, 109], [120, 122]],
  [[-86, -84], [-75, -62], [-14, 47], [77, 79], [99, 106], [122, 125]],
  [[-79, -52], [-9, 47], [80, 81], [98, 102], [114, 118], [125, 126]],
  [[-80, -50], [9, 43], [99, 104], [110, 117], [120, 122]],
  [[-80, -36], [12, 39], [103, 106], [111, 115], [120, 122], [133, 145]],
  [[-78, -35], [13, 39], [107, 114], [140, 148]],
  [[-76, -38], [12, 40], [47, 50], [126, 136], [142, 144]],
  [[-72, -39], [12, 37], [44, 49], [123, 146]],
  [[-70, -41], [14, 35], [44, 47], [114, 150]],
  [[-71, -48], [15, 32], [114, 153]],
  [[-71, -51], [17, 30], [115, 152]],
  [[-73, -58], [19, 25], [117, 122], [136, 150]],
  [[-73, -62], [142, 147], [173, 177]],
  [[-74, -65], [146, 147], [169, 173]],
  [[-75, -67], [168, 170]],
]
export function landDots(step = 3.6): Dot[] {
  const out: Dot[] = []
  for (let row = 0, lat = 76; lat > -56; row++, lat -= step * .87) {
    const spans = LAND[Math.min(LAND.length - 1, Math.max(0, Math.round((75 - lat) / 5)))]
    for (let lon = -168 + (row % 2) * step / 2; lon <= 180; lon += step) if (spans.some(([a, b]) => lon >= a - 1 && lon <= b + 1)) out.push({ x: r((lon + 168) / 348 * 100), y: r((76 - lat) / 132 * 100) })
  }
  return out
}
