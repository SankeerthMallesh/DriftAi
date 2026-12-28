/**
 * The eight advisors, drawn as vector art. A drawing stays sharp at any size, and its eyes, glasses
 * and bow tie are separate parts that bot-avatar.css can move.
 *
 * Everything here is fixed text written in this file. The only outside values are the specialist id,
 * an instance id (letters and digits only) and a whole-number hue, so the markup is safe to inline.
 * The drawing uses gradients only: no filters, no images and nothing loaded from elsewhere.
 */
import type { BotId } from './types.ts'

/** Light, base, deep and shadow tone of the clay body. */
type Tones = readonly [string, string, string, string]

const TONES: Record<BotId, Tones> = {
  cfo_bot: ['#6be2ff', '#1cc3ef', '#0aa2d4', '#04658f'],
  supply_chain_bot: ['#ffffff', '#f4f5f9', '#d9dce7', '#8b92a8'],
  analyst_bot: ['#ffdc63', '#ffc21a', '#f1a300', '#ad6200'],
  marketing_bot: ['#e57af8', '#cb4ee8', '#ab2ecf', '#66128a'],
  risk_bot: ['#ff9149', '#ff6b1c', '#ea5005', '#992b00'],
  finance_bot: ['#cdf763', '#a6e730', '#84cc16', '#467f04'],
  cx_bot: ['#ff97c6', '#fb66a6', '#ea4590', '#9e1b56'],
  ops_bot: ['#62a8ff', '#2f7ff6', '#1b62de', '#0c3893'],
}

export const BOT_ART_IDS = Object.keys(TONES) as BotId[]

/** Each character blinks on its own beat, so a row of them never blinks together. */
const BEAT: Record<BotId, number> = {
  cfo_bot: 0, supply_chain_bot: 1.3, analyst_bot: 2.9, marketing_bot: 0.7,
  risk_bot: 3.6, finance_bot: 2.1, cx_bot: 4.4, ops_bot: 1.8,
}

const INK = '#141418'

export const SHAPES = ['triangle', 'cloud', 'heart', 'cookie', 'frog', 'bunny', 'pebble', 'block', 'drop'] as const
export const TEXTURES = ['matte', 'fuzzy', 'knit', 'dots', 'stripes', 'speckle', 'glossy'] as const
export const EYES = ['tall', 'round', 'sleepy', 'happy', 'googly'] as const
export const EYEWEAR = ['none', 'glasses', 'monocle', 'round-shades', 'shades'] as const
export const HATS = ['none', 'beret', 'cap', 'beanie', 'top-hat', 'headphones'] as const
export const NECKWEAR = ['none', 'bow-tie', 'tie', 'scarf'] as const
export type Shape = (typeof SHAPES)[number]
type AnyShape = Shape | 'peak'
export interface Parts {
  shape: AnyShape
  texture: (typeof TEXTURES)[number]
  eyes: (typeof EYES)[number]
  eyewear: (typeof EYEWEAR)[number]
  hat: (typeof HATS)[number]
  neck: (typeof NECKWEAR)[number]
  /** Colour of glasses, hat and neckwear (0 to 359); null is black. */
  trim: number | null
}

/** How each advisor looks until someone changes it. */
export const DEFAULT_PARTS: Record<BotId, Parts> = {
  cfo_bot: { shape: 'triangle', texture: 'matte', eyes: 'tall', eyewear: 'shades', hat: 'none', neck: 'bow-tie', trim: null },
  supply_chain_bot: { shape: 'cloud', texture: 'matte', eyes: 'tall', eyewear: 'none', hat: 'none', neck: 'none', trim: null },
  analyst_bot: { shape: 'peak', texture: 'matte', eyes: 'sleepy', eyewear: 'glasses', hat: 'none', neck: 'bow-tie', trim: null },
  marketing_bot: { shape: 'heart', texture: 'matte', eyes: 'tall', eyewear: 'round-shades', hat: 'none', neck: 'none', trim: null },
  risk_bot: { shape: 'cookie', texture: 'matte', eyes: 'round', eyewear: 'monocle', hat: 'none', neck: 'none', trim: null },
  finance_bot: { shape: 'frog', texture: 'matte', eyes: 'googly', eyewear: 'none', hat: 'none', neck: 'bow-tie', trim: null },
  cx_bot: { shape: 'bunny', texture: 'matte', eyes: 'happy', eyewear: 'none', hat: 'headphones', neck: 'none', trim: null },
  ops_bot: { shape: 'pebble', texture: 'matte', eyes: 'tall', eyewear: 'none', hat: 'beret', neck: 'none', trim: null },
}

