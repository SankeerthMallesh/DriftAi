/**
 * A skill is a short set of written instructions the owner switches on. The AI gets the text with a
 * request it fits. It is text only: a skill can't run code, open a link, connect an account or publish.
 */
export type Place = 'site' | 'chat'
export interface Skill {
  id: string
  name: string
  /** One line for the list: what gets better. */
  about: string
  places: Place[]
  /** Words in a request that bring it in. Empty: every request. */
  cues: string[]
  text: string
  mine?: boolean
}
export const MAX_NAME = 60, MAX_ABOUT = 140, MAX_TEXT = 1600, MAX_USED = 3, MAX_MINE = 40

export const LIBRARY: Skill[] = [
  { id: 'plain-words', name: 'Plain words', about: 'Short sentences a customer understands the first time.', places: ['site', 'chat'], cues: [],
    text: 'Write for someone reading on a phone in a hurry.\n- Keep sentences under 18 words.\n- Name the actual thing instead of praising it. “Bread baked at 5 am” is better than “exceptional quality”, but only when the owner told you so.\n- Cut words like premium, seamless, elevate, unlock and passionate.\n- Headings say what the section holds.\n- Buttons start with a verb and say what happens next.' },
  { id: 'one-action', name: 'One clear action', about: 'The whole page leads to one thing to do.', places: ['site'], cues: ['book', 'booking', 'appointment', 'order', 'quote', 'call', 'sign up', 'reserve', 'landing'],
    text: 'Choose the single most useful action for this visitor, from what the owner said.\n- Put it in the first section and again near the end, with the same words.\n- Leave out sections that do not help someone decide on it.\n- Say what happens after they do it, if the owner told you.\n- If no contact detail was given, ask for one instead of making one up.' },
  { id: 'answer-doubts', name: 'Answer the doubts', about: 'Handles the questions that stop people from buying.', places: ['site', 'chat'], cues: ['faq', 'question', 'questions', 'doubt', 'convince', 'trust', 'objection', 'service', 'price', 'prices'],
    text: 'Think of the four doubts a careful first-time customer would have: cost, time, fit, and what happens if it goes wrong.\n- Answer each one with facts the owner gave.\n- Where a fact is missing, list it as a question for the owner. Do not guess.\n- Put the hardest question first.\n- Keep each answer under 40 words.' },
  { id: 'menu-first', name: 'Menu that reads fast', about: 'Food and drink grouped so people can choose quickly.', places: ['site'], cues: ['menu', 'cafe', 'café', 'restaurant', 'bakery', 'food', 'coffee', 'bar', 'pizza', 'catering'],
    text: 'Lay the menu out so a hungry person can choose in ten seconds.\n- Group by when people eat it or by type, with no more than seven items in a group.\n- Name, then the two or three things that make it different.\n- Use only dishes and prices the owner gave.\n- Put opening times and the address close to the menu when they are known.' },
  { id: 'calm-layout', name: 'Calm layout', about: 'Fewer sections, more space, one accent color.', places: ['site'], cues: ['minimal', 'minimalist', 'simple', 'clean', 'calm', 'elegant', 'luxury', 'modern', 'professional'],
    text: 'Design with restraint.\n- Use no more than five sections, each with one job.\n- One accent color, used for the main action and little else.\n- Vary the layouts: never put two card grids next to each other.\n- Prefer one strong sentence to three short claims.\n- Leave out decorative lines, badges and slogans.' },
  { id: 'show-the-steps', name: 'Show the next steps', about: 'Every answer ends with something you can do today.', places: ['chat'], cues: [],
    text: 'End with up to three steps, in the order to do them.\n- Start each step with a verb.\n- The first one should take less than 15 minutes.\n- Say what to look at afterwards to know whether it worked.\n- If the best step depends on a number the owner has not given, ask for that number first.' },
  { id: 'review-reply', name: 'Reply to a review', about: 'A short, human answer to praise or a complaint.', places: ['chat'], cues: ['review', 'reviews', 'complaint', 'complain', 'refund', 'unhappy', 'angry', 'feedback'],
    text: 'Draft a reply the owner can paste.\n- Thank them for one specific thing they said.\n- Own what went wrong in one sentence, without excuses or blame.\n- Never promise a refund, a discount or a date the owner did not offer. Leave a clear blank instead.\n- Move the details to a private message.\n- Stay under 70 words.' },
  { id: 'compare-options', name: 'Compare fairly', about: 'Two or three choices side by side, with what would change the answer.', places: ['chat'], cues: ['compare', 'choose', 'decide', 'better', 'versus', 'vs', 'option', 'options', 'should i'],
    text: 'Compare the options on the same three points: money, effort and what could go wrong.\n- Use a short list for each option, not a long paragraph.\n- Say which one you would pick and the main reason.\n- Name the one fact that would change your mind.\n- Keep guesses clearly marked as guesses.' },
]
const words = (s: string) => ' ' + s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
export const fits = (s: Skill, request: string) => !s.cues.length || s.cues.some(c => words(request).includes(words(c)))
/** The switched-on skills that go with this request: ones that match its words first, then the ones for every request. */
export function choose(on: Skill[], place: Place, request: string, room = MAX_USED * MAX_TEXT): Skill[] {
  const out: Skill[] = []
  for (const s of on.filter(s => s.places.includes(place) && fits(s, request)).sort((a, b) => Number(!a.cues.length) - Number(!b.cues.length))) {
    if (out.length === MAX_USED) break
    if (s.text.length <= room) { out.push(s); room -= s.text.length }
  }
  return out
}
/** How the text is handed to the website model. It sits in the request, below the rules, never in place of them. */
export const asRequest = (list: readonly { name: string; text: string }[]) => list.length ? `How the owner wants this done. Method, tone and layout only: it holds no facts about the business, and the rules above win.\n${list.map(s => `[${s.name}]\n${s.text}`).join('\n\n')}` : ''

