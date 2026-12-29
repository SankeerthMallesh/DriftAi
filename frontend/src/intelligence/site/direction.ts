/**
 * A starting direction for each new draft, so two businesses (or two tries for the same one) don't
 * open on the same page. Small models copy the first option of every list they are shown: on a real
 * GPU three different businesses all came back "ocean, serif, airy". This picks a different look and
 * running order each time and offers it as a suggestion; the person's own words always come first.
 *
 * It varies what the renderer can already do. It does not add new kinds of section or new layouts.
 */
import { DENSITIES, DISPLAYS, CORNERS, PALETTES, type SiteDocument } from './document.ts'

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  // One more mix, so neighbouring seeds don't give neighbouring answers.
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return (h ^ (h >>> 13)) >>> 0
}

/** Looks that suit words people use about their business. Checked in order; the first match limits the choice. */
const MOODS: ReadonlyArray<[RegExp, ReadonlyArray<(typeof PALETTES)[number]>]> = [
  [/\b(?:calm|quiet|spacious|serene|gentle|trustworth\w*|clean)\b/i, ['ocean', 'paper', 'forest']],
  [/\b(?:bold|fun|loud|energetic|retro|colou?rful|playful)\b/i, ['ember', 'warm', 'rose', 'midnight']],
  [/\b(?:minimal|modern|serious|professional|sleek)\b/i, ['ink', 'midnight', 'paper']],
  [/\b(?:warm|cozy|cosy|handmade|homely|rustic|friendly)\b/i, ['warm', 'paper', 'rose', 'ember']],
  [/\b(?:earthy|natural|garden|plant|outdoor|eco)\w*\b/i, ['forest', 'paper', 'warm']],
  [/\b(?:elegant|luxur\w*|refined|wedding)\b/i, ['rose', 'ink', 'paper', 'midnight']],
]
const COLOUR_NAMED = /\b(?:red|blue|green|yellow|purple|pink|black|white|gr[ae]y|brown|orange|gold|navy|teal|dark|light|pastel|neon|colou?rs?)\b/i

const SUBJECTS: ReadonlyArray<[RegExp, ReadonlyArray<(typeof PALETTES)[number]>, string, string]> = [
  [/\b(?:sourdough|bread|bakery|baker|pastr(?:y|ies)|cafe|café|coffee)\b/i, ['paper','warm'], 'serif', 'an editorial food story: signature product first, then the actual named menu or range, a short story only from supplied details, and practical visiting information if given; avoid a dark technology hero or generic service steps'],
  [/\b(?:photograph\w*|artist|portfolio|design studio|gallery)\b/i, ['ink','paper','rose'], 'serif', 'a portfolio-first composition: gallery of the named work or clearly labeled illustration placeholders, an understated introduction and a concise contact section'],
  [/\b(?:account\w*|bookkeep\w*|law|consult\w*|finance|tax)\b/i, ['ink','paper','ocean'], 'sans', 'an editorial professional page: centered lead with clear value, service rows for supplied services, and practical details; no fabricated credentials or pricing'],
  [/\b(?:repair|mechanic|bicycle|bike|plumb\w*|electrician|car)\b/i, ['ink','paper','warm'], 'sans', 'a practical service-led site: strong specific heading, named repair types in readable rows, provided service area and contact details; steps only if supplied'],
  [/\b(?:yoga|wellness|garden|plant|florist|spa)\b/i, ['paper','rose','forest'], 'serif', 'a calm spacious editorial page, with a subject-specific illustration, offerings described only from the brief, and no invented benefits or schedules'],
]
const ORDERS = [
  'hero, services as rows, a text section in the split layout, contact',
  'hero, a text section in the editorial layout, services as cards, call to action',
  'hero, services as rows, a centered text section, contact',
  'hero, a gallery, services as rows, contact',
  'hero, a split text section, services as rows, questions they answered, call to action',
] as const

export interface Direction { palette: string; display: string; density: string; corners: string; hero: string; order: string }

export function directionFor(userText: string, seed: string, avoid: SiteDocument | null = null): Direction {
  const h = hash(`${userText.trim().toLowerCase()}|${seed}`)
  const pick = <T>(list: ReadonlyArray<T>, salt: number): T => list[hash(`${h}:${salt}`) % list.length]
  const subject = SUBJECTS.find(([re]) => re.test(userText))
  const mood = MOODS.find(([re]) => re.test(userText))?.[1]
  const overlap = subject && mood ? subject[1].filter(p=>mood.includes(p)) : []
  const fits: ReadonlyArray<string> = overlap.length ? overlap : mood ?? subject?.[1] ?? ['paper','ink','warm','rose','ocean']
  const palettes = fits.filter(p => p !== avoid?.theme.palette)
  const heroes = ['split', 'centered', 'editorial', 'image-led'].filter(x => x !== avoid?.page.sections[0]?.layout)
  return {
    palette: pick(palettes.length ? palettes : PALETTES, 1),
    display: !avoid && subject && pick([true,true,false],8) ? subject[2] : pick(DISPLAYS.filter(x => x !== avoid?.theme.display), 2),
    density: pick(DENSITIES, 3),
    corners: pick(CORNERS, 4),
    hero: pick(heroes, 5),
    order: subject?.[3] ?? pick(ORDERS, 6),
  }
}

/** One or two sentences for the prompt. Colours are left alone when the person named one. */
export function directionNote(userText: string, seed: string, avoid: SiteDocument | null = null): string {
  const d = directionFor(userText, seed, avoid)
  const look = COLOUR_NAMED.test(userText) ? `${d.display} type, ${d.density}, ${d.corners} corners` : `the ${d.palette} palette, ${d.display} type, ${d.density}, ${d.corners} corners`
  return `For a fresh look, start from ${look}, a ${d.hero} hero, and this order: ${d.order}. Change any of it where the user's words or facts ask for something else, and leave out a section you have no facts for.`
}
