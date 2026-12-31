/**
 * Site quality: questions before the first draft, no invented addresses, richer cloud drafts, and
 * the layout fixes found on the live Spoke & Chain test (doubled prices, orphan cards, stray links,
 * clip-art hero).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ASK_FIRST, buildSiteMessages, COMPACT_DRAFT, JUST_BUILD, RICH_DRAFT } from '../../src/intelligence/site/builder.ts'
import { dataIssues, normalizeTurnShape, parseBuilderTurn, SCHEMA_GUIDE, type SiteDocument } from '../../src/intelligence/site/document.ts'
import { SITE_SYSTEM_PROMPT } from '../../src/intelligence/site/prompt.ts'
import { renderSite } from '../../src/intelligence/site/renderer.ts'
import { builderTurnSchema } from '../../src/intelligence/site/schema.ts'
import { bikeDoc } from './helpers.ts'

const doc = (): SiteDocument => JSON.parse(JSON.stringify(bikeDoc()))

test('an invented street address or postcode is rejected; one the user typed is fine', () => {
  const d = doc()
  d.page.sections[d.page.sections.length - 1].body = 'Visit us at 12 Railway Street, Leeds LS1 4AB.'
  const issues = dataIssues(d, [], 'A bike repair shop in Leeds.')
  assert.equal(issues.filter(i => i.startsWith('invented address')).length, 2)
  assert.deepEqual(dataIssues(d, [], 'We are at 12 Railway Street, Leeds LS1 4AB'), [])
  d.page.sections[d.page.sections.length - 1].body = 'Come by the Leeds workshop on Saturday.'
  assert.deepEqual(dataIssues(d, [], 'bike shop'), [])
})

test('questions before the first draft: parsed, limited, and in the format guide and schema', () => {
  const ok = parseBuilderTurn({ kind: 'clarify', question: 'A few quick questions:', questions: [{ ask: 'Which services?', options: ['Tune-ups', 'Repairs'] }, { ask: 'Opening hours?', options: [] }] })
  assert.ok(ok.ok && ok.turn.kind === 'clarify' && ok.turn.questions?.length === 2)
  assert.equal(parseBuilderTurn({ kind: 'clarify', question: 'x', questions: Array.from({ length: 5 }, () => ({ ask: 'q', options: [] })) }).ok, false)
  assert.equal(parseBuilderTurn({ kind: 'clarify', question: 'x', questions: [{ ask: 'q', options: ['a'.repeat(80)] }] }).ok, false)
  assert.equal(parseBuilderTurn({ kind: 'clarify', question: 'x', questions: [{ ask: 'q', options: [], extra: 1 }] }).ok, false)
  assert.ok(parseBuilderTurn({ kind: 'clarify', question: 'Which city?' }).ok, 'a plain question still works')
  assert.match(SCHEMA_GUIDE, /"questions"/)
  assert.match(builderTurnSchema(false), /"questions"/)
})

test('the first message asks; answers, "just build it" and small models build', () => {
  const ask = buildSiteMessages(null, 'A site for a bike shop', '(none)', [], false, true)[1].content
  assert.ok(ask.includes(ASK_FIRST) && ask.includes(RICH_DRAFT))
  const build = buildSiteMessages(null, 'My answers: tune-ups', '(none)', [{ role: 'user', text: 'bike shop' }, { role: 'assistant', text: 'Questions' }], false, false)[1].content
  assert.ok(!build.includes(ASK_FIRST) && build.includes(RICH_DRAFT))
  const small = buildSiteMessages(null, 'A site for a bike shop', '(none)', [], true, false)[1].content
  assert.ok(small.includes(COMPACT_DRAFT) && !small.includes(RICH_DRAFT) && !small.includes(ASK_FIRST))
  for (const t of ['Just build it with what I gave you.', 'skip the questions', 'build it now', 'please make it']) assert.ok(JUST_BUILD.test(t), t)
  for (const t of ['Make a website for a bike shop', 'We build custom frames']) assert.ok(!JUST_BUILD.test(t), t)
})

test('the instructions forbid invented facts, generic slogans and prices in tags', () => {
  assert.match(SITE_SYSTEM_PROMPT, /never invent facts: no street addresses/)
  // Live 2026-12-22 (ramen bar): "18-hour broth", "walk-in only", "closed Mondays so our team can rest".
  assert.match(SITE_SYSTEM_PROMPT, /no made-up\s+methods or claims/)
  assert.match(SITE_SYSTEM_PROMPT, /made-up policies \(bookings, appointments, walk-ins/)
  assert.match(SITE_SYSTEM_PROMPT, /faq: only questions the person's own words answer/)
  assert.match(SITE_SYSTEM_PROMPT, /never a price/)
  assert.match(SITE_SYSTEM_PROMPT, /"link" only to the hero and the final call to action/)
})

test('layout: one price per card, even grids, no stray links, the real offer instead of clip art', () => {
  const d = doc()
  d.page.sections.push({ id: 'visit', kind: 'contact', heading: 'Visit', layout: 'centered', body: 'Walk in any time we are open.' } as SiteDocument['page']['sections'][number])
  const offer = { id: 'prices', kind: 'pricing', heading: 'Prices', layout: 'cards', link: { label: 'Book', targetId: 'visit' }, items: [
    { title: 'Tune-up', body: 'Full check.', tag: '£45', price: '£45', unit: 'per bike' },
    { title: 'Puncture fix', body: 'Patch or tube.', tag: 'Same day', price: '£12', unit: 'per tyre' },
    { title: 'Wheel truing', body: 'Straight wheels.' },
    { title: 'Brakes', body: 'Pads and cables.' },
  ] } as SiteDocument['page']['sections'][number]
  d.page.sections.splice(1, 0, offer)
  d.page.sections[2] = { ...d.page.sections[2], link: { label: 'Next', targetId: d.page.sections[3].id } }
  const html = renderSite(d)
  assert.equal((html.match(/>£45</g) ?? []).length, 3, 'on the card, in the hero panel and in the film; never as a tag too')
  assert.ok(html.includes('class="tag inline">Same day<'))
  assert.ok(html.includes('class="cards n-4"'))
  assert.ok(/class="hero-art [^"]*is-panel"/.test(html) && html.includes('<b>£12</b>'))
  assert.ok(!html.includes('>Next</a>'), 'a link that only jumps to the next section is dropped')
  assert.ok(html.includes('>Book</a>'), 'a link to the contact section stays')
})

test('questions never offer a form or online ordering, and drafts never mention one', async () => {
  const { SITE_SYSTEM_PROMPT } = await import('../../src/intelligence/site/prompt.ts')
  const { ASK_FIRST } = await import('../../src/intelligence/site/builder.ts')
  const t: any = { kind: 'clarify', question: 'A few quick questions:', questions: [{ ask: 'How would you like customers to contact you?', options: ['Phone number', 'Email address', 'Contact form on the site', 'Order online', 'Social media links'] }] }
  normalizeTurnShape(t)
  const r: any = parseBuilderTurn(t)
  assert.equal(r.ok, true)
  assert.deepEqual(r.turn.questions[0].options, ['Phone number', 'Email address', 'Social media links'])
  assert.match(SITE_SYSTEM_PROMPT, /never mention a form, online booking, ordering or payment the page doesn't have/)
  assert.match(ASK_FIRST, /never offer an answer it cannot do, such as a contact or booking form/)
})

const spokeDoc = () => {
  const t: any = { kind: 'create', assumptions: [], document: { schemaVersion: 1, name: 'Spoke & Chain', purpose: 'Bike repair shop', theme: { palette: 'warm', display: 'serif', density: 'airy', corners: 'soft' },
    page: { id: 'home', title: 'Spoke & Chain', description: 'Bike repairs.', sections: [
      { id: 'top', kind: 'hero', layout: 'split', heading: 'Keep your ride rolling.', body: 'Tune-ups and repairs on Canal Street.' },
      { id: 'what', kind: 'services', layout: 'cards', heading: 'What we do', items: [{ title: 'Basic Tune-up', body: 'Brakes and gears adjusted.', price: '$60', photo: 'a close-up of a bicycle chain being oiled' }, { title: 'Wheel Truing', body: 'Straight wheels.' }] },
      { id: 'how', kind: 'steps', layout: 'numbered', heading: 'How it works', items: [{ title: '1. Drop In', body: 'Come to Canal Street.' }, { title: 'Step 2: Ride away', body: 'Pick up your bike.' }] },
      { id: 'faq', kind: 'faq', layout: 'rows', heading: 'Questions From Our Cyclists', items: [
        { title: 'When are you open?', body: 'Monday to Saturday, 8 am – 6 pm.' },
        { title: 'Do I need an appointment?', body: 'No, just walk in during our hours.' },
        { title: 'What bikes do you service?', body: 'All road, mountain, hybrid, and commuter bikes.' }] },
      { id: 'visit', kind: 'contact', layout: 'centered', heading: 'Visit us', body: 'Stop by on Canal Street.' } ] } } }
  normalizeTurnShape(t)
  const r: any = parseBuilderTurn(t)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
  return r.turn.document as SiteDocument
}
const bikeSaid = 'Make a website for a bike repair shop called Spoke & Chain on Canal Street. We do tune-ups, flat tyre repairs, brake and gear servicing, and wheel truing. A basic tune-up is $60. Open Monday to Saturday, 8am to 6pm.'

test('FAQ answers stay only when they come from the person\'s own words', async () => {
  const { keepSupportedFaq } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  const notes = keepSupportedFaq(d, bikeSaid)
  const faq = d.page.sections.find(s => s.kind === 'faq')!
  assert.deepEqual(faq.items!.map(i => i.title), ['When are you open?'])
  assert.deepEqual(notes, ["Left out 2 FAQ answer(s) that weren't in your own words."])
  // Answers the person did give survive (the ramen test's takeaway and location answers).
  const ramen = spokeDoc()
  ramen.page.sections.find(s => s.kind === 'faq')!.items = [{ title: 'Is takeaway available?', body: 'Yes, takeaway is available for all of our menu items.' }, { title: 'Where are you?', body: 'We are located on Harbor Street.' }]
  assert.deepEqual(keepSupportedFaq(ramen, 'A ramen shop on Harbor Street. Takeaway available.'), [])
  // An FAQ with nothing supported goes when the page has room.
  const none = spokeDoc()
  assert.deepEqual(keepSupportedFaq(none, 'A bike shop.').length, 1)
  assert.equal(none.page.sections.some(s => s.kind === 'faq'), false)
})

test('step titles lose their own numbers; long FAQ headings show as FAQ; card names are not captions', async () => {
  const { imageSlots } = await import('../../src/intelligence/site/renderer.ts')
  const d = spokeDoc()
  assert.deepEqual(d.page.sections.find(s => s.kind === 'steps')!.items!.map(i => i.title), ['Drop In', 'Ride away'])
  const html = renderSite(d)
  assert.match(html, /<a href="#faq">FAQ<\/a>/)
  const slot = imageSlots(d).find(s => s.key === 'what/0')!
  assert.equal(slot.prompt, 'basic tune-up, a close-up of a bicycle chain being oiled, for bike repair shop')
  assert.doesNotMatch(slot.prompt, /Spoke/)
})

test('em dashes and leading boast words are tidied out of the copy', async () => {
  const { tidyCopy } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  d.highlights = ['Fast flat-tyre fixes', 'Precise wheel truing', 'Daily commuter care']
  d.page.sections[4].body = 'Just stop by\u2014no phone or email needed.'
  d.page.sections[1].items![1].title = 'Expert Wheel Truing'
  tidyCopy(d, bikeSaid)
  assert.deepEqual(d.highlights, ['Flat-tyre fixes', 'Wheel truing', 'Daily commuter care'])
  assert.equal(d.page.sections[4].body, 'Just stop by, no phone or email needed.')
  assert.equal(d.page.sections[1].items![1].title, 'Wheel Truing')
  assert.doesNotMatch(renderSite(d), /\u2014/)
  // A word the person used themselves stays.
  const q = spokeDoc()
  q.highlights = ['Quick fixes']
  tidyCopy(q, 'We do quick fixes for commuters.')
  assert.deepEqual(q.highlights, ['Quick fixes'])
})

// From the live Muddy Paws test: a true answer with an invented claim tacked on, and puffery mid-sentence.
const dogSaid = "Make a website for a dog grooming salon called Muddy Paws on Elm Road. We offer full grooms, bath and brush, nail trims, and puppy's first groom. A full groom for a small dog is $55. Open Tuesday to Saturday, 9am to 4pm. Call us on 555-0142 to book."

test('an FAQ answer is cut back to what the person said, not dropped whole', async () => {
  const { keepSupportedFaq } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  d.page.sections.find(s => s.kind === 'faq')!.items = [
    { title: 'Where are you located?', body: 'Muddy Paws is on Elm Road, easy to find with plenty of parking.' },
    { title: 'Do you groom puppies?', body: 'Yes, we offer a special first\u2011groom for puppies to get them comfortable with grooming.' },
    { title: 'What are your opening hours?', body: 'We are open Tuesday to Saturday, 9 am \u2013 4 pm. We also have a comfy waiting lounge with free coffee.' },
    { title: 'How can I book an appointment?', body: 'Call us at 555\u20110142 to reserve a time.' }]
  const notes = keepSupportedFaq(d, dogSaid)
  const bodies = d.page.sections.find(s => s.kind === 'faq')!.items!.map(i => i.body)
  assert.deepEqual(bodies, [
    'Muddy Paws is on Elm Road.',
    'Yes, we offer a special first\u2011groom for puppies to get them comfortable with grooming.',
    'We are open Tuesday to Saturday, 9 am \u2013 4 pm.',
    'Call us at 555\u20110142 to reserve a time.'])
  assert.deepEqual(notes, ['Cut 2 FAQ answer(s) back to what you told me.'])
})

test('puffery goes from labels and sentences unless the person used the word', async () => {
  const { tidyCopy } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  d.highlights = ['Experienced groomers on Elm Road', 'Gentle grooming for every breed']
  d.page.description = 'Professional dog grooming on Elm Road. Premium shampoo for every coat.'
  d.page.sections[1].items![1].body = 'A thorough bath with premium shampoo and an expert trim.'
  d.page.sections[1].items![0].body = 'Precise nail trimming to keep paws comfortable.'
  tidyCopy(d, dogSaid)
  assert.deepEqual(d.highlights, ['Groomers on Elm Road', 'Grooming for every breed'])
  assert.equal(d.page.description, 'Dog grooming on Elm Road. Shampoo for every coat.')
  assert.equal(d.page.sections[1].items![1].body, 'A thorough bath with shampoo and a trim.')
  assert.equal(d.page.sections[1].items![0].body, 'Nail trimming to keep paws comfortable.')
  const own = spokeDoc()
  own.page.description = 'A premium salon.'
  tidyCopy(own, 'We are a premium salon.')
  assert.equal(own.page.description, 'A premium salon.')
})

// From the live Needle & Hem test: both of the model's replies failed on shape alone.
test('a layout name sent as the section type is put back; a banner without a headline gets one', () => {
  const t: any = { kind: 'create', assumptions: [], document: { schemaVersion: 1, name: 'Needle & Hem', purpose: 'Clothing alterations shop', theme: { palette: 'ink', display: 'serif', density: 'airy', corners: 'soft' }, page: { id: 'home', title: 'Needle & Hem', description: 'Clothing alterations on Market Lane.', sections: [
    { id: 'hero', kind: 'split', heading: 'Alterations on Market Lane', body: 'Hemming and more.' },
    { id: 'services', kind: 'cards', heading: 'Our Alterations', items: [{ title: 'Trouser Hemming', body: 'Hems.', price: '$18' }, { title: 'Taking In', body: 'Fit.' }] },
    { id: 'steps', kind: 'numbered', heading: 'How It Works', items: [{ title: 'Visit', body: 'Come in.' }, { title: 'Collect', body: 'Pick up.' }] },
    { id: 'questions', kind: 'rows', heading: 'Questions', items: [{ title: 'When are you open?', body: 'Monday to Friday.' }] },
    { id: 'visit-us', kind: 'centered', heading: 'Visit Needle & Hem', body: 'Call 555-0188.' }] } } }
  const notes = normalizeTurnShape(t)
  assert.deepEqual(t.document.page.sections.map((s: any) => `${s.kind}/${s.layout}`), ['hero/split', 'services/cards', 'steps/numbered', 'faq/rows', 'contact/centered'])
  assert.ok(notes.includes('Fixed 5 section type(s) the model mixed up with their layouts.'))
  assert.equal(parseBuilderTurn(t).ok, true)

  const u: any = JSON.parse(JSON.stringify(t))
  u.document.page.sections[0] = { id: 'hero', kind: 'hero', layout: 'split', eyebrow: 'Needle & Hem on Market Lane', body: 'Alterations.' }
  normalizeTurnShape(u)
  assert.equal(u.document.page.sections[0].heading, 'Needle & Hem on Market Lane')
  assert.equal(u.document.page.sections[0].eyebrow, undefined)
  assert.equal(parseBuilderTurn(u).ok, true)
  const w: any = JSON.parse(JSON.stringify(t))
  w.document.page.sections[0] = { id: 'hero', kind: 'hero', layout: 'split', body: 'Alterations.' }
  normalizeTurnShape(w)
  assert.equal(w.document.page.sections[0].heading, 'Needle & Hem')
})

const needleSaid = 'Make a website for a clothing alterations shop called Needle & Hem on Market Lane. We do hemming, taking in, zip replacement and wedding dress alterations. Trouser hemming is $18. Open Monday to Friday, 10am to 6pm, and Saturday 10am to 2pm. Phone 555-0188.'

test('invented staff, vague promises, praise-only highlights and stray badges are tidied out', async () => {
  const { tidyCopy } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  d.highlights = ['Hemming', 'Zip replacement', 'Wedding dress perfection', 'Market Lane location']
  const svc = d.page.sections[1].items!
  svc[0].tag = 'Standard'
  svc[1].tag = 'Hemming'
  svc[0].body = 'Replace broken or missing zippers quickly and discreetly.'
  const steps = d.page.sections.find(s => s.kind === 'steps')!.items!
  steps[0].body = 'Our skilled seamstresses complete the work with precision.'
  steps[1].body = 'Then our team members check it, and we call you.'
  tidyCopy(d, needleSaid)
  assert.deepEqual(d.highlights, ['Hemming', 'Zip replacement', 'Market Lane location'])
  assert.equal(svc[0].tag, undefined)
  assert.equal(svc[1].tag, 'Hemming')
  assert.equal(svc[0].body, 'Replace broken or missing zippers.')
  assert.equal(steps[0].body, 'We complete the work.')
  assert.equal(steps[1].body, 'Then we check it, and we call you.')
  // The person's own words stay.
  const own = spokeDoc()
  own.page.sections.find(s => s.kind === 'steps')!.items![0].body = 'Our tailors finish it quickly.'
  tidyCopy(own, 'Our tailors finish alterations quickly.')
  assert.equal(own.page.sections.find(s => s.kind === 'steps')!.items![0].body, 'Our tailors finish it quickly.')
})

const bookSaid = "Make a website for Harbor Lane Books, a used bookshop at 14 Harbor Lane in Portsmouth. We buy and sell secondhand books, mostly fiction, local history and kids' books. Open Tuesday to Sunday, 10am to 6pm. Saturday story time for kids at 11am. Trade-in credit is 25% of the cover price."

test('an added state, extra list items, curated shelves, invented settings and no-phone claims are tidied out', async () => {
  const { tidyCopy } = await import('../../src/intelligence/site/document.ts')
  const d = spokeDoc()
  const hero = d.page.sections[0]
  hero.eyebrow = 'Portsmouth, New Hampshire'
  const svc = d.page.sections[1]
  svc.body = 'Explore our curated secondhand shelves or bring in your own books for store credit.'
  const items = svc.items!
  items[0].body = 'Browse our ever-changing selection of used novels, classic literature, and contemporary stories.'
  items[1].body = 'Discover regional histories, archives, and Portsmouth stories collected from our community.'
  const last = d.page.sections[d.page.sections.length - 1]
  last.body = 'We invite you to visit us in person at 14 Harbor Lane, Portsmouth. Open Tuesday to Sunday, 10am to 6pm. No online orders or phone calls needed, just drop by the shop.'
  const steps = d.page.sections.find(s => s.kind === 'steps')!.items!
  steps[0].body = 'Join us every Saturday at 11am for kids\' story time in a cozy corner.'
  hero.body = "Secondhand fiction, local history, and kids' books for readers of all ages."
  items[1].title = 'Kids'
  const kids = { ...items[1], body: 'Find picture books, early readers, and stories for children and young readers.' }
  items.push(kids)
  tidyCopy(d, bookSaid)
  assert.equal(hero.eyebrow, 'Portsmouth')
  // A list item with any of the person's words stays: real facts are never cut.
  assert.equal(hero.body, "Secondhand fiction, local history, and kids' books for readers of all ages.")
  assert.equal(kids.body, 'Find picture books and stories for children and young readers.')
  assert.equal(svc.body, 'Explore our secondhand shelves or bring in your own books for store credit.')
  assert.equal(items[0].body, 'Browse our selection of used novels and contemporary stories.')
  assert.equal(items[1].body, 'Discover regional histories and Portsmouth stories.')
  assert.equal(last.body, 'We invite you to visit us in person at 14 Harbor Lane, Portsmouth. Open Tuesday to Sunday, 10am to 6pm.')
  assert.equal(steps[0].body, 'Join us every Saturday at 11am for kids\' story time.')
  // The person's own list, state and words stay.
  const own = spokeDoc()
  own.page.sections[0].eyebrow = 'Portsmouth, New Hampshire'
  own.page.sections[1].body = 'We sell fiction, local history, and kids\' books. No phone orders, just walk in.'
  tidyCopy(own, 'A bookshop in Portsmouth, New Hampshire selling fiction, local history and kids books. No phone orders, just walk in.')
  assert.equal(own.page.sections[0].eyebrow, 'Portsmouth, New Hampshire')
  assert.equal(own.page.sections[1].body, 'We sell fiction, local history, and kids\' books. No phone orders, just walk in.')
})

test('a stray field on a section is dropped instead of failing the draft, and a layout name in it is used', () => {
  const t: any = { kind: 'create', assumptions: [], document: { schemaVersion: 1, name: 'Harbor Lane Books', purpose: 'Used bookshop', theme: { palette: 'warm', display: 'serif', density: 'airy', corners: 'soft' },
    page: { id: 'home', title: 'Harbor Lane Books', description: 'A used bookshop.', sections: [
      { id: 'hero', kind: 'hero', layout: 'split', heading: 'Harbor Lane Books', body: 'Secondhand books on Harbor Lane.' },
      { id: 'hours', kind: 'text', editorial: 'editorial', mood: 'calm', heading: 'Open Tuesday to Sunday', body: '10am to 6pm.' },
      { id: 'visit', kind: 'contact', layout: 'centered', heading: 'Visit us', body: 'At 14 Harbor Lane.' } ] } } }
  const notes = normalizeTurnShape(t)
  const sec = t.document.page.sections[1]
  assert.equal('editorial' in sec || 'mood' in sec, false)
  assert.ok(notes.some((n: string) => /Ignored 2 field/.test(n)))
  const r: any = parseBuilderTurn(t)
  assert.equal(r.ok, true, JSON.stringify(!r.ok && r.issues))
})
