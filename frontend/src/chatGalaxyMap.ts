/** Small shop objects that sit on the joints of the chat's galaxy, where the home page has its logos. Decoration only: none is a brand or a link. */
export const CHAT_MARKS = [
  '<path d="M22 13q-4-5 0-9M31 13q-4-5 0-9" fill="none" stroke="#fff1dc" stroke-width="2.4" stroke-linecap="round" opacity=".7" /><path d="M44 27h5a7 7 0 0 1 0 14h-6" fill="none" stroke="#e6d2b3" stroke-width="4" /><path d="M10 20h36l-3 25a7 7 0 0 1-7 6H20a7 7 0 0 1-7-6z" fill="#f7e2c2" /><path d="M36 20h10l-3 25a7 7 0 0 1-7 6h-5q6-10 5-31z" fill="#d8bd97" /><ellipse cx="28" cy="20" rx="18" ry="4.5" fill="#6b3a25" /><path d="M14 31h29l-1 8H15z" fill="#d9654f" />',
  '<path d="M8 30L30 8h20a6 6 0 0 1 6 6v20L34 56a5 5 0 0 1-7 0L8 37a5 5 0 0 1 0-7z" fill="#f0a35f" /><path d="M56 20v14L34 56a5 5 0 0 1-7 0l-3-3z" fill="#cf7440" /><circle cx="45" cy="19" r="4.5" fill="#4a2417" /><path d="M46 18q8-12 13-9" fill="none" stroke="#fff1dc" stroke-width="2.2" stroke-linecap="round" /><path d="M22 32l10 10M28 26l10 10" stroke="#fff1dc" stroke-width="3" stroke-linecap="round" />',
  '<path d="M32 6l24 12v28L32 58 8 46V18z" fill="#c98b57" /><path d="M32 30l24-12v28L32 58z" fill="#97592f" /><path d="M32 6l24 12-24 12L8 18z" fill="#e8b585" /><path d="M20 12l24 12v9l-6 3v-9L14 15z" fill="#4b9f92" />',
  '<circle cx="34" cy="33" r="24" fill="#a4622b" /><circle cx="30" cy="31" r="24" fill="#f6c26b" /><circle cx="30" cy="31" r="18" fill="none" stroke="#c9843a" stroke-width="2.5" /><path d="M20 36q5-9 10-5t10-6" fill="none" stroke="#8a4b22" stroke-width="4" stroke-linecap="round" /><path d="M14 20q6-9 15-9" fill="none" stroke="#fff0c9" stroke-width="3" stroke-linecap="round" />',
  '<path d="M32 4q9 10 0 17q-9-7 0-17z" fill="#ffb45e" /><path d="M32 11q4 5 0 9q-4-4 0-9z" fill="#fff4d6" /><path d="M32 19v7" stroke="#4a2417" stroke-width="2.2" /><path d="M14 27h36v24a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="#e8c9bb" /><path d="M40 27h10v24a6 6 0 0 1-6 6h-8q5-12 4-30z" fill="#bf8576" /><ellipse cx="32" cy="27" rx="18" ry="4.5" fill="#fff1e6" /><path d="M19 37h20v10H19z" fill="#fff8ee" /><path d="M23 42h12" stroke="#d9654f" stroke-width="2.5" stroke-linecap="round" />',
  '<path d="M32 36q-2-18-17-20q0 16 17 20zM32 34q1-22 18-26q3 19-18 26z" fill="#5fb39c" /><path d="M32 34q1-22 18-26q-4 18-18 26z" fill="#2f7d6b" /><path d="M32 40V24" stroke="#245c50" stroke-width="2.4" /><path d="M16 38h32l-4 20H20z" fill="#d9654f" /><path d="M38 38h10l-4 20h-9q4-9 3-20z" fill="#9f4030" /><path d="M13 34h38v7H13z" fill="#ef8a6c" />',
  '<path d="M14 6l5 4 5-4 5 4 5-4 5 4 5-4 5 4v44l-5 5-5-4-5 4-5-4-5 4-5-4-5 4z" fill="#f5e0c0" /><path d="M44 6l5 4v44l-5 4z" fill="#d0b48c" /><path d="M20 21h18M20 29h12M20 37h16" stroke="#8b7a68" stroke-width="3" stroke-linecap="round" /><path d="M20 46h10" stroke="#d9654f" stroke-width="4" stroke-linecap="round" />',
  '<path d="M8 40q-2-22 24-22t24 22q0 10-9 10H17q-9 0-9-10z" fill="#d98a45" /><path d="M46 21q12 6 10 21q-1 8-9 8H32q18-4 14-29z" fill="#a85a2b" /><path d="M20 26l6 12M31 23l6 13M42 25l5 11" stroke="#ffe0ad" stroke-width="4" stroke-linecap="round" />',
].map(shapes => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="-3 -3 70 70">${shapes}</svg>`)

/** The widest the words and the message box ever get. */
export const COLUMN = 720
export interface Mark { x: number; y: number; size: number; drift: number; icon: number }

// Fractions of the empty margin (from the outer edge) and of the height.
const LEFT = [[.62, .12], [.3, .37], [.7, .6], [.34, .86]], RIGHT = [[.36, .16], [.68, .4], [.28, .66], [.64, .88]]
/** One place for each object. Beside the words when there is a margin, otherwise in the open strip above the first heading, until messages fill it. */
export function chatMarks(w: number, h: number, empty = true): Mark[] {
  const margin = (w - COLUMN) / 2
  if (margin >= 84) return [LEFT, RIGHT].flatMap((side, right) => side.map(([x, y], i) => ({ x: right ? w - x * margin : x * margin, y: y * h, size: margin > 200 ? 25 : 21, drift: margin > 200 ? 11 : 6, icon: i * 2 + right })))
  if (h < 700 || !empty) return []
  return [[.13, 88], [.4, 116], [.66, 86], [.88, 122]].map(([x, y], i) => ({ x: x * w, y, size: 19, drift: 4, icon: [4, 0, 3, 7][i] }))
}

/** How strongly the net shows at a point: full in the margins and the strip above the heading, faint behind the words. */
export function exposure(x: number, y: number, w: number, h: number): number {
  const clamp = (v: number) => Math.max(0, Math.min(1, v)), column = Math.min(COLUMN, w)
  const beside = clamp((Math.abs(x - w / 2) - column / 2 - 6) / 80), above = clamp((h * .2 - y) / (h * .1)) * (w < 900 ? .85 : .5)
  return .07 + .93 * Math.max(beside, above)
}