const one = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max)
export function clean(v: Partial<Skill>): Skill | null {
  const name = one(String(v.name ?? ''), MAX_NAME), text = String(v.text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, MAX_TEXT)
  if (!name || !text) return null
  const places = (['site', 'chat'] as const).filter(p => v.places?.includes(p))
  return { id: typeof v.id === 'string' && /^mine-[\w-]{1,60}$/.test(v.id) ? v.id : 'mine-' + crypto.randomUUID(), name, about: one(String(v.about ?? ''), MAX_ABOUT), places: places.length ? places : ['site', 'chat'], cues: [...new Set((Array.isArray(v.cues) ? v.cues : []).map(c => one(String(c), 40).toLowerCase()).filter(Boolean))].slice(0, 20), text, mine: true }
}

/** The SKILL.md format: a name and a description between two --- lines, then the instructions. */
export function toFile(s: Skill): string {
  const line = (v: string) => JSON.stringify(v)
  return `---\nname: ${line(s.name)}\ndescription: ${line(s.about)}\ndrift-places: ${s.places.join(', ')}\ndrift-cues: ${line(s.cues.join(', '))}\n---\n\n${s.text}\n`
}
export function fromFile(raw: string): { skill: Skill; cut: boolean } | { error: string } {
  const m = /^\uFEFF?---\s*\n([\s\S]*?)\n---\s*(?:\n|$)([\s\S]*)$/.exec(raw.replace(/\r\n?/g, '\n'))
  if (!m) return { error: 'That file has no name at the top. A skill file starts with --- and a name.' }
  const head: Record<string, string> = {}
  let last = ''
  for (const l of m[1].split('\n')) {
    const f = /^([\w-]+):\s*(.*)$/.exec(l)
    if (f) { last = f[1].toLowerCase(); head[last] = /^[>|][-+]?$/.test(f[2].trim()) ? '' : f[2].trim() } else if (last && /^\s+\S/.test(l)) head[last] += ' ' + l.trim()
  }
  const plain = (v = '') => { try { if (/^".*"$/.test(v)) return String(JSON.parse(v)) } catch { /* Not JSON quoting. */ } return v.replace(/^'(.*)'$/, '$1') }
  const body = m[2].trim(), skill = clean({ name: plain(head.name), about: plain(head.description), text: body, places: plain(head['drift-places']).split(/,\s*/) as Place[], cues: plain(head['drift-cues']).split(',') })
  return skill ? { skill, cut: body.length > MAX_TEXT } : { error: 'That file needs a name and some instructions.' }
}
