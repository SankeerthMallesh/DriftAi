/**
 * Logo maker. Every mark is drawn here from simple shapes, so letters are always spelled right and
 * the result is a sharp vector (the free picture model garbles text, so it never draws logos).
 * A logo is three choices: what is drawn (mark), what it sits in (shape) and how it is filled (tone).
 */
import { guessArt } from './illustrations.ts'
import type { Illustration } from './illustrations.ts'

export const LOGO_LETTERS = ['initial', 'monogram'] as const
export const LOGO_PATTERNS = ['petals', 'rings', 'tiles', 'stripes', 'wave'] as const
export const LOGO_SYMBOLS = ['leaf', 'cup', 'loaf', 'paw', 'home', 'book', 'scissors', 'spark', 'peak', 'sun', 'heart', 'bloom', 'wheel', 'camera', 'note', 'wrench', 'brush', 'dumbbell', 'tooth', 'spool', 'bowl', 'bars'] as const
export const LOGO_MARKS = [...LOGO_LETTERS, ...LOGO_PATTERNS, ...LOGO_SYMBOLS] as const
export const LOGO_SHAPES = ['circle', 'square', 'arch', 'hexagon', 'none'] as const
export const LOGO_TONES = ['solid', 'soft', 'outline'] as const

export type LogoMark = (typeof LOGO_MARKS)[number]
export interface Logo { mark: LogoMark; shape: (typeof LOGO_SHAPES)[number]; tone: (typeof LOGO_TONES)[number] }
/** `main` fills the shape, `on` is readable on it, `soft` is a pale tint, `page` is what's behind. */
export interface LogoColors { main: string; on: string; soft: string; page: string }

