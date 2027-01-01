/**
 * The eight advisors, drawn as vector art after Drift's own character sheet. A drawing stays sharp at any
 * size, and its eyes, glasses and hat are separate parts that bot-avatar.css can move.
 *
 * Everything here is fixed text written in this file. The only outside values are the specialist id,
 * an instance id (letters and digits only) and whole-number hues, so the markup is safe to inline.
 * The drawing uses gradients and patterns only: no filters, no images and nothing loaded from elsewhere.
 *
 * All positions are in the units of the character sheet, where one character fills about 125 of 200.
 */
import type { BotId } from './types.ts'

/** Light, base, deep and shadow tone of the felt body. */
type Tones = readonly [string, string, string, string]

const TONES: Record<BotId, Tones> = {
  cfo_bot: ['#10dcff', '#02c4f6', '#00a6dc', '#005a80'],
  supply_chain_bot: ['#ffffff', '#eaedfc', '#d3d5e6', '#7f8196'],
  analyst_bot: ['#ffe95c', '#ffda2c', '#eec01c', '#946c00'],
  marketing_bot: ['#ee80ff', '#db54f6', '#b63cd6', '#661082'],
  risk_bot: ['#ff9458', '#ff6933', '#ec5122', '#9a2606'],
  finance_bot: ['#e3ff80', '#d0f556', '#b4de38', '#60800a'],
  cx_bot: ['#ffb4c4', '#ff8ca4', '#ea7088', '#922d44'],
  ops_bot: ['#68a6ff', '#4285ff', '#306ee6', '#143c96'],
}

export const BOT_ART_IDS = Object.keys(TONES) as BotId[]

/** Each character blinks on its own beat, so a row of them never blinks together. */
const BEAT: Record<BotId, number> = {
  cfo_bot: 0, supply_chain_bot: 1.3, analyst_bot: 2.9, marketing_bot: 0.7,
  risk_bot: 3.6, finance_bot: 2.1, cx_bot: 4.4, ops_bot: 1.8,
}

export const SHAPES = ['profile', 'robot', 'egg', 'diamond', 'shield', 'slant', 'loaf', 'steps'] as const
export const TEXTURES = ['felt', 'smooth', 'glossy', 'knit', 'dots', 'stripes', 'speckle'] as const
export const EYES = ['tall', 'round', 'sleepy', 'happy'] as const
export const EYEWEAR = ['none', 'square-glasses', 'slim-shades', 'wrap-shades', 'sunglasses', 'visor', 'goggles'] as const
export const HATS = ['none', 'baseball-cap', 'beanie', 'headset', 'pencil', 'antenna'] as const
export const NECKWEAR = ['none', 'strap'] as const
export type Shape = (typeof SHAPES)[number]
export interface Parts {
  shape: Shape
  texture: (typeof TEXTURES)[number]
  eyes: (typeof EYES)[number]
  eyewear: (typeof EYEWEAR)[number]
  hat: (typeof HATS)[number]
  neck: (typeof NECKWEAR)[number]
  /** Colour of glasses, hat and strap (0 to 359); null is black. */
  trim: number | null
}

/** How each advisor looks until someone changes it. */
export const DEFAULT_PARTS: Record<BotId, Parts> = {
  cfo_bot: { shape: 'profile', texture: 'felt', eyes: 'tall', eyewear: 'wrap-shades', hat: 'none', neck: 'strap', trim: null },
  supply_chain_bot: { shape: 'robot', texture: 'felt', eyes: 'tall', eyewear: 'visor', hat: 'antenna', neck: 'none', trim: null },
  analyst_bot: { shape: 'egg', texture: 'felt', eyes: 'tall', eyewear: 'square-glasses', hat: 'pencil', neck: 'none', trim: null },
  marketing_bot: { shape: 'diamond', texture: 'felt', eyes: 'tall', eyewear: 'slim-shades', hat: 'baseball-cap', neck: 'none', trim: null },
  risk_bot: { shape: 'shield', texture: 'felt', eyes: 'tall', eyewear: 'goggles', hat: 'none', neck: 'none', trim: null },
  finance_bot: { shape: 'slant', texture: 'felt', eyes: 'tall', eyewear: 'none', hat: 'beanie', neck: 'none', trim: null },
  cx_bot: { shape: 'loaf', texture: 'felt', eyes: 'tall', eyewear: 'none', hat: 'headset', neck: 'none', trim: null },
  ops_bot: { shape: 'steps', texture: 'felt', eyes: 'tall', eyewear: 'sunglasses', hat: 'none', neck: 'none', trim: null },
}

export function tonesFor(id: BotId, hue: number | null): Tones {
  if (hue === null) return TONES[id]
  return [`hsl(${hue} 88% 72%)`, `hsl(${hue} 80% 60%)`, `hsl(${hue} 68% 47%)`, `hsl(${hue} 72% 26%)`]
}

const n = (x: number) => String(Math.round(x * 10) / 10)

/** Short fibres in fixed places, so every drawing of felt is the same one. */
const FELT = (() => {
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const nap = (count: number) => Array.from({ length: count }, () => `M${n(next() * 46)} ${n(next() * 46)}l${n(next() * 1.2 - 0.6)} ${n(next() * 0.9 + 0.2)}`).join('')
  return [nap(150), nap(130)] as const
})()

