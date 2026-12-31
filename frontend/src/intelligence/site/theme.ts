/**
 * The look of a site: a palette, an optional colour of the person's own, and an optional style
 * preset (casual, professional, simple, bold). Everything here is fixed text or checked hex.
 */
import type { Theme } from './document.ts'

export const STYLES = ['casual', 'professional', 'simple', 'bold'] as const
export type SiteStyle = (typeof STYLES)[number]
/** What each preset sets besides its own CSS. The palette is left alone. */
export const STYLE_PRESETS: Record<SiteStyle, Pick<Theme, 'display' | 'density' | 'corners'>> = {
  casual: { display: 'sans', density: 'airy', corners: 'soft' },
  professional: { display: 'sans', density: 'compact', corners: 'square' },
  simple: { display: 'sans', density: 'airy', corners: 'square' },
  bold: { display: 'sans', density: 'compact', corners: 'square' },
}
export const STYLE_NAMES: Record<SiteStyle, string> = { casual: 'Casual', professional: 'Professional', simple: 'Simple', bold: 'High attention' }
export const ACCENT_RE = /^#[0-9a-f]{6}$/i

export type Colors = Record<'bg' | 'surface' | 'alt' | 'ink' | 'muted' | 'accent' | 'accentInk' | 'line' | 'art1' | 'art2' | 'art3' | 'band' | 'bandInk', string>

/** Exported so tests can check every text pairing the CSS uses for contrast. */
export const PALETTE: Record<Theme['palette'], Colors> = {
  paper: { bg: '#f7f2e9', surface: '#fffcf6', alt: '#efe6d6', ink: '#221c16', muted: '#5f564b', accent: '#a84a26', accentInk: '#ffffff', line: '#e3d8c4', art1: '#e9a97f', art2: '#8fae96', art3: '#e8d3a6', band: '#221c16', bandInk: '#f7f2e9' },
  midnight: { bg: '#0d1117', surface: '#161c26', alt: '#121821', ink: '#eef1f5', muted: '#a6b0be', accent: '#8ab4ff', accentInk: '#0d1117', line: '#273142', art1: '#5c7cfa', art2: '#9775fa', art3: '#3bc9db', band: '#8ab4ff', bandInk: '#0d1117' },
  ocean: { bg: '#f1f7fa', surface: '#ffffff', alt: '#e3f0f5', ink: '#0f2a37', muted: '#48616e', accent: '#0e6e8c', accentInk: '#ffffff', line: '#cfe1e9', art1: '#7cc4d8', art2: '#2a8fb0', art3: '#c4e6d8', band: '#0f2a37', bandInk: '#e3f0f5' },
  warm: { bg: '#fff6ec', surface: '#ffffff', alt: '#fde9d6', ink: '#2b1a12', muted: '#6b5043', accent: '#b23b0b', accentInk: '#ffffff', line: '#f0dac6', art1: '#f4a261', art2: '#e76f51', art3: '#f2cc6b', band: '#2b1a12', bandInk: '#fff6ec' },
  forest: { bg: '#f2f5ef', surface: '#ffffff', alt: '#e3ebdc', ink: '#152519', muted: '#4b5e50', accent: '#2f6b3f', accentInk: '#ffffff', line: '#d4e0d2', art1: '#93c08f', art2: '#3f7f56', art3: '#dcca8f', band: '#2f6b3f', bandInk: '#f2f5ef' },
  rose: { bg: '#fdf3f4', surface: '#ffffff', alt: '#f9e1e5', ink: '#2e1418', muted: '#6d4c52', accent: '#a3324a', accentInk: '#ffffff', line: '#efd3d9', art1: '#f2a7b8', art2: '#c96480', art3: '#f6d2a8', band: '#a3324a', bandInk: '#fdf3f4' },
  ink: { bg: '#f5f5f1', surface: '#ffffff', alt: '#e9e9e3', ink: '#111111', muted: '#505050', accent: '#1f3a93', accentInk: '#ffffff', line: '#dcdcd6', art1: '#c3cbe6', art2: '#1f3a93', art3: '#e6c46a', band: '#111111', bandInk: '#f5f5f1' },
  ember: { bg: '#17110e', surface: '#221915', alt: '#1d1511', ink: '#f6ede6', muted: '#c4af9f', accent: '#ff9a4d', accentInk: '#1a120d', line: '#3a2c24', art1: '#ff9a4d', art2: '#d9480f', art3: '#ffd8a8', band: '#ff9a4d', bandInk: '#17110e' },
}

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const hex = (c: number[]) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const mix = (a: string, part: number, b: string) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x.map((v, i) => v * part + y[i] * (1 - part))) }
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const isDark = (t: Theme) => lum(PALETTE[t.palette].bg) < 0.2
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

/** A flat colour for big areas (behind the opening picture, the closing call): as much of the
 *  picture colour as still leaves the page's text easy to read on it. */
function fieldFor(art: string, { bg, ink, accent }: Pick<Colors, 'bg' | 'ink' | 'accent'>): string {
  for (let part = 0.85; part > 0.1; part -= 0.05) {
    const field = mix(art, part, bg)
    if (contrast(ink, field) >= 7 && contrast(accent, field) >= 3) return field
  }
  return mix(art, 0.1, bg)
}