export function tonesFor(id: BotId, hue: number | null): Tones {
  if (hue === null) return TONES[id]
  return [`hsl(${hue} 82% 71%)`, `hsl(${hue} 76% 58%)`, `hsl(${hue} 70% 47%)`, `hsl(${hue} 70% 27%)`]
}

/** Surface patterns, clipped to the body. Matte has none. */
const TEXTURE: Record<Parts['texture'], (u: string, t: Tones) => string> = {
  matte: () => '',
  glossy: () => '',
  fuzzy: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="17" height="15" patternTransform="rotate(-10)"><g fill="none" stroke-width="1.3" stroke-linecap="round"><path d="M2 2q1.6 2 1.5 4.5M9 9q1.5 1.7 1.4 4M14 1q-.4 2 .6 4" stroke="${t[3]}" stroke-opacity=".2"/><path d="M6 1q-1.4 2-1.2 4.4M12.5 5q-1.3 1.8-1 4M3.5 9.5q-1 1.8-.7 3.6" stroke="#fff" stroke-opacity=".3"/></g></pattern>`,
  knit: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="15" height="11"><rect width="15" height="11" fill="${t[3]}" fill-opacity=".17"/>${[-5.5, 5.5, 16.5].map(y => `<g fill="${t[1]}"><ellipse cx="4" cy="${y}" rx="2.9" ry="7" transform="rotate(-30 4 ${y})"/><ellipse cx="11" cy="${y}" rx="2.9" ry="7" transform="rotate(30 11 ${y})"/></g><g fill="#fff" fill-opacity=".16"><ellipse cx="3.5" cy="${y - 1}" rx="1.3" ry="5" transform="rotate(-30 3.5 ${y - 1})"/><ellipse cx="10.5" cy="${y - 1}" rx="1.3" ry="5" transform="rotate(30 10.5 ${y - 1})"/></g>`).join('')}</pattern>`,
  dots: u => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="30" height="30" patternTransform="rotate(18)"><g fill="#fff" fill-opacity=".42"><circle cx="8" cy="8" r="4.4"/><circle cx="23" cy="23" r="4.4"/></g></pattern>`,
  stripes: u => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="40" height="30"><path d="M-20 9Q-10 3 0 9T20 9T40 9T60 9" transform="translate(0 4)" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="10"/></pattern>`,
  speckle: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="37" height="33" patternTransform="rotate(11)"><g fill="${t[3]}" fill-opacity=".4"><circle cx="5" cy="6" r="1.7"/><circle cx="17" cy="13" r="1.1"/><circle cx="29" cy="5" r="2.1"/><circle cx="10" cy="24" r="1.4"/><circle cx="25" cy="27" r="1.8"/><circle cx="34" cy="19" r="1"/></g></pattern>`,
}

/** Stroke widths of the rim, thinnest last. Each step is too faint to see, so together they fall off smoothly. */
const RIM = Array.from({ length: 26 }, (_, i) => Math.round(560 * (1 - i / 26) ** 1.9) / 10)

const n = (x: number) => String(Math.round(x * 10) / 10)

/** Black by default, or shades of the chosen trim colour. */
const trimTones = (trim: number | null) =>
  trim === null ? (['#4d4d57', '#1d1d22', '#060607', INK] as const) : ([`hsl(${trim} 58% 54%)`, `hsl(${trim} 62% 38%)`, `hsl(${trim} 66% 25%)`, `hsl(${trim} 64% 27%)`] as const)

function defs(u: string, t: Tones, p: Parts) {
  const k = trimTones(p.trim)
  return `<defs>${TEXTURE[p.texture](u, t)}
<radialGradient id="${u}b" gradientUnits="userSpaceOnUse" cx="88" cy="48" r="150"><stop offset="0" stop-color="${t[0]}"/><stop offset=".42" stop-color="${t[1]}"/><stop offset="1" stop-color="${t[2]}"/></radialGradient>
<linearGradient id="${u}s" gradientUnits="userSpaceOnUse" x1="0" y1="92" x2="0" y2="184"><stop offset="0" stop-color="${t[3]}" stop-opacity="0"/><stop offset="1" stop-color="${t[3]}" stop-opacity=".24"/></linearGradient>
<radialGradient id="${u}h" gradientUnits="userSpaceOnUse" cx="78" cy="40" r="96"><stop offset="0" stop-color="#fff" stop-opacity="${p.texture === 'glossy' ? '.5' : '.16'}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<radialGradient id="${u}l" cx=".44" cy=".4" r=".6"><stop offset=".6" stop-color="${t[3]}" stop-opacity="0"/><stop offset="1" stop-color="${t[3]}" stop-opacity=".17"/></radialGradient>
<linearGradient id="${u}k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${k[0]}"/><stop offset=".42" stop-color="${k[1]}"/><stop offset="1" stop-color="${k[2]}"/></linearGradient>
<radialGradient id="${u}e" cx=".36" cy=".26" r=".85"><stop offset="0" stop-color="#5a5a65"/><stop offset=".38" stop-color="#19191d"/><stop offset="1" stop-color="#040405"/></radialGradient>
<radialGradient id="${u}g"><stop offset="0" stop-color="${t[3]}" stop-opacity=".46"/><stop offset=".3" stop-color="${t[3]}" stop-opacity=".34"/><stop offset=".62" stop-color="${t[3]}" stop-opacity=".12"/><stop offset="1" stop-color="${t[3]}" stop-opacity="0"/></radialGradient>
</defs>`
}

/** One soft shape: base colour, its texture, a top light, a darker underside and a rim that deepens toward the edge. */
function clay(u: string, t: Tones, d: string, surface: string) {
  return `<clipPath id="${u}c"><path d="${d}"/></clipPath><path d="${d}" fill="url(#${u}b)"/>${surface && `<path d="${d}" fill="${surface}"/>`}` +
    `<path d="${d}" fill="url(#${u}h)"/><path d="${d}" fill="url(#${u}s)"/>` +
    `<g clip-path="url(#${u}c)" fill="none" stroke="${t[3]}" stroke-opacity=".0135">${RIM.map(w => `<path d="${d}" stroke-width="${w}"/>`).join('')}</g>`
}

/** A body of round puffs. The same puffs are laid down again and again, a little smaller each time, so the
 *  creases between them stay soft and no circle shows through another. */
function puffs(u: string, t: Tones, lobes: readonly (readonly [number, number, number])[], core: readonly [number, number, number], surface: string) {
  const all = [...lobes, core]
  const circles = (less: number) => all.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${n(r - less)}"/>`).join('')
  const layers = Array.from({ length: 13 }, (_, i) => `<g fill="url(#${u}b)" opacity="${Math.round((0.12 + i * 0.012) * 1000) / 1000}">${circles(0.8 + i * 1.05)}</g>`).join('')
  const all200 = (fill: string) => `<rect width="200" height="200" fill="${fill}"/>`
  return `<clipPath id="${u}c">${circles(0)}</clipPath><g clip-path="url(#${u}c)">${all200(`url(#${u}b)`)}<rect width="200" height="200" fill="${t[3]}" opacity=".3"/>${layers}` +
    `${surface && all200(surface)}${all200(`url(#${u}h)`)}${all200(`url(#${u}s)`)}</g>`
}

/** A black eye with one small highlight. It sits in its own group so it can blink. */
function eye(u: string, cx: number, cy: number, rx: number, ry: number) {
  return `<g class="ba-eye"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${u}e)"/>` +
    `<ellipse cx="${n(cx - rx * 0.3)}" cy="${n(cy - ry * 0.4)}" rx="${n(rx * 0.3)}" ry="${n(ry * 0.2)}" fill="#fff" opacity=".5"/></g>`
}

/** Bow tie, tie or scarf at the shape's neck. */
function neckwear(u: string, kind: Parts['neck'], [cx, cy, w, h]: readonly number[]) {
  if (kind === 'none') return ''
  if (kind === 'tie') {
    return `<g class="ba-d1"><g class="ba-bow"><path d="M${cx - 5} ${cy - 9}Q${cx - 9} ${cy + 1} ${cx - 11} ${cy + 9}Q${cx - 5} ${cy + 15} ${cx} ${cy + 18}Q${cx + 5} ${cy + 15} ${cx + 11} ${cy + 9}Q${cx + 9} ${cy + 1} ${cx + 5} ${cy - 9}Z" fill="url(#${u}k)" stroke="url(#${u}k)" stroke-width="4" stroke-linejoin="round"/>` +
      `<path d="M${cx - 9} ${cy + 6}L${cx + 7} ${cy - 2}M${cx - 8} ${cy + 13}L${cx + 10} ${cy + 4}" stroke="#fff" stroke-opacity=".2" stroke-width="2" stroke-linecap="round"/><rect x="${cx - 9}" y="${cy - 20}" width="18" height="13" rx="5.5" fill="url(#${u}k)"/><path d="M${cx - 6} ${cy - 7.5}h12" stroke="#000" stroke-opacity=".34" stroke-width="1.6" stroke-linecap="round"/></g></g>`
  }
  if (kind === 'scarf') {
    return `<g clip-path="url(#${u}c)"><path d="M0 ${cy - 16}Q${cx} ${cy + 16} 200 ${cy - 16}" fill="none" stroke="url(#${u}k)" stroke-width="17"/><path d="M0 ${cy - 21}Q${cx} ${cy + 11} 200 ${cy - 21}" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="2"/></g>` +
      `<g class="ba-bow"><path d="M${cx + 14} ${cy - 4}L${cx + 33} ${cy - 6}L${cx + 37} ${cy + 24}L${cx + 20} ${cy + 26}Z" fill="url(#${u}k)" stroke="url(#${u}k)" stroke-width="3" stroke-linejoin="round"/><path d="M${cx + 20} ${cy + 18}L${cx + 35} ${cy + 16}" stroke="#fff" stroke-opacity=".3" stroke-width="2"/></g>`
  }
  const wing = (s: number) => {
    const x = (d: number) => n(cx + s * d)
    return `<path d="M${x(4)} ${cy - 4}C${x(13)} ${n(cy - h * 0.7)} ${x(w - 12)} ${cy - h - 1} ${x(w - 4)} ${cy - h + 1}C${x(w + 3)} ${n(cy - h * 0.7)} ${x(w + 3)} ${n(cy + h * 0.7)} ${x(w - 4)} ${cy + h - 1}C${x(w - 12)} ${cy + h + 1} ${x(13)} ${n(cy + h * 0.7)} ${x(4)} ${cy + 4}Z" fill="url(#${u}k)"/>` +
      `<path d="M${x(9)} ${cy - 1.5}Q${x(w * 0.5)} ${n(cy - h * 0.42)} ${x(w - 9)} ${n(cy - h * 0.4)}M${x(9)} ${cy + 2}Q${x(w * 0.45)} ${n(cy + h * 0.3)} ${x(w - 14)} ${n(cy + h * 0.36)}" fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="1.5" stroke-linecap="round"/>`
  }
  return `<ellipse cx="${cx}" cy="${cy + 7}" rx="${w + 7}" ry="${h + 3}" fill="url(#${u}g)" opacity=".55"/><g class="ba-d1"><g class="ba-bow">${wing(-1)}${wing(1)}` +
    `<rect x="${cx - 7.5}" y="${n(cy - h * 0.56)}" width="15" height="${n(h * 1.12)}" rx="6.5" fill="url(#${u}k)"/><path d="M${cx - 7.5} ${cy - 4}v8M${cx + 7.5} ${cy - 4}v8" stroke="#000" stroke-opacity=".34" stroke-width="1.6" stroke-linecap="round"/></g></g>`
}

/** The streak of light that crosses dark lenses once when the character is greeted. */
function glint(u: string, lenses: string) {
  return `<clipPath id="${u}n">${lenses}</clipPath><g clip-path="url(#${u}n)"><path class="ba-glint" d="M0 60h13l-22 62h-13Z" fill="#fff"/></g>`
}

const TRIANGLE_A = 'M99 20C112 20 121 28 128 40C144 68 162 92 177 119C190 143 179 170 152 171C118 173.5 80 173.5 46 171C19 170 10 143 23 119C38 92 55 68 71 40C78 28 87 20 99 20Z'
const TRIANGLE_B = 'M98 23C111 23 120 31 127 43C143 71 158 93 173 117C187 141 176 168 149 169C116 171.5 82 171.5 50 169C23 168 13 141 27 117C41 93 55 71 70 43C77 31 86 23 98 23Z'
const HEART = 'M107 45C104 50.5 96 50.5 93 45C81 25 54 22 35 40C10 63 17 102 43 128C57 142 73 153 87 165C95 172 105 172 113 165C127 153 143 142 157 128C183 102 190 63 165 40C146 22 119 25 107 45Z'
const FROG = 'M18 117C18 92 28 76 40 67C45 63 45 58 46 53C49 37 57 28 69 28C82 28 91 36 95 45C97 49.5 103 49.5 105 45C109 36 118 28 131 28C143 28 151 37 154 53C155 58 155 63 160 67C172 76 182 92 182 117C182 151 146 171 100 171C54 171 18 151 18 117Z'
const HEAD = 'M100 46A61 61 0 1 1 100 168A61 61 0 1 1 100 46Z'
const PEBBLE = 'M52 70C80 52 130 52 152 66C170 78 180 104 176 126C172 150 158 172 136 177C110 183 76 180 56 172C38 164 26 140 27 118C28 98 36 80 52 70Z'

const CLOUD = [[92, 52, 34], [140, 66, 30], [156, 104, 30], [132, 140, 34], [92, 146, 30], [58, 138, 30], [44, 100, 30], [58, 68, 30]] as const
const COOKIE = Array.from({ length: 12 }, (_, i) => {
  const a = (i * 30 - 90) * Math.PI / 180
  return [Math.round(100 + 62 * Math.cos(a)), Math.round(98 + 62 * Math.sin(a)), 19] as const
})

const BLOCK = 'M100 37C147 37 167 53 167 104C167 155 147 171 100 171C53 171 33 155 33 104C33 53 53 37 100 37Z'
const DROP = 'M100 20C108 20 113 27 119 37C134 62 164 88 164 118C164 150 136 171 100 171C64 171 36 150 36 118C36 88 66 62 81 37C87 27 92 20 100 20Z'

/** Where things sit on each body: eye centres, neckwear, hat (x, y, size, tilt), headphones (x, y, half width). */
interface Fit { body: (u: string, t: Tones, surface: string) => string; eyes: readonly [number, number, number]; neck: readonly [number, number, number, number]; hat: readonly [number, number, number, number]; ears: readonly [number, number, number]; shadow: number }

const bunnyEar = (u: string, cls: string, cx: number, cy: number, turn: number, surface: string) =>
  `<g class="${cls}"><g transform="rotate(${turn} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="19.5" ry="27" fill="url(#${u}b)"/>${surface && `<ellipse cx="${cx}" cy="${cy}" rx="19.5" ry="27" fill="${surface}"/>`}<ellipse cx="${cx}" cy="${cy}" rx="19.5" ry="27" fill="url(#${u}l)"/></g></g>`

const FIT: Record<AnyShape, Fit> = {
  triangle: { body: (u, t, x) => clay(u, t, TRIANGLE_A, x), eyes: [69.75, 132.75, 93], neck: [101, 153, 38, 19], hat: [99, 38, 0.72, 0], ears: [99, 98, 64], shadow: 66 },
  peak: { body: (u, t, x) => clay(u, t, TRIANGLE_B, x), eyes: [68, 114, 83], neck: [97, 154, 36, 17], hat: [98, 41, 0.72, 0], ears: [97, 98, 64], shadow: 66 },
  cloud: { body: (u, t, x) => puffs(u, t, CLOUD, [100, 100, 62], x), eyes: [83, 116, 90], neck: [98, 146, 34, 16], hat: [97, 38, 0.95, -4], ears: [100, 100, 68], shadow: 58 },
  heart: { body: (u, t, x) => clay(u, t, HEART, x), eyes: [72, 132, 98], neck: [101, 146, 26, 14], hat: [65, 42, 0.74, -16], ears: [100, 88, 76], shadow: 40 },
  cookie: { body: (u, t, x) => puffs(u, t, COOKIE, [100, 98, 72], x), eyes: [85, 122, 83], neck: [102, 141, 34, 16], hat: [100, 34, 0.95, 0], ears: [100, 96, 77], shadow: 54 },
  frog: { body: (u, t, x) => clay(u, t, FROG, x), eyes: [68, 132, 52], neck: [100, 146, 40, 20], hat: [100, 50, 0.52, 0], ears: [100, 112, 79], shadow: 64 },
  bunny: { body: (u, t, x) => bunnyEar(u, 'ba-ear-l', 82, 46, -9, x) + bunnyEar(u, 'ba-ear-r', 122, 47, 11, x) + clay(u, t, HEAD, x), eyes: [77.5, 122.5, 104], neck: [100, 152, 32, 16], hat: [102, 56, 0.8, 4], ears: [100, 104, 60], shadow: 66 },
  pebble: { body: (u, t, x) => clay(u, t, PEBBLE, x), eyes: [87, 120, 99], neck: [102, 156, 34, 15], hat: [102, 66, 1, -4], ears: [101, 112, 71], shadow: 56 },
  block: { body: (u, t, x) => clay(u, t, BLOCK, x), eyes: [76, 124, 92], neck: [100, 149, 36, 17], hat: [100, 44, 1, 0], ears: [100, 100, 64], shadow: 62 },
  drop: { body: (u, t, x) => clay(u, t, DROP, x), eyes: [79, 121, 110], neck: [100, 154, 32, 15], hat: [100, 42, 0.68, 0], ears: [100, 110, 62], shadow: 54 },
}

function eyesOf(u: string, kind: Parts['eyes'], l: number, r: number, y: number) {
  if (kind === 'googly') {
    const size = Math.min(17, (r - l) / 2 - 1)
    const ball = (x: number) => `<g class="ba-eye"><circle cx="${x}" cy="${y}" r="${n(size)}" fill="url(#${u}w)"/><g class="ba-d3"><circle cx="${x}" cy="${y + 1}" r="${n(size * 0.7)}" fill="url(#${u}e)"/><ellipse cx="${x - 4}" cy="${y - 4}" rx="3" ry="2.2" fill="#fff" opacity=".6"/></g></g>`
    return `<radialGradient id="${u}w" cx=".42" cy=".36" r=".7"><stop offset=".55" stop-color="#fbf8e6"/><stop offset="1" stop-color="#cfc8a2"/></radialGradient><g class="ba-d1">${ball(l)}${ball(r)}</g>`
  }
  if (kind === 'happy') {
    return `<g class="ba-d2" fill="none" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"><path d="M${l - 16.5} ${y - 2}Q${l - 0.5} ${y + 12} ${l + 16.5} ${y + 1}M${l - 16.5} ${y - 2}l-5 -4"/><path d="M${r + 16.5} ${y - 2}Q${r + 0.5} ${y + 12} ${r - 16.5} ${y + 1}M${r + 16.5} ${y - 2}l5 -4"/></g>`
  }
  if (kind === 'sleepy') {
    return `<g class="ba-d2"><g class="ba-closed" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"><path d="M${l - 10} ${y - 2}Q${l} ${y + 8} ${l + 11} ${y - 1}"/><path d="M${r - 10} ${y - 1}Q${r + 1} ${y + 8} ${r + 11} ${y - 2}"/></g>` +
      `<g class="ba-open">${eye(u, l, y + 1, 5.6, 7.6)}${eye(u, r, y + 1, 5.6, 7.6)}</g></g>`
  }
  const [rx, ry] = kind === 'round' ? [10, 10] : [7.5, 11]
  return `<g class="ba-d2">${eye(u, l, y, rx, ry)}${eye(u, r, y, rx, ry)}</g>`
}

function eyewearOf(u: string, kind: Parts['eyewear'], l: number, r: number, y: number, ink: string) {
  if (kind === 'none') return ''
  const mid = (l + r) / 2
  if (kind === 'monocle') {
    return `<g class="ba-d2"><g class="ba-monocle"><circle cx="${r + 1}" cy="${y - 1}" r="21" fill="#fff" fill-opacity=".12" stroke="${ink}" stroke-width="4.4"/>` +
      `<path d="M${r + 16} ${y + 15}C${r + 24} ${y + 25} ${r + 28} ${y + 34} ${r + 45} ${y + 34}" fill="none" stroke="${ink}" stroke-width="3.8" stroke-linecap="round"/></g></g>`
  }
  if (kind === 'glasses') {
    const size = Math.min(20, (r - l) / 2 - 3)
    return `<g class="ba-d2"><circle cx="${l}" cy="${y}" r="${n(size)}" fill="#fff" opacity=".1"/><circle cx="${r}" cy="${y}" r="${n(size)}" fill="#fff" opacity=".1"/>` +
      `<g fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"><circle cx="${l}" cy="${y}" r="${n(size)}"/><circle cx="${r}" cy="${y}" r="${n(size)}"/><path d="M${n(l + size - 0.5)} ${y - 4}Q${n(mid)} ${y - 7} ${n(r - size + 0.5)} ${y - 4}"/></g></g>`
  }
  if (kind === 'round-shades') {
    const size = Math.min(18, (r - l) / 2 - 3)
    const lenses = `<circle cx="${l}" cy="${y}" r="${n(size)}"/><circle cx="${r}" cy="${y}" r="${n(size)}"/>`
    return `<g class="ba-d2"><path d="M${n(l + size - 2)} ${y - 5}Q${n(mid)} ${y - 12} ${n(r - size + 2)} ${y - 5}M${n(l - size + 1)} ${y - 3}l-9 -3M${n(r + size - 1)} ${y - 3}l9 -3" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>` +
      `<g fill="url(#${u}k)">${lenses}</g>${glint(u, lenses)}</g>`
  }
  // Square sunglasses, drawn once and scaled to the face.
  const s = n(Math.max(0.74, Math.min(1, (r - l) / 63)) * 100)
  const lenses = '<path d="M44 74C58 71 84 71 96 75C99 76 99 82 98 88C96 103 87 112 74 112C55 112 45 103 42 86C41 79 40 75 44 74Z"/><path d="M158.4 74C144.4 71 118.4 71 106.4 75C103.4 76 103.4 82 104.4 88C106.4 103 115.4 112 128.4 112C147.4 112 157.4 103 160.4 86C161.4 79 162.4 75 158.4 74Z"/>'
  return `<g transform="translate(${n(mid)} ${y}) scale(${Number(s) / 100}) translate(-101.2 -93)"><ellipse cx="101" cy="100" rx="70" ry="25" fill="url(#${u}g)" opacity=".5"/><g class="ba-d2"><g fill="url(#${u}k)">${lenses}</g><path d="M95 79Q101.2 74 107.4 79M43 78L35 75.5M159.4 78L167.4 75.5" fill="none" stroke="${ink}" stroke-width="6" stroke-linecap="round"/><path d="M50 80C60 77.5 78 77.5 90 80M112.4 80C124.4 77.5 142.4 77.5 152.4 80" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="2.4" stroke-linecap="round"/>${glint(u, lenses)}</g></g>`
}

function hatOf(u: string, kind: Parts['hat'], fit: Fit, ink: string) {
  if (kind === 'none') return ''
  if (kind === 'headphones') {
    const cup = (s: number) => {
      const x = 100 + s * 66
      return `<ellipse cx="${x}" cy="111" rx="15.5" ry="31" fill="url(#${u}k)"/><ellipse cx="${x - s * 6}" cy="111" rx="9" ry="26" fill="${ink}"/><path d="M${x + s * 6} 92Q${x + s * 11} 111 ${x + s * 6} 130" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3" stroke-linecap="round"/>`
    }
    const [x, y, half] = fit.ears
    return `<g transform="translate(${x} ${y}) scale(${Math.round(half / 0.6) / 100}) translate(-100 -104)"><g class="ba-phones"><path d="M40 96A62 62 0 0 1 160 96" fill="none" stroke="${ink}" stroke-width="9" stroke-linecap="round"/><path d="M47 76A62 62 0 0 1 153 76" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/>${cup(-1)}${cup(1)}</g></g>`
  }
  const draw: Record<Exclude<Parts['hat'], 'none' | 'headphones'>, string> = {
    beret: `<g transform="translate(-102 -64)"><path d="M26 80C22 62 44 40 84 30C118 22 146 30 145 46C144 58 118 66 88 76C60 86 30 96 26 80Z" fill="url(#${u}k)"/><path d="M30 84C44 90 74 80 96 72C120 64 140 56 144 49" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" opacity=".35"/><path d="M40 66C48 52 66 43 92 37" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="5" stroke-linecap="round"/><circle cx="84" cy="26" r="6.5" fill="url(#${u}k)"/></g>`,
    cap: `<path d="M-40 4C-42 -40 40 -42 40 2Z" fill="url(#${u}k)"/><path d="M-40 4C-12 -8 32 -8 66 8C68 13 60 15 54 14C26 8 -10 8 -36 10Q-41 9 -40 4Z" fill="${ink}"/><path d="M0 -31V-4M-22 -25Q-26 -12 -25 -2M22 -25Q26 -12 25 -3" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="1.6"/><circle cx="0" cy="-31" r="4" fill="${ink}"/>`,
    beanie: `<circle cx="0" cy="-44" r="10" fill="url(#${u}k)"/><path d="M-38 0C-38 -52 38 -52 38 0Z" fill="url(#${u}k)"/><path d="M-20 -31V-8M-7 -37V-8M7 -37V-8M20 -31V-8" stroke="#fff" stroke-opacity=".16" stroke-width="2.4" stroke-linecap="round"/><rect x="-43" y="-9" width="86" height="19" rx="9" fill="${ink}"/>`,
    'top-hat': `<path d="M-29 -50Q0 -58 29 -50L25 2H-25Z" fill="url(#${u}k)"/><path d="M-26 -14H26L25 -3H-25Z" fill="#fff" fill-opacity=".26"/><rect x="-46" y="-4" width="92" height="12" rx="6" fill="${ink}"/>`,
  }
  const [x, y, s, turn] = kind === 'beret' && fit === FIT.pebble ? [102, 64, 1, 0] : fit.hat
  return `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})"><g class="ba-d1"><g class="ba-hat">${draw[kind]}</g></g></g>`
}

/**
 * The drawing for one advisor. `uid` keeps gradient names apart when the same character is on a page
 * more than once. `hue` (0 to 359) repaints the body. `look` swaps any of the parts; anything left
 * out stays as the advisor was drawn. Every part must come from the lists above.
 */
export function botSvg(id: BotId, uid: string, hue: number | null = null, look: Partial<Parts> = {}): string {
  const u = 'ba' + uid.replace(/[^a-zA-Z0-9]/g, '')
  const t = tonesFor(id, hue)
  const p: Parts = { ...DEFAULT_PARTS[id], ...look }
  const fit = FIT[p.shape]
  const ink = trimTones(p.trim)[3]
  let [l, r] = fit.eyes
  const y = fit.eyes[2]
  // Glasses need room between the lenses, so a narrow face opens up a little when it wears them.
  const room = p.eyewear === 'none' || p.eyewear === 'monocle' ? (p.eyes === 'happy' || p.eyes === 'googly' ? 37 : 0) : 46
  if (r - l < room) [l, r] = [(l + r - room) / 2, (l + r + room) / 2]
  const covered = p.eyewear === 'shades' || p.eyewear === 'round-shades'
  const surface = p.texture === 'matte' || p.texture === 'glossy' ? '' : `url(#${u}t)`
  return `<svg class="ba" data-bot="${id}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="--ba-beat:-${BEAT[id]}s">${defs(u, t, p)}` +
    `<ellipse class="ba-shadow" cx="100" cy="181" rx="${fit.shadow}" ry="8" fill="url(#${u}g)"/>` +
    `<g class="ba-float"><g class="ba-rig"><g class="ba-lean">${fit.body(u, t, surface)}${p.shape === 'frog' && p.hat === 'headphones' ? hatOf(u, p.hat, fit, ink) : ''}${covered ? '' : eyesOf(u, p.eyes, l, r, y)}${eyewearOf(u, p.eyewear, l, r, y, ink)}${neckwear(u, p.neck, fit.neck)}${p.shape === 'frog' && p.hat === 'headphones' ? '' : hatOf(u, p.hat, fit, ink)}</g></g></g></svg>`
}