/** Surface patterns, clipped to the body. Smooth and glossy have none. */
const TEXTURE: Record<Parts['texture'], (u: string, t: Tones) => string> = {
  smooth: () => '',
  glossy: () => '',
  felt: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="46" height="46"><g fill="none" stroke-width=".8" stroke-linecap="round"><path d="${FELT[0]}" stroke="${t[3]}" stroke-opacity=".075"/><path d="${FELT[1]}" stroke="#fff" stroke-opacity=".075"/></g></pattern>`,
  knit: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="11" height="8"><rect width="11" height="8" fill="${t[3]}" fill-opacity=".17"/>${[-4, 4, 12].map(y => `<g fill="${t[1]}"><ellipse cx="2.9" cy="${y}" rx="2.1" ry="5.1" transform="rotate(-30 2.9 ${y})"/><ellipse cx="8.1" cy="${y}" rx="2.1" ry="5.1" transform="rotate(30 8.1 ${y})"/></g>`).join('')}</pattern>`,
  dots: u => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="22" height="22" patternTransform="rotate(18)"><g fill="#fff" fill-opacity=".42"><circle cx="6" cy="6" r="3.2"/><circle cx="17" cy="17" r="3.2"/></g></pattern>`,
  stripes: u => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="30" height="22"><path d="M-15 7Q-7.5 2.5 0 7T15 7T30 7T45 7" transform="translate(0 3)" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="7"/></pattern>`,
  speckle: (u, t) => `<pattern id="${u}t" patternUnits="userSpaceOnUse" width="27" height="24" patternTransform="rotate(11)"><g fill="${t[3]}" fill-opacity=".4"><circle cx="4" cy="4" r="1.2"/><circle cx="12" cy="9" r=".8"/><circle cx="21" cy="4" r="1.5"/><circle cx="7" cy="17" r="1"/><circle cx="18" cy="20" r="1.3"/><circle cx="25" cy="14" r=".8"/></g></pattern>`,
}

/** Near-black by default, or shades of the chosen trim colour: lit, face, dark and edge light. */
const trimTones = (trim: number | null) =>
  trim === null ? (['#5a5a60', '#2c2c30', '#0a0a0b', '#9a9aa2'] as const) : ([`hsl(${trim} 50% 46%)`, `hsl(${trim} 58% 29%)`, `hsl(${trim} 64% 14%)`, `hsl(${trim} 48% 68%)`] as const)

/** Each body, and where things sit on it: face (middle, height, half width), top (middle, height, half width), ears (middle, height, half width) and the lowest point. */
interface Fit { d: string; face: readonly [number, number, number]; top: readonly [number, number, number]; ears: readonly [number, number, number]; foot: number; shadow: number }
const FIT: Record<Shape, Fit> = {
  profile: { d: 'M80 43H138C153 43 161 52 159 65C157 79 151 99 142 124C138 136 136.5 142 132.5 147C128 153 122 155 114 155H51.5C39 155 34.5 147 38.5 137L51 114.5C52.5 111.5 51 110 48 109.5L43 108.5C36 107 33.5 101 38 95.5L50 82C55 75 56 69 59 61C62 50 68 43 80 43Z', face: [104, 88, 54], top: [109, 44, 44], ears: [104, 98, 52], foot: 155, shadow: 46 },
  robot: { d: 'M100 56C128 56 142 60 149 74C154 85 155 98 155 111C155 128 153 142 147 152C140 163 124 166.5 100 166.5C76 166.5 60 163 53 152C47 142 45 128 45 111C45 98 46 85 51 74C58 60 72 56 100 56Z', face: [100, 106, 54], top: [100, 57, 46], ears: [100, 108, 55], foot: 166, shadow: 46 },
  egg: { d: 'M100 38C129 38 147 60 148.5 92C149.5 112 149 128 143 143C136 160 120 167.5 100 167.5C80 167.5 64 160 57 143C51 128 50.5 112 51.5 92C53 60 71 38 100 38Z', face: [100, 99, 48.5], top: [100, 42, 38], ears: [100, 102, 48], foot: 167, shadow: 40 },
  diamond: { d: 'M95 60C103 60 110 66 120 74C133 84 146 90 154 97C162 105 162 112 154 118C146 125 136 128 127 137C119 146 113 158 104 163.5C99 167 92 167 87 163.5C78 157 71 146 63 135.5C55 127 45 124 37 117C29.5 110 30 104 37 98C46 90 57 83 68 74C78 66 86 60 95 60Z', face: [96.3, 104, 55], top: [95, 66, 40], ears: [96, 108, 62], foot: 166, shadow: 26 },
  shield: { d: 'M100 39C125 39 143 46 151 58C158 69 158 84 155 104C152 122 147 134 138 142C127 150 117 155 109 159C103 161.5 97 161.5 91 159C83 155 73 150 62 142C53 134 48 122 45 104C42 84 42 69 49 58C57 46 75 39 100 39Z', face: [100, 91, 56], top: [100, 43, 46], ears: [100, 92, 56], foot: 161, shadow: 30 },
  slant: { d: 'M82 66H136C149 66 153 80 150 102C146 118 138 134 133 147C128 159 121 165.5 110 165.5H54C41 165.5 36 157 40 145L60 92C65 76 70 66 82 66Z', face: [97, 106, 45], top: [107, 74, 46], ears: [97, 112, 50], foot: 166, shadow: 46 },
  loaf: { d: 'M98 49C127 49 143 63 143.5 92C144 112 144 128 142 140C138 156 126 160 98 160C70 160 58 156 54.5 140C52 128 52.5 112 53 92C54 63 69 49 98 49Z', face: [101, 98, 45], top: [98, 52, 38], ears: [98.5, 104, 45], foot: 160, shadow: 40 },
  steps: { d: 'M56 91C63 90.5 69 91 75 92C75 75 81 67 95 67C102 67 108 68 113.5 69.5V60C113.5 46 121 40 135 40H141C155 40 161.5 47 161.5 60V138C161.5 153 154 160 139 160H59C45 160 38 153 38 139V109C38 97 44 91.5 56 91Z', face: [101, 122, 61], top: [137, 43, 23], ears: [100, 118, 62], foot: 160, shadow: 52 },
}