/** The page itself stays nearly white (or nearly black) with a hint of the palette. Colour is kept
 *  for the panels, the button and the pictures, where it says something. */
function plainPage(c: Colors): Colors {
  const dark = lum(c.bg) < 0.2
  const plain = (h: string) => mix(h, dark ? 0.45 : 0.3, dark ? '#0a0a0c' : '#ffffff')
  return { ...c, bg: plain(c.bg), alt: plain(c.alt) }
}

/** The site's colours. `fill` is the person's colour exactly as picked, for buttons and logos, with
 *  black or white on top. `accent` is the same colour made darker or lighter until it can be read
 *  as text on every background of the palette. */
export function resolvePalette(t: Theme): Colors & { fill: string; fillInk: string; field: string } {
  const base = plainPage(PALETTE[t.palette])
  if (!t.accent || !ACCENT_RE.test(t.accent)) return { ...base, fill: base.accent, fillInk: base.accentInk, field: fieldFor(t.palette === 'ember' ? base.art2 : base.art3, base) }
  const fill = t.accent.toLowerCase()
  const dark = lum(base.bg) < 0.2
  const toward = dark ? '#ffffff' : '#000000'
  const bandIsAccent = base.band === base.accent
  let accent = fill
  for (let k = 1; k <= 40; k++) {
    const readable = [base.bg, base.surface, base.alt].every(b => contrast(accent, b) >= 4.6)
    if (readable && (!bandIsAccent || contrast(mix(base.bg, 0.88, accent), accent) >= 4.6)) break
    accent = mix(fill, 1 - k / 40, toward)
  }
  const fillInk = contrast('#ffffff', fill) >= 4.5 ? '#ffffff' : '#000000'
  return {
    ...base, accent, accentInk: dark ? base.bg : '#ffffff', fill, fillInk,
    art1: mix(fill, 0.6, base.surface), art2: fill, art3: mix(fill, 0.28, base.surface),
    field: fieldFor(mix(fill, 0.4, base.surface), { ...base, accent }),
    // A light colour darkened enough to read on (yellow, lime) turns muddy across a whole footer, so
    // on a light page the footer takes the text colour instead.
    ...(bandIsAccent ? { band: dark ? accent : base.ink, bandInk: base.bg } : {}),
  }
}

/** Panel colours for the second, third and fourth thing on offer. Words stay as readable on them as on the first. */
export function flavors(t: Theme): string[] {
  const p = resolvePalette(t), own = PALETTE[t.palette]
  const far = (a: string, b: string) => [1, 3, 5].reduce((sum, i) => sum + Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)), 0) >= 30
  const chosen = [p.field]
  // The owner's colours first. If those all come out alike (they picked white), the palette's, then a tint of the text.
  const tries = [p.art1, p.art2, mix(p.art1, 0.5, p.art3), own.art1, own.art2, own.art3].map(c => fieldFor(c, p)).concat([0.08, 0.14, 0.2].map(k => mix(p.ink, k, p.bg)))
  for (const f of tries) if (chosen.length < 4 && chosen.every(c => far(c, f))) chosen.push(f)
  return chosen.slice(1)
}