const HEX = /^#[0-9a-f]{6}$/i
const line = (d: string, c: string, w = 3.5) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const dot = (x: number, y: number, r: number, c: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const oval = (x: number, y: number, rx: number, ry: number, c: string, turn = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}"${turn}/>`
const box = (x: number, y: number, w: number, h: number, r: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
const fill = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`
const round = (n: number, fn: (deg: number) => string) => Array.from({ length: n }, (_, i) => fn((360 / n) * i)).join('')
const at = (deg: number, r: number) => [32 + r * Math.cos((deg - 90) * Math.PI / 180), 32 + r * Math.sin((deg - 90) * Math.PI / 180)].map(v => Math.round(v * 10) / 10)

/** Each drawing on a 64 by 64 canvas. `f` is the drawing colour, `b` what shows through the gaps. */
const DRAW: Record<Exclude<LogoMark, 'initial' | 'monogram'>, (f: string, b: string) => string> = {
  petals: f => round(6, d => oval(32, 21, 5.5, 10.5, f, ` transform="rotate(${d} 32 32)"`)),
  rings: f => `${dot(32, 32, 5, f)}${line('M32 21A11 11 0 1 1 21 32', f, 4)}${line('M32 12A20 20 0 1 1 12 32', f, 4)}`,
  tiles: f => `${fill('M14 14H31V31A17 17 0 0 1 14 14Z', f)}${fill('M50 14V31H33A17 17 0 0 1 50 14Z', f)}${fill('M14 50A17 17 0 0 1 31 33V50Z', f)}${dot(41.5, 41.5, 8.5, f)}`,
  stripes: f => `${fill('M13 31A19 19 0 0 1 51 31Z', f)}${box(13, 34.5, 38, 4, 2, f)}${box(17, 42, 30, 3.6, 1.8, f)}${box(23, 48.6, 18, 3, 1.5, f)}`,
  wave: f => `${line('M11 24C18 17 25 17 32 24S46 31 53 24', f, 4.5)}${line('M11 34C18 27 25 27 32 34S46 41 53 34', f, 4.5)}${line('M11 44C18 37 25 37 32 44S46 51 53 44', f, 4.5)}`,
  leaf: (f, b) => fill('M17 47C11 28 24 14 51 13C53 38 38 54 17 47Z', f) + line('M13 52C22 40 31 31 42 23', b, 3),
  cup: f => fill('M15 25H44V37C44 45 38 50 29.5 50S15 45 15 37Z', f) + line('M45 29H47.5C51 29 52.5 31.5 52.5 34S51 39.5 44 39.5', f, 3.5) + line('M24 19C22 16 26 14 24 11M35 19C33 16 37 14 35 11', f, 3),
  loaf: (f, b) => fill('M11 37C11 24 21 18 32 18S53 24 53 37C53 43 50 47 45 47H19C14 47 11 43 11 37Z', f) + line('M22 26L26 36M31 24L35 34M40 25L44 35', b, 3),
  paw: f => oval(32, 42, 11.5, 9.5, f) + oval(17, 31, 4.6, 6.2, f, ' transform="rotate(-18 17 31)"') + oval(26.5, 21, 4.8, 6.8, f) + oval(37.5, 21, 4.8, 6.8, f) + oval(47, 31, 4.6, 6.2, f, ' transform="rotate(18 47 31)"'),
  home: (f, b) => fill('M32 12L54 31H47.5V50H16.5V31H10Z', f) + fill('M27.5 50V40A4.5 4.5 0 0 1 36.5 40V50Z', b),
  book: f => fill('M30.2 20C24 16 17 15 10.5 16V45C17 44 24 45 30.2 49Z', f) + fill('M33.8 20C40 16 47 15 53.5 16V45C47 44 40 45 33.8 49Z', f),
  scissors: f => `<g fill="none" stroke="${f}" stroke-width="3.8"><circle cx="19" cy="20" r="6.5"/><circle cx="19" cy="44" r="6.5"/></g>` + line('M24.5 24L51 45M24.5 40L51 19', f, 4),
  spark: f => fill('M32 10C34 25 39 30 54 32C39 34 34 39 32 54C30 39 25 34 10 32C25 30 30 25 32 10Z', f),
  peak: (f, b) => fill('M8 49L26 18L37 36L43 27L56 49Z', f) + line('M20.5 30L25 34L29 29L32.5 32', b, 3),
  sun: f => dot(32, 32, 10, f) + round(8, d => { const [x1, y1] = at(d, 15.5), [x2, y2] = at(d, 21); return line(`M${x1} ${y1}L${x2} ${y2}`, f, 3.8) }),
  heart: f => fill('M32 52C15 40 11 31 11 24.5C11 17.5 16 13 21.5 13C26 13 30 15.5 32 19.5C34 15.5 38 13 42.5 13C48 13 53 17.5 53 24.5C53 31 49 40 32 52Z', f),
  bloom: (f, b) => round(6, d => { const [x, y] = at(d, 12.5); return dot(x, y, 7.6, f) }) + dot(32, 32, 5.6, b) + dot(32, 32, 2.6, f),
  wheel: f => `<circle cx="32" cy="32" r="19" fill="none" stroke="${f}" stroke-width="4.2"/>` + dot(32, 32, 4.4, f) + round(8, d => { const [x, y] = at(d, 18); return line(`M32 32L${x} ${y}`, f, 2.2) }),
  camera: (f, b) => box(11, 21, 42, 28, 6, f) + fill('M24 22L27.5 14.5H36.5L40 22Z', f) + dot(32, 35, 9.5, b) + dot(32, 35, 5.4, f),
  note: f => oval(20.5, 46, 7.2, 5.6, f) + oval(43, 41.5, 7.2, 5.6, f) + line('M26 46V19L48.5 14V41', f, 4),
  wrench: f => fill('M46.5 12.5A12.5 12.5 0 0 0 31 28L13 46A4.8 4.8 0 0 0 19.5 52.5L37.5 34.5A12.5 12.5 0 0 0 53 19L45 26.5L38.5 20.5Z', f),
  brush: f => fill('M48.5 11.5L53.5 16.5L35 38L28 31Z', f) + fill('M26 33L33 40C32 49 24 53 11.5 51C17.5 47 17 35 26 33Z', f),
  dumbbell: f => box(20, 29, 24, 6, 2, f) + box(15, 19, 8, 26, 3, f) + box(41, 19, 8, 26, 3, f) + box(8.5, 24.5, 5, 15, 2.2, f) + box(50.5, 24.5, 5, 15, 2.2, f),
  tooth: f => fill('M20 13.5C25 11.5 28 15.5 32 15.5S39 11.5 44 13.5C52 17 51.5 27 48 34.5C45 41.5 45 52 40 52C36 52 37 40 32 40S28 52 24 52C19 52 19 41.5 16 34.5C12.5 27 12 17 20 13.5Z', f),
  spool: (f, b) => box(17, 11.5, 30, 7, 2.5, f) + box(17, 45.5, 30, 7, 2.5, f) + box(21.5, 21, 21, 22, 2, f) + line('M22 28L42 25M22 34L42 31M22 40L42 37', b, 2.2),
  bowl: f => fill('M10 32H54C54 43 45 51 32 51S10 43 10 32Z', f) + line('M22 26C20 22 24 20 22 16M32 26C30 22 34 20 32 16M42 26C40 22 44 20 42 16', f, 3),
  bars: f => box(13, 34, 9.5, 16, 2.4, f) + box(27.2, 24, 9.5, 26, 2.4, f) + box(41.5, 14, 9.5, 36, 2.4, f),
}

const SHAPE: Record<Exclude<Logo['shape'], 'none'>, (paint: string) => string> = {
  circle: p => `<circle cx="32" cy="32" r="30" ${p}/>`,
  square: p => `<rect x="2" y="2" width="60" height="60" rx="15" ${p}/>`,
  arch: p => `<path d="M4 62V30A28 28 0 0 1 60 30V62Z" stroke-linejoin="round" ${p}/>`,
  hexagon: p => `<path d="M32 3L57 17.5V46.5L32 61L7 46.5V17.5Z" stroke-linejoin="round" ${p}/>`,
}

const chars = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** The letters a mark shows: the first letter, or the first letters of the first two real words. */
export function logoLetters(name: string, mark: 'initial' | 'monogram'): string {
  const words = chars(name)
  const real = words.filter(w => !/^(?:the|and|of|a|an|by|at|for)$/i.test(w))
  const use = real.length ? real : words
  const letters = (mark === 'initial' ? use.slice(0, 1) : use.slice(0, 2)).map(w => [...w][0].toUpperCase()).join('')
  return letters || 'D'
}

/** The logo as an inline SVG. All text is letters or digits from the name; colours are plain hex. */
export function logoSvg(logo: Logo, name: string, colors: LogoColors, opts: { serif?: boolean; className?: string; standalone?: boolean } = {}): string {
  for (const c of Object.values(colors)) if (!HEX.test(c)) throw new Error('logo received an invalid colour')
  const bare = logo.shape === 'none'
  const front = bare || logo.tone !== 'solid' ? colors.main : colors.on
  const back = bare || logo.tone === 'outline' ? colors.page : logo.tone === 'soft' ? colors.soft : colors.main
  const plate = logo.shape === 'none' ? '' : SHAPE[logo.shape](logo.tone === 'outline' ? `fill="none" stroke="${colors.main}" stroke-width="3.5"` : `fill="${back}"`)
  let art: string
  if (logo.mark === 'initial' || logo.mark === 'monogram') {
    const letters = logoLetters(name, logo.mark)
    const size = letters.length > 1 ? (bare ? 36 : 26) : bare ? 54 : 38
    const drop = logo.shape === 'arch' ? 4 : 0
    art = `<text x="32" y="${32 + drop}" dy=".35em" text-anchor="middle" font-family="${opts.serif ? 'Georgia, Palatino, serif' : 'system-ui, Helvetica, Arial, sans-serif'}" font-weight="700" font-size="${size}" letter-spacing="${letters.length > 1 ? -1 : 0}" fill="${front}">${letters}</text>`
  } else {
    const inner = DRAW[logo.mark](front, back)
    art = bare ? `<g transform="translate(32 32) scale(1.24) translate(-32 -32)">${inner}</g>` : `<g transform="translate(32 ${logo.shape === 'arch' ? 36 : 32}) scale(.74) translate(-32 -32)">${inner}</g>`
  }
  return `<svg${opts.className ? ` class="${opts.className}"` : ''}${opts.standalone ? ' xmlns="http://www.w3.org/2000/svg" width="512" height="512"' : ''} viewBox="0 0 64 64" aria-hidden="true">${plate}${art}</svg>`
}

const FROM_ART: Record<Illustration, LogoMark> = {
  dog: 'paw', cat: 'paw', paw: 'paw', bread: 'loaf', coffee: 'cup', cake: 'heart', bowl: 'bowl', taco: 'bowl', bike: 'wheel', wrench: 'wrench',
  scissors: 'scissors', flower: 'bloom', plant: 'leaf', leaf: 'leaf', house: 'home', piano: 'note', note: 'note', book: 'book', camera: 'camera',
  lotus: 'petals', vase: 'rings', mountain: 'peak', heart: 'heart', briefcase: 'bars', chart: 'bars', sparkle: 'spark', dumbbell: 'dumbbell',
  yarn: 'spool', laptop: 'tiles', car: 'wheel', brush: 'brush', tooth: 'tooth', sun: 'sun', tent: 'peak',
}

function seedOf(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const pick = <T,>(list: readonly T[], n: number): T => list[n % list.length]

/** What the business is, for choosing a drawing: its own words first, then the site's hero art. */
export interface LogoSubject { name: string; about: string; art?: Illustration }
const symbolFor = (s: LogoSubject): LogoMark | null => {
  const art = guessArt(s.name) ?? s.art ?? guessArt(s.about)
  return art ? FROM_ART[art] : null
}

/** The logo a site gets when nobody has chosen one: always the same for the same business. */
export function defaultLogo(s: LogoSubject): Logo {
  const n = seedOf(s.name)
  return { mark: symbolFor(s) ?? 'monogram', shape: pick(['circle', 'square', 'arch', 'hexagon'] as const, n), tone: 'solid' }
}

/** Six different ideas for one business. `round` 0, 1, 2… gives a new set each time. */
export function logoIdeas(s: LogoSubject, roundNo: number): Logo[] {
  const n = seedOf(`${s.name}#${roundNo}`)
  const symbol = symbolFor(s)
  const patterns = LOGO_PATTERNS.map((_, i) => pick(LOGO_PATTERNS, i + (n >>> 3)))
  const marks: LogoMark[] = [symbol ?? patterns[3], symbol ?? patterns[2], 'monogram', patterns[0], 'initial', patterns[1]]
  const shapes = LOGO_SHAPES.map((_, i) => pick(LOGO_SHAPES, i + n))
  const out: Logo[] = []
  marks.forEach((mark, i) => {
    let logo: Logo = { mark, shape: shapes[i % shapes.length], tone: pick(LOGO_TONES, i + (n >>> 6)) }
    // Letters with nothing around them read as plain text, so they always sit in a shape.
    if (logo.shape === 'none' && (mark === 'initial' || mark === 'monogram')) logo = { ...logo, shape: 'circle' }
    for (let k = 1; out.some(o => o.mark === logo.mark && o.shape === logo.shape && o.tone === logo.tone) && k < 4; k++) logo = { ...logo, tone: pick(LOGO_TONES, i + k + (n >>> 6)) }
    out.push(logo)
  })
  return out
}
