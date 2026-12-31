/**
 * Built-in illustration library (trusted SVG, drawn here, never by the model). The model only
 * picks an id from ILLUSTRATIONS; colours come from the site's palette through CSS classes, so
 * every drawing matches the theme. No gradients, filters, links or external references.
 *
 * Canvas: 240 × 180. Classes: i-bg (backdrop blob), i-1 / i-2 / i-3 (palette art colours),
 * i-ink (dark details), i-paper (light details), i-shadow (soft ground shadow), i-line (ink stroke),
 * i-wline (light stroke).
 */

export const ILLUSTRATIONS = [
  'dog', 'cat', 'paw', 'bread', 'coffee', 'cake', 'bowl', 'taco', 'bike', 'wrench', 'scissors', 'flower',
  'plant', 'leaf', 'house', 'piano', 'note', 'book', 'camera', 'lotus', 'vase', 'mountain', 'heart',
  'briefcase', 'chart', 'sparkle', 'dumbbell', 'yarn', 'laptop', 'car', 'brush', 'tooth', 'sun', 'tent',
] as const

export type Illustration = (typeof ILLUSTRATIONS)[number]

const BG = [
  'M38 98c-6-38 22-70 62-76 30-5 52 4 74 14 30 14 40 40 32 70-8 32-40 50-80 52-46 2-82-22-88-60Z',
  'M30 90c0-40 34-68 78-70 40-2 74 14 92 44 14 26 0 58-32 74-36 18-84 18-112 0-20-12-26-28-26-48Z',
  'M44 70c14-34 52-50 92-46 42 4 72 28 70 64-2 40-38 66-84 68-52 2-92-22-90-56 0-10 4-20 12-30Z',
]

const shadow = (cx = 120, w = 70) => `<ellipse class="i-shadow" cx="${cx}" cy="150" rx="${w}" ry="9"/>`

