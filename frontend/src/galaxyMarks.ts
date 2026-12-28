// Decorative review artwork. Geometry references and publication caveats in handoff/Brand-notes.md.
// Each mark is a self-contained square image. No font, network or DOM dependency.
import { BRAND_MARKS } from './brandMarks.ts'
import { TIKTOK } from './smallMarks.ts'

function mark(name: string, viewBox: string, shape: string) {
  return { name, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="${viewBox}">${shape}</svg>` }
}

const google = `<defs>
  <linearGradient id="top" x1="0" y1="1" x2=".5" y2="0">
    <stop stop-color="#ffb800"/><stop offset=".7" stop-color="#ff332c"/><stop offset="1" stop-color="#ea4335"/>
  </linearGradient>
  <linearGradient id="left" x2="0" y2="1">
    <stop stop-color="#ffb800"/><stop offset=".5" stop-color="#ffca00"/><stop offset="1" stop-color="#9ac133"/>
  </linearGradient>
  <linearGradient id="bottom">
    <stop stop-color="#9ac133"/><stop offset=".3" stop-color="#34a853"/><stop offset=".67" stop-color="#00ad72"/><stop offset="1" stop-color="#009fdd"/>
  </linearGradient>
  <linearGradient id="right" x2=".4" y2="0" y1="1">
    <stop stop-color="#009fdd"/><stop offset=".72" stop-color="#3185ff"/><stop offset="1" stop-color="#4285f4"/>
  </linearGradient>
</defs>
<path fill="url(#top)" d="M6.6 36.3A64 64 0 0 1 107 16.8L88.6 35.1Q78.9 25.7 64 25.7C47 25.7 32.9 37.3 27.8 52.5Z"/>
<path fill="url(#left)" d="M6.9 92.7A64 64 0 0 1 6.9 35.6L28.1 52A39 39 0 0 0 28.1 76Z"/>
<path fill="url(#bottom)" d="M6.5 92.1L27.9 75.4C33 91.5 47.1 102.3 64 102.3Q77.2 102.3 86.5 95.8L107.3 112.1Q90.8 128 64 128A64 64 0 0 1 6.5 92.1Z"/>
<path fill="url(#right)" d="M64 51.5H124.6Q126 58.3 126 65C126 84.7 119.1 101.1 106.7 112.5L85.8 96.1Q96.5 88.9 98.4 76.1H64Z"/>`

const hand = '<path stroke="#ff9d00" stroke-linejoin="round" stroke-width="3.6" fill="#ffdf58" d="M46 69Q44 62 40 58Q34 52 34 61L34 65L22 52C17 48 13 52 17 58L24 66L13 58C7 54 4 60 9 64L19 72L8 67C2 65 1 71 6 74L16 80L8 78C3 76 1 82 7 85Q28 96 40 88Q49 83 46 69Z"/>'
const huggingFace = `<circle cx="50" cy="46" r="40" fill="#ffd21e" stroke="#ff9d00" stroke-width="4"/>
<g fill="#3a3e49">
  <path d="M31 38C27 29 40 25 41 35Q41 39 38 37Q35 35 34 39Q32 41 31 38ZM69 38C73 29 60 25 59 35Q59 39 62 37Q65 35 66 39Q68 41 69 38Z"/>
  <path d="M34 47Q32 43 37 45Q50 52 63 45Q68 43 66 48C62 67 38 67 34 47Z"/>
</g>
<path fill="#ff323d" d="M41 59Q44 53 50 57Q56 53 59 59Q50 66 41 59Z"/>
<g fill="#ff9d00"><circle cx="25" cy="40" r="3.8"/><circle cx="75" cy="40" r="3.8"/></g>
${hand}<g transform="translate(100 0) scale(-1 1)">${hand}</g>`

// Drawn from Google Labs' own store icon. On the pale sky it keeps the icon's own dark square, or its white half would vanish.
const flow = (light: boolean) => `<defs>
  <linearGradient id="edge" x2="0" y2="1"><stop offset=".05" stop-color="#4a8df6"/><stop offset=".36" stop-color="#36b6a4"/><stop offset=".6" stop-color="#e2b84a"/><stop offset=".95" stop-color="#d9603b"/></linearGradient>
  <linearGradient id="in" x2="1" y2="0"><stop stop-color="#000"/><stop offset=".45" stop-color="#fff"/></linearGradient>
  <mask id="grow"><path fill="url(#in)" d="M60 0H240V240H60Z"/></mask>
  <filter id="soft" x="-.2" y="-.2" width="1.4" height="1.4"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="light" x="-.2" y="-.2" width="1.4" height="1.4"><feGaussianBlur stdDeviation="5"/></filter>
  <linearGradient id="hard" x2="1" y2="0"><stop offset=".5" stop-color="#fff"/><stop offset=".85" stop-color="#000"/></linearGradient>
  <mask id="crisp"><path fill="url(#hard)" d="M30 0H200V240H30Z"/></mask>
</defs>${light ? '<rect width="240" height="240" rx="54" fill="#000"/>' : ''}
<g mask="url(#grow)"><path filter="url(#soft)" fill="url(#edge)" d="M70 63L190 54Q199 54 199 64V176Q199 187 190 186L70 176Z"/></g>
<path filter="url(#light)" fill="#fff" d="M70 68L172 86V152L70 174Z"/>
<path mask="url(#crisp)" fill="#fff" d="M54 56Q38 56 38 72V167Q38 183 54 183Q60 183 70 179L176 156V82L70 60Q60 56 54 56Z"/>`

export function galaxyMarks(light: boolean): { name: string; svg: string }[] {
  const ink = light ? '#000' : '#fff'
  // Placed in this order, and a small phone runs out of room. The brands the owner named come before the rest.
  const drawn = BRAND_MARKS.map(([name, box, shape]) => mark(name, box, shape.replaceAll('INK', ink))), asked = drawn.findIndex(m => m.name === 'Gemini') + 1
  return [
    mark('GitHub', '0 -5 323 323', `<path fill="${ink}" d="M161 0C72 0 0 72 0 161C0 231 44 290 104 312C113 315 121 310 121 301V276C94 285 74 272 64 247C59 235 56 233 47 231C40 229 45 222 56 221C70 220 76 230 84 241C94 255 109 255 120 245L136 229C93 222 65 195 65 155Q65 129 81 111Q75 90 82 69Q100 68 122 83Q161 72 201 83Q222 68 241 69Q248 88 242 111Q257 129 257 155C257 195 229 223 186 229C198 237 204 252 204 267V301C204 310 212 315 221 312C281 290 323 231 323 161C323 72 251 0 161 0Z"/>`),
    mark('Google', '0 0 128 128', google),
    mark('YouTube', '0 0 100 100', '<path fill="#ff0033" d="M50 15Q20 15 12 17Q4 19 2 27Q0 34 0 50Q0 66 2 73Q4 81 12 83Q20 85 50 85Q80 85 88 83Q96 81 98 73Q100 66 100 50Q100 34 98 27Q96 19 88 17Q80 15 50 15Z"/><path fill="#fff" d="M40 35L66 50L40 65Z"/>'),
    mark('X', '0 0 24 24', `<path fill="${ink}" fill-rule="evenodd" d="M18.9 1.15H22.6L14.5 10.4L24 22.85H16.57L10.75 15.22L4.06 22.85H.35L9.01 12.96L0 1.15H7.62L12.88 8.13ZM3.89 3.05L17.52 21H20.05L6.56 3.05Z"/>`),
    mark('Facebook', '0 0 202 202', '<circle cx="101" cy="101" r="101" fill="#0866ff"/><path fill="#fff" d="M76.5 199V132H56V101H76.5V89C76.5 53 90 37.5 125 37.5Q138 37.5 148 40V68Q141 67.5 136 67.5C118 67.5 113 73 113 91V101H146.5L141 132H113V201.3Q95 203.5 76.5 199Z"/>'),
    mark('Mistral AI', '0 0 24 24', '<path d="M3.428 3.4h3.429v3.428H3.428V3.4zm13.714 0h3.43v3.428h-3.43V3.4z" fill="gold"></path><path d="M3.428 6.828h6.857v3.429H3.429V6.828zm10.286 0h6.857v3.429h-6.857V6.828z" fill="#FFAF00"></path><path d="M3.428 10.258h17.144v3.428H3.428v-3.428z" fill="#FF8205"></path><path d="M3.428 13.686h3.429v3.428H3.428v-3.428zm6.858 0h3.429v3.428h-3.429v-3.428zm6.856 0h3.43v3.428h-3.43v-3.428z" fill="#FA500F"></path><path d="M0 17.114h10.286v3.429H0v-3.429zm13.714 0H24v3.429H13.714v-3.429z" fill="#E10500"></path>'),
    mark('Hugging Face', '0 0 100 100', huggingFace),
    mark('Instagram', '0 0 24 24', `<g fill="none" stroke="${ink}" stroke-width="2.16"><rect x="1.08" y="1.08" width="21.84" height="21.84" rx="5.95"/><circle cx="12" cy="12" r="5.08"/></g><circle cx="18.406" cy="5.594" r="1.44" fill="${ink}"/>`),
    mark('TikTok', '0 0 24 24', `<path fill="${ink}" d="${TIKTOK}"/>`),
    ...drawn.slice(0, asked),
    mark('Google Flow', light ? '0 0 240 240' : '26 26 188 188', flow(light)),
    ...drawn.slice(asked),
  ]
}
