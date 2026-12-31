/**
 * The thick 3D look Drift's own site has, for the sites Drift makes. It is only shadows: no script,
 * no 3D library, nothing to download. Shared by the renderer and the homepage's example sites.
 */

/** Widths of each heading font's letters from space to "~", in hundredths of the text size. */
const WIDTHS = { sans: '26 29 36 68 55 76 64 18 35 35 44 67 28 37 28 48 56 36 51 52 57 53 55 49 54 55 28 28 67 67 67 54 85 66 59 70 67 54 52 72 68 27 54 62 50 87 72 75 58 75 61 56 57 67 64 98 66 59 57 33 48 32 67 55 55 50 57 51 57 54 33 57 55 25 25 50 26 84 55 56 57 57 36 44 38 55 52 75 52 53 47 32 26 32 67'.split(' ').map(Number),
  serif: '25 37 40 76 72 88 81 21 45 45 58 60 32 51 31 50 67 49 68 66 63 61 62 58 56 62 31 32 60 60 60 54 104 79 72 75 79 76 69 77 90 41 52 80 70 104 89 82 70 82 80 72 79 81 78 121 85 79 74 40 50 40 60 60 60 62 61 51 62 52 40 52 68 35 30 63 35 104 68 57 63 62 53 54 41 66 60 93 60 58 54 46 60 46 60'.split(' ').map(Number) }
/** How many times wider than its text size a name is, a little over so it never touches the edge.
 *  0 means too long: spread across the page it would be no bigger than a heading. */
export function nameWidth(name: string, font: 'sans' | 'serif' = 'sans'): number {
  const letters = [...name.trim()]
  const wide = letters.reduce((sum, ch) => sum + (WIDTHS[font][ch.charCodeAt(0) - 32] ?? (ch.charCodeAt(0) > 0x2e7f ? 100 : 64)) / 100 - 0.035, 0.05)
  return letters.length && wide <= 13 ? Math.round(wide * 101) / 100 : 0
}

const steps = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i + 1)).join(',')
/** Big letters with a side to them, lit from the top left. Needs --side. */
export const THICK_TEXT = `text-shadow:${steps(8, i => `${(i * 0.0045).toFixed(4)}em ${(i * 0.008).toFixed(3)}em 0 var(--side)`)}`
/** The same for a drawing: each shadow doubles the one before, then a soft one puts it on the ground.
 *  Needs --side and --floor; --d scales it. */
export const THICK_ART = `filter:${[[0.5, 1], [1, 2], [2, 4], [1.5, 3]].map(([x, y]) => `drop-shadow(calc(var(--d,1)*${x}px) calc(var(--d,1)*${y}px) 0 var(--side))`).join(' ')} drop-shadow(0 calc(var(--d,1)*22px) calc(var(--d,1)*16px) var(--floor))`
/** The business's name across the foot of the page, as wide as the page is. */
export const FOOT_WORD = `.foot-in{container-type:inline-size}.foot-word{margin:0;max-width:none;white-space:nowrap;font-family:var(--display);font-weight:600;font-size:min(calc(100cqi/var(--em)),16rem);line-height:.98;letter-spacing:-.035em;padding-bottom:.08em;user-select:none;${THICK_TEXT}}`

/** The headline rises out of its own line, like a film's title. Styling only: edited words never change the page's code. */
export const TITLE_CSS = `@media(prefers-reduced-motion:no-preference){.hero h1{animation:title 1s cubic-bezier(.16,1,.3,1) backwards}@keyframes title{from{clip-path:inset(0 -5% 100%);transform:translateY(56%)}to{clip-path:inset(-20% -5%);transform:none}}}`
/** Where the browser can tie motion to scrolling: a line that fills as you read, and a closing panel that opens to full size. */
export const scrollCss = (bar: string, panel: string) => `@supports(animation-timeline:view()){@media(prefers-reduced-motion:no-preference){${bar}::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--accent);transform-origin:0 50%;animation:read linear both;animation-timeline:scroll(root)}@keyframes read{from{transform:scaleX(0)}}${panel}{animation:widen linear both;animation-timeline:view();animation-range:entry 0% entry 90%}@keyframes widen{from{transform:scale(.86)}}}}`

/** One stop of the film: the object, the words over it, a small line under them, and the room's colour. */
export interface FilmStop { model: string; say: string; more?: string; back: string }
/**
 * The film: a camera goes round the things on offer as the page scrolls (solids/film.js). Everything it says is
 * also in the page, so it is hidden from screen readers, and stays hidden for everyone unless it can play.
 * Words come in already escaped. The last stop has no object of its own.
 */
export const filmHtml = (stops: FilmStop[]) => `<section class="film" aria-hidden="true"><div class="film-pin"><canvas></canvas>${stops.map((s, n) => `<p class="film-cap"${s.model && s.model !== stops[n - 1]?.model ? ` data-film="${s.model}"` : ''} style="--room:${s.back};border-color:var(--room)">${s.say}${s.more ? `<small>${s.more}</small>` : ''}</p>`).join('')}</div></section>`
export const FILM_CSS = `.film{display:none}
@media screen{.film.live{display:block}}
.film-pin{position:sticky;top:0;height:100vh;height:100svh;overflow:clip}
.film canvas{display:block;width:100%;height:100%}
.film-cap{position:absolute;left:max(24px,calc(50vw - 576px));bottom:clamp(48px,12vh,96px);width:fit-content;max-width:min(40%,560px);margin:0;border:0 solid;font:600 clamp(2.5rem,6.4vw,4.5rem)/1 var(--display);letter-spacing:-.04em;text-wrap:balance;color:var(--ink);pointer-events:none}
.film-cap::before{content:"";position:absolute;z-index:-1;inset:-64px -32px -64px -96px;background:radial-gradient(closest-side,var(--room) 45%,transparent);opacity:.8}
.film-cap small{display:block;margin-top:16px;font-size:1.5rem;line-height:1.25;letter-spacing:-.01em}
.film-cap:last-child{color:var(--film-end,var(--ink))}
@media(max-width:860px){.film-cap{left:24px;max-width:calc(100% - 48px);bottom:48px}}`
/** A film needs about a screen of scrolling for each stop. */
export const filmLength = (stops: number) => `.film{height:${stops * 85}vh}`