/** The body each thing was drawn on. On any other body it is moved and scaled from there. */
type Anchor = 'face' | 'top' | 'ears'
const HOME: Partial<Record<Parts['eyewear'] | Parts['hat'], readonly [Shape, Anchor]>> = {
  'square-glasses': ['egg', 'face'], 'slim-shades': ['diamond', 'face'], 'wrap-shades': ['profile', 'face'], sunglasses: ['steps', 'face'],
  visor: ['robot', 'face'], goggles: ['shield', 'face'], 'baseball-cap': ['diamond', 'top'], beanie: ['slant', 'top'], headset: ['loaf', 'ears'],
  pencil: ['egg', 'top'], antenna: ['robot', 'top'],
}
function place(kind: keyof typeof HOME, shape: Shape, drawing: string) {
  const [home, at] = HOME[kind]!
  if (home === shape) return drawing
  const [x, y, w] = FIT[shape][at], [hx, hy, hw] = FIT[home][at]
  const s = Math.round(Math.max(0.66, Math.min(1.2, w / hw)) * 100) / 100
  // Hats sit a little lower on a flat head than on the one they were drawn for.
  const drop = (kind === 'baseball-cap' || kind === 'beanie') ? 7 : 0
  return `<g transform="translate(${n(x)} ${n(y + drop)}) scale(${s}) translate(${n(-hx)} ${n(-hy)})">${drawing}</g>`
}

function defs(u: string, t: Tones, p: Parts) {
  const k = trimTones(p.trim), glossy = p.texture === 'glossy'
  const stops = (...all: (readonly [number, string, number?])[]) => all.map(([at, c, o]) => `<stop offset="${at}" stop-color="${c}"${o === undefined ? '' : ` stop-opacity="${o}"`}/>`).join('')
  return `<defs>${TEXTURE[p.texture](u, t)}<clipPath id="${u}c"><path d="${FIT[p.shape].d}"/></clipPath>
<radialGradient id="${u}b" gradientUnits="userSpaceOnUse" cx="76" cy="56" r="122">${stops([0, t[0]], [0.46, t[1]], [1, t[2]])}</radialGradient>
<linearGradient id="${u}s" gradientUnits="userSpaceOnUse" x1="88" y1="98" x2="108" y2="170">${stops([0, t[3], 0], [0.62, t[3], 0.09], [1, t[3], 0.42])}</linearGradient>
<linearGradient id="${u}r" gradientUnits="userSpaceOnUse" x1="92" y1="100" x2="162" y2="112">${stops([0, t[3], 0], [1, t[3], 0.2])}</linearGradient>
<radialGradient id="${u}h" gradientUnits="userSpaceOnUse" cx="76" cy="58" r="58">${stops([0, '#fff', glossy ? 0.6 : 0.14], [1, '#fff', 0])}</radialGradient>
<linearGradient id="${u}k" x1="0" y1="0" x2=".25" y2="1">${stops([0, k[0]], [0.45, k[1]], [1, k[2]])}</linearGradient>
<linearGradient id="${u}d" x1="0" y1="0" x2="0" y2="1">${stops([0, k[1]], [0.3, k[2]], [1, k[2]])}</linearGradient>
<linearGradient id="${u}i" x1="0" y1="0" x2="1" y2="1">${stops([0, k[3], 0.85], [0.35, k[3], 0.12], [1, k[3], 0.3])}</linearGradient>
<radialGradient id="${u}e" cx=".36" cy=".2" r=".9">${stops([0, '#55555c'], [0.3, '#141416'], [1, '#020202'])}</radialGradient>
<radialGradient id="${u}g">${stops([0, t[3], 0.46], [0.3, t[3], 0.34], [0.62, t[3], 0.12], [1, t[3], 0])}</radialGradient>
</defs>`
}

/** Stroke widths of a soft edge, widest first. Each step is too faint to see, so together they fall off smoothly. */
const SOFT = [13, 10.5, 8.2, 6.2, 4.4, 2.8, 1.4]

