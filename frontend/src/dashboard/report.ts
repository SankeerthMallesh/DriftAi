/**
 * What the dashboard says about a website. Every figure is counted from the page itself: no traffic,
 * no estimates and no made-up numbers. Pure functions, so each one can be tested by hand.
 */
import { POSTCODE_RE, STREET_RE, type SectionKind, type SiteDocument } from '../intelligence/site/document.ts'

export type Kind = SectionKind | 'page'
export interface Part { id: string; kind: Kind; heading: string; main: number; list: number }
/** What the finished page's code holds. Read from the HTML without running it. */
export interface Facts {
  title: string; description: string; lang: string; viewport: boolean; h1: number; images: number; noAlt: number
  emptyLinks: number; actions: number; phoneOrEmail: boolean; bytes: number
}
export interface SitePage { name: string; parts: Part[]; facts: Facts; text: string; offers: number; answers: number; about: boolean; firstAction: boolean }

export const GROUPS = ['Search', 'Reading', 'Offer', 'Contact', 'Trust', 'Access', 'Phones'] as const
export type Group = typeof GROUPS[number]
/** `ok` is null when it can't be judged on this page. */
export interface Check { id: string; group: Group; ok: boolean | null; name: string; say: string; fix: string }

export const wordsIn = (s: string): number => s.match(/[\p{L}\p{N}][\p{L}\p{N}’'.,$%-]*/gu)?.length ?? 0
const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`

const HOURS = /\b(?:mon|tues?|wed(?:nes)?|thurs?|fri|sat(?:ur)?|sun)(?:day)?s?\b|\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b|\bopen (?:daily|every day|24)|\bby appointment\b/i
const FILLER = /lorem ipsum|\[(?:your|insert|add)[^\]]{0,40}\]|your (?:business|company) name|example\.com|\b555-01\d\d\b/i
/** Sentences that end. A heading or a price on its own is not one. */
export function sentenceLength(text: string): number | null {
  const list = text.split(/(?<=[.!?])\s+|\n+/).map(wordsIn).filter(n => n >= 4)
  return list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length * 10) / 10 : null
}

/** One page of a Drift website, with the facts read from its finished code. */
export function pageOf(doc: SiteDocument, facts: Facts): SitePage {
  const sections = doc.page.sections
  const text = sections.flatMap(s => [s.eyebrow, s.heading, s.body, ...(s.items ?? []).flatMap(i => [i.title, i.body, i.price])]).filter(Boolean).join('\n')
  return {
    name: doc.name, facts, text,
    parts: sections.map(s => ({ id: s.id, kind: s.kind, heading: s.heading, main: wordsIn([s.eyebrow, s.heading, s.body].filter(Boolean).join(' ')), list: (s.items ?? []).reduce((n, i) => n + wordsIn(`${i.title} ${i.body} ${i.price ?? ''}`), 0) })),
    offers: sections.filter(s => s.kind === 'services' || s.kind === 'pricing').reduce((n, s) => n + (s.items?.length ?? 0), 0),
    answers: sections.filter(s => s.kind === 'faq').reduce((n, s) => n + (s.items?.length ?? 0), 0),
    about: sections.some(s => s.kind === 'text' || s.kind === 'gallery' || s.kind === 'steps'),
    firstAction: !!sections[0]?.link,
  }
}

export function checksFor(p: SitePage): Check[] {
  const f = p.facts, total = p.parts.reduce((n, s) => n + s.main + s.list, 0), avg = sentenceLength(p.text)
  const long = p.parts.filter(s => s.main > 90), filler = p.text.match(FILLER)?.[0]
  const c = (id: string, group: Group, ok: boolean | null, name: string, say: string, fix = ''): Check => ({ id, group, ok, name, say, fix: ok === false ? fix : '' })
  return [
    c('title', 'Search', f.title.length >= 10 && f.title.length <= 65, 'Page title', f.title ? `It is ${many(f.title.length, 'letter')} long.` : 'There is no title.', 'Write a title of 10 to 65 letters with your business name and what you do.'),
    c('description', 'Search', f.description.length >= 50 && f.description.length <= 170, 'Search description', f.description ? `It is ${many(f.description.length, 'letter')} long.` : 'There is none.', 'Write one or two sentences, 50 to 170 letters. Search results show them under your title.'),
    c('h1', 'Search', f.h1 === 1, 'One main heading', `The page has ${many(f.h1, 'main heading')}.`, 'Keep exactly one main heading.'),
    c('place', 'Search', STREET_RE.test(p.text) || POSTCODE_RE.test(p.text) || /\b(?:serving|based in|located in|visit us (?:in|at)|delivery (?:in|across|to))\s+[A-Z]/.test(p.text), 'Where you are', 'Looks for an address or the area you serve.', 'Add your address, or say which area you serve. People search by place.'),
    c('sentences', 'Reading', avg === null ? null : avg <= 20, 'Short sentences', avg === null ? 'There are no full sentences to measure.' : `They average ${avg} words.`, 'Split the long ones. Aim for 20 words or fewer.'),
    c('blocks', 'Reading', long.length === 0, 'No long blocks', long.length ? `“${long[0].heading}” runs to ${long[0].main} words.` : 'Every section is quick to read.', 'Cut the section to 90 words, or turn part of it into a list.'),
    c('enough', 'Reading', total >= 80, 'Enough to go on', `The page has ${many(total, 'word')}.`, 'Say more about what you do. Under 80 words leaves visitors guessing.'),
    c('offer', 'Offer', p.offers >= 2, 'What you sell', p.offers ? `It lists ${many(p.offers, 'thing')}.` : 'Nothing is listed.', 'Add a list with at least two things people can buy or book.'),
    c('price', 'Offer', /[$£€]\s?\d|\bfree\b/i.test(p.text), 'A price', 'Looks for at least one price, or the word Free.', 'Show one real price, even a starting one.'),
    c('first', 'Offer', p.firstAction, 'A first step', p.firstAction ? 'The top of the page has a button.' : 'The top of the page has no button.', 'Add a button to the first section, such as “See the menu”.'),
    c('reach', 'Contact', f.phoneOrEmail, 'A way to reach you', f.phoneOrEmail ? 'It gives a phone number, email address or form.' : 'No phone number, email address or form was found.', 'Add a phone number or an email address.'),
    c('hours', 'Contact', HOURS.test(p.text), 'When you are open', 'Looks for days or times.', 'Add your opening days and times.'),
    c('contact', 'Contact', p.parts.some(s => s.kind === 'contact' || s.kind === 'cta' || /contact|visit|find us|book|get in touch/i.test(s.heading)), 'A closing section', 'Looks for a contact, visit or booking section.', 'End with a section that tells people how to get in touch.'),
    c('about', 'Trust', p.about, 'Who you are', p.about ? 'It says something about the business.' : 'No section is about you or how you work.', 'Add a short section about who runs it or how it works.'),
    c('answers', 'Trust', p.answers >= 2, 'Questions answered', p.answers ? `It answers ${many(p.answers, 'question')}.` : 'It answers no questions.', 'Answer two things customers always ask.'),
    c('filler', 'Trust', !filler, 'No sample text', filler ? `“${filler}” is still there.` : 'No leftover sample text was found.', 'Replace it with your own words.'),
    c('alt', 'Access', f.images ? f.noAlt === 0 : null, 'Pictures described', !f.images ? 'There are no pictures.' : f.noAlt ? `${f.noAlt} of ${many(f.images, 'picture')} ${f.noAlt === 1 ? 'has' : 'have'} no description.` : 'Every picture has one.', 'Describe each picture for people who can’t see it.'),
    c('lang', 'Access', !!f.lang, 'Language set', f.lang ? `It is set to “${f.lang}”.` : 'It is not set.', 'Set the page language. Screen readers rely on it.'),
    c('links', 'Access', f.emptyLinks === 0, 'Links that work', f.emptyLinks ? `${many(f.emptyLinks, 'link')} ${f.emptyLinks === 1 ? 'goes' : 'go'} nowhere.` : 'No link is empty.', 'Point every link at something, or remove it.'),
    c('phone', 'Phones', f.viewport, 'Fits a phone', f.viewport ? 'It is set up for small screens.' : 'It is missing the setting that fits it to phones.', 'Add a viewport setting to the page.'),
    c('size', 'Phones', f.bytes <= 1_500_000, 'Quick to load', f.bytes < 1_000_000 ? `The file is ${Math.max(1, Math.round(f.bytes / 1024)).toLocaleString('en-US')} KB.` : `The file is ${(f.bytes / 1_048_576).toFixed(1)} MB.`, 'Use smaller pictures. Phones on slow networks will wait.'),
  ]
}

export interface Score { passed: number; judged: number; percent: number }
export function scoreOf(checks: Check[]): Score {
  const judged = checks.filter(c => c.ok !== null).length, passed = checks.filter(c => c.ok).length
  return { passed, judged, percent: judged ? Math.round(passed / judged * 100) : 0 }
}
const MACHINES: Group[] = ['Search', 'Access', 'Phones']
/** Two views of the same checks: what search engines and devices need, and what a visitor needs. */
export const machineScore = (c: Check[]) => scoreOf(c.filter(x => MACHINES.includes(x.group)))
export const visitorScore = (c: Check[]) => scoreOf(c.filter(x => !MACHINES.includes(x.group)))
export const byGroup = (c: Check[]) => GROUPS.map(group => { const own = c.filter(x => x.group === group && x.ok !== null); const passed = own.filter(x => x.ok).length; return { group, passed, open: own.length - passed } })

const TOPIC: Record<Kind, string> = { hero: 'Introduction', text: 'About', services: 'What you sell', steps: 'How it works', pricing: 'What you sell', faq: 'Questions', gallery: 'Gallery', cta: 'Contact', contact: 'Contact', page: 'Page' }
/** Where the words go, biggest first: at most three topics and the rest. Percentages always add up to 100. */
export function shareOf(p: SitePage): { name: string; words: number; percent: number }[] {
  const sum = new Map<string, number>()
  for (const s of p.parts) { const name = s.kind === 'page' ? s.heading || 'Page' : TOPIC[s.kind]; sum.set(name, (sum.get(name) ?? 0) + s.main + s.list) }
  const all = [...sum].map(([name, words]) => ({ name, words })).filter(x => x.words > 0).sort((a, b) => b.words - a.words)
  const total = all.reduce((n, x) => n + x.words, 0)
  if (!total) return []
  const shown = all.length > 4 ? [...all.slice(0, 3), { name: 'Everything else', words: all.slice(3).reduce((n, x) => n + x.words, 0) }] : all
  const raw = shown.map(x => ({ ...x, percent: Math.floor(x.words / total * 100), rest: x.words / total * 100 % 1 }))
  let left = 100 - raw.reduce((n, x) => n + x.percent, 0)
  for (const x of [...raw].sort((a, b) => b.rest - a.rest)) if (left-- > 0) x.percent++
  return raw.map(({ name, words, percent }) => ({ name, words, percent }))
}

/** Ordinary silent reading, 230 words a minute. */
export const readingSeconds = (p: SitePage) => Math.round(p.parts.reduce((n, s) => n + s.main + s.list, 0) / 230 * 60)