/** Extra CSS for each preset, added after the base styles. */
const STYLE_CSS: Record<SiteStyle, string> = {
  casual: `:root{--r:28px;--rb:999px;--display:ui-rounded,"SF Pro Rounded","Nunito",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}.sec.alt{background:none}.hero{background:color-mix(in srgb,var(--a3) 62%,var(--bg));border-radius:0 0 48px 48px}.hero .lead{color:var(--ink)}.cta{background:var(--fill);color:var(--fill-ink)}.cta .eyebrow{color:var(--fill-ink)}.cta-box .btn.light{background:var(--fill-ink);color:var(--fill)}h1,h2,h3{font-weight:800}h1{letter-spacing:-.03em}
.btn{min-height:54px;padding:12px 24px 16px;font-weight:750;box-shadow:0 5px 0 color-mix(in srgb,var(--fill) 68%,#000)}.bar .btn{min-height:44px;box-shadow:0 4px 0 color-mix(in srgb,var(--fill) 68%,#000)}.btn.light{box-shadow:none}
.card{background:color-mix(in srgb,var(--a3) 34%,var(--surface))}.card:nth-child(even){background:color-mix(in srgb,var(--a1) 24%,var(--surface))}.card p,.card .price small{color:var(--ink)}
.hero-art.is-photo{transform:rotate(1.6deg);border-radius:36px}.shot{transform:rotate(-2deg)}.flip .shot{transform:rotate(2deg)}.step{border-top:0;padding-top:0}.qa{border:0}.qa details{border:0;background:var(--surface);border-radius:20px;padding:4px 24px;margin-bottom:12px}
.cta-box{position:relative}.cta-obj{display:block;position:absolute;bottom:-40px;left:-24px;width:300px}.cta-obj+.cta-obj{left:auto;right:-24px}.has-obj h2{max-width:12ch;margin-inline:auto}@media (max-width:1100px){.cta-obj{display:none}}
@media (prefers-reduced-motion:reduce){.hero-art.is-photo,.shot,.flip .shot{transform:none}}`,
  professional: `:root{--r:8px;--display:"Helvetica Neue",Helvetica,"Segoe UI",Arial,system-ui,sans-serif}h1{font-size:clamp(2.5rem,4.7vw,4rem);line-height:1.1}h2{font-size:clamp(2rem,3vw,2.5rem)}h1,h2,h3{font-weight:650}
.ticker{display:none}.btn{border-radius:7px;font-weight:600}.eyebrow.pill{border:0;background:none;padding:0;color:var(--accent);font-weight:600}

.panel{box-shadow:none}.card h3{font-size:1.25rem}.card-ico{border-radius:8px}
.sec-head{max-width:640px}.step{border-top-width:1px}.num{font-size:2rem}.tag,.panel-chips span{border-radius:5px}.cta-box[class]{justify-items:start;text-align:left}.cta-box p{margin-left:0}`,
  simple: `.hero-art>.illo[class],.shot>.illo[class]{--a3:var(--line)}:root{--r:6px;--pad:clamp(64px,9vw,160px)}h1,h2,h3{font-weight:500}h1{font-size:clamp(2.5rem,5.6vw,4rem);letter-spacing:-.03em}h2{font-size:clamp(2rem,3.2vw,2.5rem)}
.ticker,.hero-art::before{display:none}.sec.alt,.cta{background:none}header.top{border-bottom:0}.w{max-width:1040px}.eyebrow.pill{border:0;background:none;padding:0;color:var(--muted)}
.btn{border-radius:6px;font-weight:550}.card,.shot,.calc-panel,.calc-sum,.panel{background:none;border:0;box-shadow:none;border-radius:0}.card:not(.has-pic){border-top:1px solid var(--ink)}.card-b{padding:24px 0}.pic.is-photo{border-radius:6px}.card-ico{display:none}.cards{gap:32px}
.shot,.panel{padding:0}.shot.is-photo,.hero-art.is-photo{border-radius:6px}.step{border-top:1px solid var(--line)}
.cta-box p{color:var(--muted)}.btn.light{background:var(--fill);color:var(--fill-ink)}
footer.foot{background:none;color:var(--ink);border-top:1px solid var(--line)}.foot p,.foot .foot-h,.foot small{color:var(--muted)}.foot a,.foot a.brand{color:var(--ink)}`,
  bold: `:root{--r:6px;--display:"Arial Black","Helvetica Neue",system-ui,Arial,sans-serif}h1,h2,h3{font-weight:900;letter-spacing:-.045em}h1{font-size:clamp(2.5rem,7.4vw,6rem);line-height:.98}h2{font-size:clamp(2rem,5.2vw,4rem);line-height:1}h3{font-size:1.5rem;letter-spacing:-.03em}
.hero{background:var(--fill);color:var(--fill-ink)}.hero .lead,.hero .textlink{color:var(--fill-ink)}.hero .textlink{text-decoration-color:var(--fill-ink)}.hero .btn{background:var(--fill-ink);color:var(--fill)}.cta{background:var(--fill);color:var(--fill-ink)}.cta .eyebrow{color:var(--fill-ink)}.cta .btn.light{background:var(--fill-ink);color:var(--fill)}
.btn{border-radius:6px;min-height:56px;padding:16px 32px;font-weight:800;font-size:1.25rem}.bar .btn{min-height:44px;font-size:1rem}header.top{border-bottom:3px solid var(--ink)}.eyebrow.pill{border:2.5px solid var(--ink);border-radius:6px;font-weight:800}
.card,.calc-panel,.calc-sum,.panel,.shot,.hero-art.is-photo{border:3px solid var(--ink);border-radius:6px;box-shadow:8px 8px 0 var(--ink)}.cards{gap:32px}.step{border-top-width:3px}.num{font-weight:900}.pic.is-photo{border-bottom:3px solid var(--ink)}
footer.foot{border-top:3px solid var(--band-ink)}.ticker{border-bottom:3px solid var(--ink)}.ticker span{font:900 1.25rem/1 var(--display)}.cta-box h2{font-size:clamp(2.5rem,6.4vw,4.5rem)}.qa details{border-bottom:3px solid var(--ink)}.rows,.qa{border-color:var(--ink);border-width:3px}.rows li{border-top:3px solid var(--ink)}
.cta-box{position:relative}.cta-obj{display:block;position:absolute;bottom:-40px;left:-24px;width:300px}.cta-obj+.cta-obj{left:auto;right:-24px}.has-obj h2{max-width:12ch;margin-inline:auto}@media (max-width:1100px){.cta-obj{display:none}}
@media (max-width:520px){.card,.calc-panel,.calc-sum,.panel,.shot,.hero-art.is-photo{box-shadow:5px 5px 0 var(--ink)}}`,
}
export const styleCss = (style: SiteStyle | undefined): string => (style ? `\n${STYLE_CSS[style]}` : '')