/** One felt shape: base colour, nap, a top light, a shaded underside and a fine light edge. */
function bodyOf(u: string, t: Tones, p: Parts) {
  const { d } = FIT[p.shape]
  const fill = (paint: string) => `<path d="${d}" fill="url(#${u}${paint})"/>`
  // Where one step of the bar chart stands in front of the next.
  const seams = p.shape === 'steps' ? `<g clip-path="url(#${u}c)">${[[75, 90, 110], [113.5, 66, 112]].map(([x, top, end]) =>
    [9, 6.5, 4.2, 2.2].map(w => `<path d="M${n(x - w / 2)} ${top}V${end}" stroke="${t[3]}" stroke-opacity=".09" stroke-width="${w}"/>`).join('') + `<path d="M${x + 1} ${top}V${end}" stroke="${t[0]}" stroke-opacity=".55" stroke-width="1.6"/>`).join('')}</g>` : ''
  return fill('b') + (p.texture === 'smooth' || p.texture === 'glossy' ? '' : fill('t')) + fill('h') + fill('r') + fill('s') + seams +
    `<g clip-path="url(#${u}c)" fill="none"><g stroke="${t[3]}" stroke-opacity=".035">${SOFT.map(w => `<path d="${d}" stroke-width="${w * 1.5}"/>`).join('')}</g><path d="${d}" stroke="${t[0]}" stroke-opacity=".6" stroke-width="2.2"/></g>`
}

/** The soft shadow a thing throws on the felt just below it. */
const cast = (u: string, t: Tones, d: string, drop = 3) =>
  `<g clip-path="url(#${u}c)"><g transform="translate(.8 ${drop})" fill="${t[3]}" stroke="${t[3]}" stroke-linejoin="round" opacity=".62">${[9, 6.5, 4.2, 2, 0].map(w => `<path d="${d}" stroke-width="${w}" opacity=".16"/>`).join('')}</g></g>`

/** A fine light edge, so that black things keep their outline on a dark page. */
const edge = (rim: string, d: string, o = 0.42) => `<path d="${d}" fill="none" stroke="${rim}" stroke-opacity="${o}" stroke-width=".9" stroke-linejoin="round"/>`

/** A black eye with one highlight. It sits in its own group so it can blink. */
const eye = (u: string, x: number, y: number, rx: number, ry: number) =>
  `<g class="ba-eye"><rect x="${n(x - rx)}" y="${n(y - ry)}" width="${n(rx * 2)}" height="${n(ry * 2)}" rx="${n(rx)}" fill="url(#${u}e)"/><ellipse cx="${n(x - rx * 0.22)}" cy="${n(y - ry * 0.56)}" rx="${n(rx * 0.36)}" ry="${n(ry * 0.22)}" fill="#fff" opacity=".82"/></g>`

/** Half the gap between the eyes, as wide as the sheet has it on each face. */
const GAP: Partial<Record<Shape, number>> = { egg: 18.7 }

function eyesOf(u: string, kind: Parts['eyes'], shape: Shape, framed: boolean) {
  const [x, y] = FIT[shape].face
  const gap = framed ? 18.7 : GAP[shape] ?? 10.7, l = x - gap, r = x + gap
  const ink = '#101012'
  const pair = (rx: number, ry: number) => eye(u, l, y, rx, ry) + eye(u, r, y, rx, ry)
  if (kind === 'happy') return `<g class="ba-d2" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linecap="round"><path d="M${n(l - 5.6)} ${y + 2}Q${n(l)} ${y - 7} ${n(l + 5.6)} ${y + 2}M${n(r - 5.6)} ${y + 2}Q${n(r)} ${y - 7} ${n(r + 5.6)} ${y + 2}"/></g>`
  if (kind === 'sleepy') return `<g class="ba-d2"><g class="ba-closed" fill="none" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"><path d="M${n(l - 6)} ${y - 1}Q${n(l)} ${y + 5} ${n(l + 6)} ${y - 1}M${n(r - 6)} ${y - 1}Q${n(r)} ${y + 5} ${n(r + 6)} ${y - 1}"/></g><g class="ba-open">${pair(4.3, 8)}</g></g>`
  return `<g class="ba-d2">${kind === 'round' ? pair(6, 6) : pair(4.3, 8.8)}</g>`
}

/** The streak of light that crosses dark lenses once when the character is greeted. */
const glint = (u: string, lenses: string) =>
  `<clipPath id="${u}n"><path d="${lenses}"/></clipPath><g clip-path="url(#${u}n)"><path class="ba-glint" d="M10 50h9l-24 100h-9Z" fill="#fff"/></g>`

/** Two lit bars behind dark glass. Wider, fainter strokes make the glow. */
const lit = (colour: string, core: string, bars: readonly string[], w: number) =>
  `<g class="ba-d3" fill="none" stroke-linecap="round">${bars.map(d => `<g class="ba-eye">${[[3, 0.07], [2.5, 0.09], [2, 0.13], [1.5, 0.22]].map(([k, o]) => `<path d="${d}" stroke="${colour}" stroke-opacity="${o}" stroke-width="${n(w * k)}"/>`).join('')}<path d="${d}" stroke="${core}" stroke-width="${w}"/></g>`).join('')}</g>`