const SUBJECT: Record<Illustration, string> = {
  dog: `${shadow()}<path class="i-2" d="M78 64c-10 6-14 30-6 46 6 10 16 6 18-4l4-34c0-10-8-12-16-8Z"/><path class="i-2" d="M162 64c10 6 14 30 6 46-6 10-16 6-18-4l-4-34c0-10 8-12 16-8Z"/><circle class="i-1" cx="120" cy="92" r="44"/><ellipse class="i-paper" cx="120" cy="110" rx="24" ry="18"/><circle class="i-ink" cx="104" cy="86" r="5"/><circle class="i-ink" cx="136" cy="86" r="5"/><ellipse class="i-ink" cx="120" cy="102" rx="8" ry="6"/><path class="i-line" d="M112 116c4 4 12 4 16 0"/><path class="i-3" d="M84 136h72l-6 10H90Z"/>`,
  cat: `${shadow()}<path class="i-1" d="M80 82 86 40l26 24Z"/><path class="i-1" d="M160 82l-6-42-26 24Z"/><circle class="i-1" cx="120" cy="96" r="44"/><path class="i-3" d="m86 52 4 22 12-10Z"/><path class="i-3" d="m154 52-4 22-12-10Z"/><ellipse class="i-ink" cx="104" cy="92" rx="5" ry="7"/><ellipse class="i-ink" cx="136" cy="92" rx="5" ry="7"/><path class="i-2" d="m114 106h12l-6 7Z"/><path class="i-line" d="M70 106l26 2M70 116l26-2M170 106l-26 2M170 116l-26-2"/>`,
  paw: `${shadow()}<ellipse class="i-1" cx="120" cy="112" rx="34" ry="28"/><ellipse class="i-2" cx="82" cy="78" rx="13" ry="17"/><ellipse class="i-2" cx="106" cy="58" rx="13" ry="17"/><ellipse class="i-2" cx="134" cy="58" rx="13" ry="17"/><ellipse class="i-2" cx="158" cy="78" rx="13" ry="17"/>`,
  bread: `${shadow(120, 80)}<path class="i-1" d="M48 118c0-40 32-62 72-62s72 22 72 62c0 14-10 22-24 22H72c-14 0-24-8-24-22Z"/><path class="i-wline" d="m86 82 14 22M114 76l14 24M142 82l12 20"/><path class="i-3" d="M60 128h120"/>`,
  coffee: `${shadow(120, 76)}<ellipse class="i-3" cx="120" cy="140" rx="66" ry="10"/><path class="i-1" d="M74 72h84v44c0 18-14 28-30 28h-24c-16 0-30-10-30-28Z"/><path class="i-line" d="M158 86h10c10 0 14 8 14 14s-4 14-14 14h-12"/><ellipse class="i-2" cx="116" cy="74" rx="40" ry="7"/><path class="i-line" d="M100 54c-6-8 6-12 0-20M120 54c-6-8 6-12 0-20M140 54c-6-8 6-12 0-20"/>`,
  cake: `${shadow(120, 74)}<rect class="i-1" x="62" y="96" width="116" height="48" rx="10"/><rect class="i-3" x="74" y="64" width="92" height="36" rx="10"/><path class="i-paper" d="M74 76c10 8 16 8 23 0s14-8 23 0 16 8 23 0 14-8 23 0v-2H74Z"/><path class="i-paper" d="M62 108c12 10 20 10 29 0s18-10 29 0 18 10 29 0 18-10 29 0v-6H62Z"/><rect class="i-2" x="116" y="40" width="8" height="24" rx="3"/><path class="i-2" d="M120 22c6 6 6 12 0 14-6-2-6-8 0-14Z"/>`,
  bowl: `${shadow(120, 78)}<path class="i-1" d="M50 96h140c0 30-26 50-70 50s-70-20-70-50Z"/><circle class="i-2" cx="96" cy="88" r="16"/><circle class="i-3" cx="122" cy="82" r="18"/><circle class="i-2" cx="146" cy="90" r="12"/><path class="i-paper" d="M58 100h124"/><path class="i-line" d="M176 34 150 84M188 40l-28 46"/>`,
  taco: `${shadow(120, 80)}<path class="i-3" d="M48 136c0-48 32-80 72-80s72 32 72 80Z"/><path class="i-2" d="M62 120c8-10 18-12 26-6 8-10 20-10 28-2 8-10 22-10 30-2 8-8 20-6 26 4l-4 8H64Z"/><path class="i-1" d="M70 112c10-6 18-4 22 2M116 104c8-6 16-6 22 0M150 108c8-4 14-2 18 4"/><path class="i-line" d="M48 136h144"/>`,
  bike: `${shadow(120, 84)}<circle class="i-line" cx="74" cy="114" r="30"/><circle class="i-line" cx="166" cy="114" r="30"/><path class="i-line" d="m74 114 30-44h44l18 44M104 70l18 44 26-44M96 60h20M140 58h16"/><circle class="i-1" cx="122" cy="114" r="7"/><circle class="i-2" cx="74" cy="114" r="6"/><circle class="i-2" cx="166" cy="114" r="6"/>`,
  wrench: `${shadow(120, 70)}<path class="i-1" d="M158 36c-14-4-30 6-30 22 0 4 1 7 2 10l-60 60c-6 6-6 14 0 20s14 6 20 0l60-60c3 1 6 2 10 2 16 0 26-16 22-30l-14 14-16-4-4-16Z"/><circle class="i-paper" cx="82" cy="136" r="6"/><rect class="i-2" x="134" y="96" width="18" height="52" rx="6" transform="rotate(-45 143 122)"/>`,
  scissors: `${shadow(120, 64)}<circle class="i-line" cx="82" cy="118" r="18"/><circle class="i-line" cx="82" cy="62" r="18"/><path class="i-1" d="m98 110 92-64-6 18-78 54Z"/><path class="i-2" d="m98 70 92 64-6-18-78-54Z"/><circle class="i-ink" cx="120" cy="90" r="5"/>`,
  flower: `${shadow(120, 50)}<path class="i-line" d="M120 96v50M120 128c-10-14-26-16-34-10 8 12 22 14 34 10Z"/><circle class="i-1" cx="120" cy="56" r="18"/><circle class="i-1" cx="148" cy="76" r="18"/><circle class="i-1" cx="136" cy="106" r="18"/><circle class="i-1" cx="104" cy="106" r="18"/><circle class="i-1" cx="92" cy="76" r="18"/><circle class="i-3" cx="120" cy="82" r="16"/>`,
  plant: `${shadow(120, 56)}<path class="i-2" d="M120 100c-30-4-46-28-40-54 26 4 40 26 40 54Z"/><path class="i-1" d="M120 100c30-4 46-28 40-54-26 4-40 26-40 54Z"/><path class="i-2" d="M120 100c-6-30 6-58 20-70 10 22 4 52-20 70Z"/><path class="i-3" d="M86 100h68l-8 46c-1 4-4 6-8 6h-36c-4 0-7-2-8-6Z"/>`,
  leaf: `${shadow(120, 60)}<path class="i-1" d="M60 138c-8-56 30-98 118-104 6 86-40 124-96 118Z"/><path class="i-line" d="M60 140c26-28 54-54 96-88M96 112l-6-26M118 92l-2-26M138 74l12-6M108 104l26 4"/>`,
  house: `${shadow(120, 78)}<path class="i-1" d="M66 88h108v58H66Z"/><path class="i-2" d="m52 92 68-56 68 56-8 8-60-48-60 48Z"/><rect class="i-3" x="108" y="108" width="24" height="38" rx="4"/><rect class="i-paper" x="80" y="100" width="20" height="18" rx="3"/><rect class="i-paper" x="142" y="100" width="20" height="18" rx="3"/><rect class="i-2" x="148" y="44" width="12" height="26"/>`,
  piano: `${shadow(120, 84)}<rect class="i-1" x="44" y="58" width="152" height="80" rx="10"/><rect class="i-paper" x="54" y="84" width="132" height="46" rx="4"/><path class="i-line" d="M76 84v46M98 84v46M120 84v46M142 84v46M164 84v46"/><rect class="i-ink" x="69" y="84" width="12" height="28" rx="2"/><rect class="i-ink" x="91" y="84" width="12" height="28" rx="2"/><rect class="i-ink" x="135" y="84" width="12" height="28" rx="2"/><rect class="i-ink" x="157" y="84" width="12" height="28" rx="2"/>`,
  note: `${shadow(120, 56)}<path class="i-1" d="M96 52 156 38v76"/><path class="i-line" d="M96 52v74M156 38v76M96 52l60-14M96 68l60-14"/><ellipse class="i-2" cx="84" cy="128" rx="18" ry="13"/><ellipse class="i-2" cx="144" cy="116" rx="18" ry="13"/>`,
  book: `${shadow(120, 84)}<path class="i-1" d="M120 56c-20-12-48-14-72-8v84c24-6 52-4 72 8Z"/><path class="i-2" d="M120 56c20-12 48-14 72-8v84c-24-6-52-4-72 8Z"/><path class="i-wline" d="M62 70c14-2 30 0 44 6M62 86c14-2 30 0 44 6M62 102c14-2 30 0 44 6M134 76c14-6 30-8 44-6M134 92c14-6 30-8 44-6M134 108c14-6 30-8 44-6"/>`,
  camera: `${shadow(120, 80)}<rect class="i-1" x="48" y="62" width="144" height="80" rx="14"/><rect class="i-2" x="94" y="46" width="52" height="20" rx="6"/><circle class="i-paper" cx="120" cy="102" r="30"/><circle class="i-3" cx="120" cy="102" r="20"/><circle class="i-ink" cx="120" cy="102" r="9"/><rect class="i-paper" x="160" y="74" width="18" height="10" rx="3"/>`,
  lotus: `${shadow(120, 76)}<path class="i-2" d="M120 140c-30 0-58-10-72-30 24-6 52 4 72 30Z"/><path class="i-2" d="M120 140c30 0 58-10 72-30-24-6-52 4-72 30Z"/><path class="i-1" d="M120 140c-28-14-40-46-30-76 22 14 32 46 30 76Z"/><path class="i-1" d="M120 140c28-14 40-46 30-76-22 14-32 46-30 76Z"/><path class="i-3" d="M120 140c-14-24-14-56 0-84 14 28 14 60 0 84Z"/>`,
  vase: `${shadow(120, 70)}<rect class="i-3" x="58" y="136" width="124" height="12" rx="6"/><path class="i-1" d="M100 40h40v12c0 10 30 22 30 54 0 22-18 32-50 32s-50-10-50-32c0-32 30-44 30-54Z"/><path class="i-wline" d="M82 94c24 8 52 8 76 0M78 110c28 8 56 8 84 0"/><rect class="i-2" x="96" y="36" width="48" height="10" rx="5"/>`,
  mountain: `${shadow(120, 88)}<circle class="i-3" cx="170" cy="50" r="18"/><path class="i-2" d="m36 146 60-88 34 50 18-24 56 62Z"/><path class="i-1" d="m96 58 18 26-10-4-8 10-8-10-8 6Z"/><path class="i-paper" d="m96 58 14 20-6-2-8 8-8-8-6 4Z"/>`,
  heart: `${shadow(120, 60)}<path class="i-1" d="M120 142S60 104 60 70c0-18 14-30 30-30 14 0 24 8 30 20 6-12 16-20 30-20 16 0 30 12 30 30 0 34-60 72-60 72Z"/><path class="i-wline" d="M84 66c2-8 8-12 16-12"/>`,
  briefcase: `${shadow(120, 80)}<rect class="i-1" x="52" y="66" width="136" height="78" rx="12"/><path class="i-line" d="M98 66V54c0-6 4-10 10-10h24c6 0 10 4 10 10v12"/><rect class="i-2" x="52" y="92" width="136" height="12"/><rect class="i-3" x="110" y="86" width="20" height="24" rx="4"/>`,
  chart: `${shadow(120, 80)}<rect class="i-3" x="58" y="96" width="24" height="48" rx="5"/><rect class="i-1" x="94" y="72" width="24" height="72" rx="5"/><rect class="i-2" x="130" y="50" width="24" height="94" rx="5"/><path class="i-line" d="m60 84 34-24 30 14 46-36M156 38h14v14"/>`,
  sparkle: `${shadow(120, 56)}<path class="i-1" d="M120 32c6 34 16 44 50 50-34 6-44 16-50 50-6-34-16-44-50-50 34-6 44-16 50-50Z"/><path class="i-2" d="M172 104c3 14 8 19 22 22-14 3-19 8-22 22-3-14-8-19-22-22 14-3 19-8 22-22Z"/><path class="i-3" d="M66 36c2 10 6 14 16 16-10 2-14 6-16 16-2-10-6-14-16-16 10-2 14-6 16-16Z"/>`,
  dumbbell: `${shadow(120, 80)}<rect class="i-3" x="80" y="88" width="80" height="12" rx="6"/><rect class="i-1" x="56" y="62" width="22" height="64" rx="8"/><rect class="i-2" x="40" y="72" width="16" height="44" rx="6"/><rect class="i-1" x="162" y="62" width="22" height="64" rx="8"/><rect class="i-2" x="184" y="72" width="16" height="44" rx="6"/>`,
  yarn: `${shadow(120, 64)}<circle class="i-1" cx="114" cy="96" r="46"/><path class="i-wline" d="M74 76c24 10 56 6 80-6M70 98c28 12 64 8 88-6M80 122c22 8 50 6 70-4M100 52c-10 26-10 64 6 88M128 52c10 26 8 62-8 88"/><path class="i-line" d="M156 120c12 4 20 14 18 24M174 144l12 6"/><path class="i-2" d="M184 140l20-30 4 4-20 30Z"/>`,
  laptop: `${shadow(120, 90)}<rect class="i-1" x="66" y="48" width="108" height="72" rx="8"/><rect class="i-paper" x="76" y="58" width="88" height="52" rx="4"/><path class="i-2" d="M44 124h152l-10 16H54Z"/><rect class="i-3" x="84" y="68" width="40" height="8" rx="4"/><rect class="i-3" x="84" y="84" width="64" height="8" rx="4"/>`,
  car: `${shadow(120, 90)}<path class="i-1" d="M44 116c0-12 8-20 20-22l22-30c4-6 10-8 18-8h44c8 0 14 4 18 10l16 28c14 2 22 10 22 22v10H44Z"/><path class="i-paper" d="m94 70-14 22h42V70Zm34 0v22h40l-12-22Z"/><circle class="i-ink" cx="80" cy="128" r="16"/><circle class="i-3" cx="80" cy="128" r="7"/><circle class="i-ink" cx="164" cy="128" r="16"/><circle class="i-3" cx="164" cy="128" r="7"/>`,
  brush: `${shadow(120, 60)}<path class="i-1" d="m150 36 22 22-58 58-22-22Z"/><rect class="i-3" x="84" y="94" width="30" height="16" transform="rotate(45 99 102)"/><path class="i-2" d="M80 108c-18 2-26 14-26 26 0 6-4 10-10 12 20 6 44 2 52-16Z"/>`,
  tooth: `${shadow(120, 50)}<path class="i-paper" d="M88 46c14-8 22 0 32 0s18-8 32 0c16 10 14 36 8 54-6 16-6 40-18 44-10 4-12-22-22-22s-12 26-22 22c-12-4-12-28-18-44-6-18-8-44 8-54Z"/><path class="i-line" d="M88 46c14-8 22 0 32 0s18-8 32 0c16 10 14 36 8 54-6 16-6 40-18 44-10 4-12-22-22-22s-12 26-22 22c-12-4-12-28-18-44-6-18-8-44 8-54Z"/><path class="i-1" d="M104 62c6-2 10 0 14 2"/>`,
  sun: `${shadow(120, 60)}<circle class="i-1" cx="120" cy="88" r="32"/><path class="i-line" d="M120 36v-12M120 152v-12M68 88H56M184 88h-12M83 51l-8-8M165 133l-8-8M157 51l8-8M75 133l8-8"/>`,
  tent: `${shadow(120, 90)}<path class="i-1" d="m40 146 80-110 80 110Z"/><path class="i-2" d="m120 36 24 110h56Z"/><path class="i-ink" d="m120 98-18 48h36Z"/><path class="i-line" d="M120 36v-14M120 22l16 6-16 6"/>`,
}