/** The same four kinds of eyes, as lights. Left alone, each screen has the eyes it was drawn with. */
const lights = (kind: Parts['eyes'], l: number, r: number, y: number, own: readonly string[]) => kind === 'tall' ? own
  : [l, r].map(x => kind === 'round' ? `M${x} ${y}h.1` : kind === 'sleepy' ? `M${x - 5} ${y}h10` : `M${x - 5.5} ${y + 3}Q${x} ${y - 6} ${x + 5.5} ${y + 3}`)

const EYEWEAR_ART: Record<Exclude<Parts['eyewear'], 'none'>, (u: string, t: Tones, rim: string, eyes: Parts['eyes']) => string> = {
  'wrap-shades': (u, t, rim) => {
    const d = 'M48 65.5C66 71.5 86 76 104 77C123 75 143 70 158 64.5C162 63 164.5 65.5 163.5 69C160 80 150.5 89 147 95C142 102 134 106 127 106C112 106 110 92 103.5 92C97 92 94 106 79 106C62 106 52 90 44 71C42 67 44 64 48 65.5Z'
    return cast(u, t, d) + `<g class="ba-d2"><path d="${d}" fill="url(#${u}d)"/><path d="M57 74C60 84 64 93 71 100C67 90 66 82 66.5 75.5Z" fill="#fff" opacity=".13"/><path d="M150 72C147 83 142 93 134 101C146 97 152 86 157 70Z" fill="#fff" opacity=".09"/>` +
      `<path d="M47 66.8C66 73 86 77.3 104 78.3C123 76.3 143 71.3 159 65.8" fill="none" stroke="${rim}" stroke-opacity=".62" stroke-width="1.5" stroke-linecap="round"/>${glint(u, d)}</g>`
  },
  visor: (u, t, _rim, eyes) => {
    const d = 'M75 87H125C137 87 144 95 144 106C144 117 137 125 125 125H75C63 125 56 117 56 106C56 95 63 87 75 87Z'
    return cast(u, t, d, 1.5) + `<g class="ba-d2"><path d="${d}" fill="url(#${u}d)"/><path d="M75 88.6H125C136 88.6 142.4 96 142.4 106C142.4 116 136 123.4 125 123.4H75C64 123.4 57.6 116 57.6 106C57.6 96 64 88.6 75 88.6Z" fill="none" stroke="url(#${u}i)" stroke-width="1.6"/>${lit('#08c4e0', '#25f0ff', lights(eyes, 84, 117.5, 105.5, ['M84 99V112', 'M117.5 99V112']), eyes === 'round' ? 10 : 5.6)}</g>`
  },
  goggles: (u, t, rim, eyes) => {
    const d = 'M71 71H130C141 71 147 78 147 91C147 105 141 112 130 112H71C60 112 54 105 54 91C54 78 60 71 71 71Z'
    const band = 'M42 78H159C162 78 163 82 163 90.5C163 99 162 103 159 103H42C38.5 103 37 99 37 90.5C37 82 38.5 78 42 78Z'
    return cast(u, t, band, 2.5) + cast(u, t, d, 4) + `<path d="${band}" fill="url(#${u}k)"/>${edge(rim, band)}<g class="ba-d2"><path d="${d}" fill="url(#${u}d)"/><path d="M71 73H130C139.5 73 145 79.5 145 91C145 103.5 139.5 110 130 110H71C61.5 110 56 103.5 56 91C56 79.5 61.5 73 71 73Z" fill="none" stroke="url(#${u}i)" stroke-width="2"/>${lit('#ff7a00', '#ffbd2b', lights(eyes, 84, 118.5, 91.5, ['M78.5 88.5L89.5 94.8', 'M124.2 88.5L113.2 94.8']), eyes === 'round' ? 10 : 5.4)}</g>`
  },
  'square-glasses': (u, t, rim) => {
    const lens = (s: 1 | -1) => { const x = (v: number) => n(s === 1 ? v : 200 - v); return `M${x(61)} 82H${x(85)}C${x(91)} 82 ${x(93)} 85 ${x(92.5)} 90L${x(91)} 106C${x(90)} 113 ${x(86)} 116.5 ${x(80)} 116.5H${x(66)}C${x(59)} 116.5 ${x(56)} 113 ${x(55)} 106L${x(53.5)} 90C${x(53)} 85 ${x(55)} 82 ${x(61)} 82Z` }
    const frame = `<path d="${lens(1)}"/><path d="${lens(-1)}"/><path d="M92 89.5C96 92.5 104 92.5 108 89.5" stroke-width="7.5"/>`
    return `<g clip-path="url(#${u}c)"><g fill="none" stroke="${t[3]}" transform="translate(.8 3.5)">${[10, 7.5, 5].map(w => `<g stroke-width="${w}" opacity=".13">${frame}</g>`).join('')}</g></g>` +
      `<g class="ba-d1"><path d="${lens(1)}${lens(-1)}" fill="#fff" opacity=".07"/><path d="M51 80.5C47 82 47 92 50.5 95L55.5 95V80ZM149 80.5C153 82 153 92 149.5 95L144.5 95V80Z" fill="url(#${u}k)"/><g fill="none" stroke="url(#${u}k)" stroke-width="6.6" stroke-linejoin="round">${frame}</g>` +
      `<path d="M58 79.9H87M113 79.9H142" fill="none" stroke="${rim}" stroke-opacity=".5" stroke-width="1" stroke-linecap="round"/></g>`
  },
  'slim-shades': (u, t, rim) => {
    const lens = (s: 1 | -1) => { const x = (v: number) => n(s === 1 ? v : 192.6 - v); return `M${x(52.4)} 98.5C${x(60)} 94 ${x(71)} 93.2 ${x(78)} 94.3C${x(86)} 95.8 ${x(92.5)} 99 ${x(93.5)} 103C${x(91)} 110 ${x(85)} 115.3 ${x(77)} 115.3C${x(66)} 115.3 ${x(57)} 107.5 ${x(52)} 101C${x(51.4)} 100 ${x(51.6)} 99 ${x(52.4)} 98.5Z` }
    const d = lens(1) + lens(-1)
    return cast(u, t, d, 3.5) + `<g class="ba-d2"><path d="M92 103.5Q96.3 101.5 100.6 103.5" fill="none" stroke="url(#${u}k)" stroke-width="3.4"/><path d="M91 104.5Q96.3 101 101.6 104.5L100.6 100.8Q96.3 99.6 92 100.8Z" fill="#0c0c0d"/><path d="${d}" fill="url(#${u}d)"/>` +
      `<g fill="#fff"><ellipse cx="68" cy="97.8" rx="8.5" ry="1.9" transform="rotate(-5 68 97.8)" opacity=".3"/><ellipse cx="113" cy="98" rx="8" ry="1.9" transform="rotate(-9 113 98)" opacity=".3"/></g><path d="M60 108Q68 113.8 77 113.9M107 110.5Q112 113.8 117 113.9" fill="none" stroke="${rim}" stroke-opacity=".22" stroke-width="1" stroke-linecap="round"/>${glint(u, d)}</g>`
  },
  sunglasses: (u, t, rim) => {
    const d = 'M44.5 108C43.5 105 45 104 48 103.7C62 101.5 80 102 90 105.5C96 108 105 108 111 105.5C121 102 138 101.5 153.5 103.7C157 104 158.3 105.5 157.5 108.5C157 114 154 116 152.5 120C150 132 148 142.5 133 142.5H127C113 142.5 110 132 107 123C105 117 97 117 95 123C92 132 89 142.5 75 142.5H69C54.5 142.5 52 132 49.5 120C48 116 45 114 44.5 108Z'
    const lens = (s: 1 | -1) => { const x = (v: number) => n(s === 1 ? v : 202 - v); return `M${x(53.5)} 113C${x(53.5)} 109 ${x(57)} 107.5 ${x(64)} 107.5H${x(82)}C${x(89)} 107.5 ${x(92)} 109.5 ${x(91)} 115L${x(88.5)} 130C${x(87)} 137 ${x(83)} 139.5 ${x(76)} 139.5H${x(68)}C${x(60)} 139.5 ${x(57)} 136 ${x(56)} 129Z` }
    const lenses = lens(1) + lens(-1)
    return cast(u, t, d, 3.5) + `<g class="ba-d2"><path d="${d}" fill="url(#${u}k)"/><path d="${lenses}" fill="#0b0b0c"/><path d="M54.5 112C55 109 59 108 64 108H76C70 117 64 124 57.5 129ZM112 112C113 109 116 108 121 108H134C128 117 121 124 114.5 130Z" fill="#fff" opacity=".09"/>` +
      `<path d="M62 138.7H77C83 138.7 86.5 136 88 130M120 138.7H134C141 138.7 144.5 136 145.8 129" fill="none" stroke="${rim}" stroke-opacity=".6" stroke-width="1.1" stroke-linecap="round"/><path d="M47 105.3C62 103.2 79 103.7 89.5 107C96 109.6 105 109.6 111.5 107C122 103.7 139 103.2 155 105.3" fill="none" stroke="${rim}" stroke-opacity=".8" stroke-width="1.5" stroke-linecap="round"/>${glint(u, lenses)}</g>`
  },
}

const mix = (a: readonly number[], b: readonly number[], c: readonly number[], at: number) => [0, 1].map(i => (1 - at) ** 2 * a[i] + 2 * at * (1 - at) * b[i] + at ** 2 * c[i])
/** The knitted ribs of the beanie, from its cuff up to the crown and down the cuff itself. */
const RIBS = (() => {
  const steps = Array.from({ length: 19 }, (_, i) => i / 18)
  const cuff = steps.map(at => { const [x, y] = mix([62, 62], [112, 48], [160, 82], at), [a, b] = mix([56, 88], [100, 66], [151, 111], at); return `M${n(x)} ${n(y)}L${n(a)} ${n(b)}` }).join('')
  const crown = steps.slice(1, 18).map(at => { const [x, y] = mix([74, 62], [114, 50], [156, 80], at), [a] = mix([100, 0], [114, 0], [128, 0], at); return `M${n(x)} ${n(y)}Q${n((x + a) / 2 + (x - 114) * 0.24)} ${n((y + 34) / 2 - 2)} ${n(a)} 32` }).join('')
  return { cuff, crown }
})()

const HAT_ART: Record<Exclude<Parts['hat'], 'none'>, (u: string, t: Tones, rim: string) => string> = {
  antenna: (u, _t, rim) => `<g class="ba-hat"><path d="M137.5 45L128 61.5C127.5 63 138 68 139.3 66.8L145.8 48Z" fill="url(#${u}k)" stroke="${rim}" stroke-opacity=".42" stroke-width=".9"/><path d="M139.8 49L133 63.5" stroke="${rim}" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/><circle cx="143.5" cy="39.7" r="7.6" fill="url(#${u}e)" stroke="${rim}" stroke-opacity=".42" stroke-width=".9"/><ellipse cx="141" cy="36.3" rx="2.3" ry="1.7" fill="#fff" opacity=".55"/></g>`,
  pencil: (u, t, rim) => {
    const lead = 'M1 -1.6Q-.8 0 1 1.6L8.5 4.4V-4.4Z', wood = 'M7.5 -4L19 -7.6V7.6L7.5 4Z', stick = 'M17.5 -7.6H49C53.5 -7.6 55 -4 55 0C55 4 53.5 7.6 49 7.6H17.5C20.5 5.8 16.5 3.8 19.5 2C16.5 .5 16.5 -1.5 19.5 -2.8C16.5 -4.4 20.5 -5.8 17.5 -7.6Z'
    return `<g clip-path="url(#${u}c)"><g transform="translate(103 34.5) rotate(37.5)" fill="${t[3]}" opacity=".5">${[3, 2, 1].map(w => `<path d="M8 2H50Q56 2 54 8L50 ${9 + w * 1.6}H14Z" opacity=".22"/>`).join('')}</g></g>` +
      `<g class="ba-hat"><g transform="translate(103 32) rotate(37.5)"><path d="${wood}" fill="#eec39a"/><path d="M7.5 -.6L19 -2.6V7.6L7.5 4Z" fill="#c48d62" opacity=".45"/><path d="${lead}" fill="#1c1c1e"/><path d="${stick}" fill="url(#${u}k)"/>${edge(rim, stick, 0.34)}<path d="M20 -4.8H49" stroke="${rim}" stroke-opacity=".35" stroke-width="1.8" stroke-linecap="round"/></g></g>`
  },
  'baseball-cap': (u, t, rim) => {
    const crown = 'M57.5 84C53 58 65 42 85 37.5C106 31.5 125 38 135 60L130 67C118 64 104 62 95 66C80 68 68 75 57.5 84Z'
    const brim = 'M94 65.5C108 59 124 56 135 59C146 61.5 154 63 160 66C167 69.5 169.5 77 166 82C162 87.5 153 89 146 88.3C137 87 132 82 128 75C114 74 104 70 94 65.5Z'
    return cast(u, t, crown, 4) + cast(u, t, brim, 5) + `<g class="ba-hat"><ellipse cx="89" cy="36.8" rx="6.8" ry="3.2" transform="rotate(-9 89 36.8)" fill="url(#${u}k)"/><path d="${crown}" fill="url(#${u}k)"/>` +
      `<path d="M87 37.5C83 47 82.5 58 85 68.5" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="1.1"/><path d="M85.8 38C81.8 47 81.3 58 83.6 69" fill="none" stroke="${rim}" stroke-opacity=".28" stroke-width=".9"/><path d="M62 62C66 51 73 45 82 42" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="${brim}" fill="url(#${u}k)"/><path d="M128 75C138 73 146 65.5 159 66C167 69 169.5 77 166 82C162 87.5 153 89 146 88.3C137 87 132 82 128 75Z" fill="#050506" opacity=".88"/><path d="M95 65.2C108 59.3 124 56.6 135 59.5" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="1.4"/><path d="M110 61.8C122 59.6 142 61.5 157 66.3" fill="none" stroke="${rim}" stroke-opacity=".3" stroke-width="1.1"/>${edge(rim, crown)}${edge(rim, brim)}</g>`
  },
  beanie: (u, t, rim) => {
    const crown = 'M74 66C80 46 96 34 113 34C133 34 151 50 155 82Z'
    const cuff = 'M66 60.5C72 57 80 56.2 92 57C114 58.5 138 66 155 76C161.5 80 161.5 88 159 98C157 106 152.5 109.5 148 108C134 94 110 84.5 86 82.5C76 81.5 68 83 62 89C57 84.5 56 80 58 74C60 68 62 63 66 60.5Z'
    return cast(u, t, cuff, 4.5) + `<g class="ba-hat"><clipPath id="${u}w"><path d="${crown}"/></clipPath><clipPath id="${u}x"><path d="${cuff}"/></clipPath><path d="${crown}" fill="url(#${u}k)"/>${edge(rim, crown)}<g clip-path="url(#${u}w)" fill="none"><path d="${RIBS.crown}" stroke="#000" stroke-opacity=".38" stroke-width="2.2"/><path d="${RIBS.crown}" transform="translate(2 0)" stroke="${rim}" stroke-opacity=".1" stroke-width="1"/><path d="M70 60C96 50 134 58 160 78" stroke="#000" stroke-opacity=".34" stroke-width="7"/></g>` +
      `<path d="${cuff}" fill="url(#${u}k)"/><g clip-path="url(#${u}x)" fill="none"><path d="${RIBS.cuff}" stroke="#000" stroke-opacity=".34" stroke-width="2.4"/><path d="${RIBS.cuff}" transform="translate(2.2 0)" stroke="${rim}" stroke-opacity=".1" stroke-width="1"/><path d="${cuff}" stroke="#000" stroke-opacity=".34" stroke-width="5"/><path d="M68 60.8C92 54 134 63 157 79" stroke="${rim}" stroke-opacity=".36" stroke-width="1.3"/></g>${edge(rim, cuff)}</g>`
  },
  headset: (u, t, rim) => {
    const cup = (s: 1 | -1) => { const x = (v: number) => n(s === 1 ? v : 200 - v); return `M${x(50)} 82.5C${x(60)} 80 ${x(63.5)} 90 ${x(63.5)} 104C${x(63.5)} 118 ${x(61)} 126 ${x(54)} 126C${x(43)} 126 ${x(37)} 116 ${x(37)} 103C${x(37)} 92 ${x(42)} 85 ${x(50)} 82.5Z` }
    const ear = (s: 1 | -1) => { const x = (v: number) => n(s === 1 ? v : 200 - v); return `<path d="${cup(s)}" fill="url(#${u}k)"/>${edge(rim, cup(s))}<path d="M${x(59)} 86C${x(64)} 92 ${x(64)} 116 ${x(58.5)} 124" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="5" stroke-linecap="round"/><path d="M${x(47.5)} 86C${x(45)} 96 ${x(45)} 112 ${x(48)} 121" fill="none" stroke="${rim}" stroke-opacity=".28" stroke-width="1.2" stroke-linecap="round"/>` }
    return cast(u, t, cup(1) + cup(-1), 1.5) + cast(u, t, 'M114 125H119C124 125 127 128 127 132.5C127 137 124 140 119 140H114C109 140 107 137 107 132.5C107 128 109 125 114 125Z', 3) +
      `<g class="ba-phones"><path d="M48.5 86C52 60 72 43.7 99.5 43.7C127 43.7 147 60 150.8 86" fill="none" stroke="${trimTones(null)[3]}" stroke-opacity=".42" stroke-width="7.8"/><path d="M48.5 86C52 60 72 43.7 99.5 43.7C127 43.7 147 60 150.8 86" fill="none" stroke="url(#${u}k)" stroke-width="6.4"/><path d="M50 72C57 54 76 42.5 99.5 42.5C118 42.5 132 49 141 60" fill="none" stroke="${rim}" stroke-opacity=".32" stroke-width="1.5" stroke-linecap="round"/>${ear(1)}${ear(-1)}` +
      `<path d="M147 117.5C143 128 134 131.8 124 132.3" fill="none" stroke="url(#${u}k)" stroke-width="4.6" stroke-linecap="round"/><path d="M145.5 118C141 126.5 134 130 126 130.8" fill="none" stroke="${rim}" stroke-opacity=".45" stroke-width="1" stroke-linecap="round"/><path d="M114 125H119C124 125 127 128 127 132.5C127 137 124 140 119 140H114C109 140 107 137 107 132.5C107 128 109 125 114 125Z" fill="url(#${u}k)"/></g>`
  },
}