/** One illustration as inline SVG. `seed` picks a backdrop so neighbouring drawings differ. */
export function illustrationSvg(id: Illustration, seed: number, label = ''): string {
  const bg = BG[seed % BG.length]
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'
  return `<svg class="illo" viewBox="0 0 240 180" ${a11y} focusable="false"><path class="i-bg" d="${bg}"/>${SUBJECT[id]}</svg>`
}

/** Keyword → built-in illustration, so a site still gets fitting art when the model named none. */
const GUESS: Array<[RegExp, Illustration]> = [
  [/\b(dog|puppy|canine|walker|walking|groom)/i, 'dog'], [/\b(cats?\b|kitten|feline)/i, 'cat'], [/\b(pets?\b|vets?\b|veterinar|animal|paws?\b)/i, 'paw'],
  [/\b(bak|bread|loaf|sourdough|pastr)/i, 'bread'], [/\b(coffee|café|cafe|espresso|tea\b|roaster)/i, 'coffee'], [/\b(cake|dessert|sweet|cupcake)/i, 'cake'],
  [/\b(taco|burrito|mexican|truck)/i, 'taco'], [/\b(restaurant|kitchen|food|meal|cater|chef|bowl|soup)/i, 'bowl'],
  [/\b(bike|bicycle|cycl)/i, 'bike'], [/\b(cars?\b|autos?\b|automotive|mechanic|garage|driving)/i, 'car'], [/\b(repair|fix|handy|plumb|electric|tool)/i, 'wrench'],
  [/\b(hair|barber|salon|cuts?\b)/i, 'scissors'], [/\b(flower|florist|bouquet|wedding)/i, 'flower'], [/\b(garden|landscap|lawn|trees?\b|eco\b)/i, 'leaf'],
  [/\b(plant|nursery|green)/i, 'plant'], [/\b(home|house|clean|real estate|rent(?:al|als|ing)?\b|cottage)/i, 'house'], [/\b(piano)/i, 'piano'],
  [/\b(music|guitar|bands?\b|sing(?:er|ers|ing)?\b|lesson)/i, 'note'], [/\b(books?\b|bookshop|bookstore|tutor|school|read(?:er|ers|ing)\b|library|writ(?:er|ers|ing)\b)/i, 'book'], [/\b(photo|camera|film)/i, 'camera'],
  [/\b(yoga|meditat|spas?\b|massage|wellness|calm)/i, 'lotus'], [/\b(pottery|ceramic|clay)/i, 'vase'], [/\b(climb|hike|outdoor|mountain|trail)/i, 'mountain'],
  [/\b(camp(?:s|ing|site)?\b|tents?\b)/i, 'tent'], [/\b(care\b|carers?\b|caring|nurs(?:e|es|ing)\b|health|therap|love\b)/i, 'heart'], [/\b(consult|law\b|lawyer|account|bookkeep|ledger|tax|office)/i, 'briefcase'],
  [/\b(finance|invest|growth|marketing|sales)/i, 'chart'], [/\b(gym|fitness|train|strength|sport)/i, 'dumbbell'], [/\b(knit|yarn|sew|craft|wool|tailor|alteration|needle|stitch|hems?\b|hemming)/i, 'yarn'],
  [/\b(tech\b|technolog|software|websites?\b|web design|apps?\b|computer|it support)/i, 'laptop'], [/\b(paint|arts?\b|artist|design|mural|decor)/i, 'brush'], [/\b(dent|teeth|tooth|smile)/i, 'tooth'],
  [/\b(solar|sun\b|sunny|sunshine|summer|beach)/i, 'sun'],
]
export function guessArt(text: string): Illustration | null {
  for (const [re, id] of GUESS) if (re.test(text)) return id
  return null
}