/** A strap across the chest with a metal buckle, cut to the body it goes round. */
function strapOf(u: string, t: Tones, rim: string) {
  const d = 'M170 82C168 98 160 107 145 117.5C128 132 108 146 86 159H64C96 138 122 119 170 82Z'
  return cast(u, t, d, 2.5) + `<g clip-path="url(#${u}c)"><path d="${d}" fill="url(#${u}k)"/><path d="M170 83C122 120 96 139 65 159.5" fill="none" stroke="${rim}" stroke-opacity=".7" stroke-width="1.1"/></g>` +
    `<g transform="translate(106 138) rotate(-32)"><rect x="-8.3" y="-6.3" width="16.6" height="12.6" rx="2" fill="#1b1b1d" stroke="#8b8a88" stroke-width="3.4"/><rect x="-8.7" y="-6.7" width="16.6" height="12.6" rx="2" fill="none" stroke="#e6e4e1" stroke-width="1.7"/></g>`
}

/** How much larger than the sheet the characters stand, and the line their feet share. */
const GROW = 1.25, FLOOR = 179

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
  const rim = trimTones(p.trim)[3]
  const wear = p.eyewear === 'none' ? '' : place(p.eyewear, p.shape, EYEWEAR_ART[p.eyewear](u, t, rim, p.eyes))
  const hat = p.hat === 'none' ? '' : place(p.hat, p.shape, `<g class="ba-d1">${HAT_ART[p.hat](u, t, rim)}</g>`)
  const eyes = p.eyewear === 'none' || p.eyewear === 'square-glasses' ? eyesOf(u, p.eyes, p.shape, p.eyewear !== 'none') : ''
  return `<svg class="ba" data-bot="${id}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="--ba-beat:-${BEAT[id]}s">${defs(u, t, p)}` +
    `<ellipse class="ba-shadow" cx="100" cy="184" rx="${n(fit.shadow * GROW)}" ry="7" fill="url(#${u}g)"/>` +
    `<g class="ba-float"><g class="ba-rig"><g class="ba-lean"><g transform="translate(${n(100 - 100 * GROW)} ${n(FLOOR - fit.foot * GROW)}) scale(${GROW})">${bodyOf(u, t, p)}${p.neck === 'strap' ? strapOf(u, t, rim) : ''}${eyes}${wear}${hat}</g></g></g></g></svg>`
}
