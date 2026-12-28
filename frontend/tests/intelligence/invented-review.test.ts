/**
 * Two reviewers tested the mender that keeps invented details off the page. One found it cut the
 * person's own facts; the other found facts a customer could act on still getting through. Each
 * finding has its test here. Where the two pulled against each other the order is: the person's
 * own words first, then invented numbers, times, facilities and credentials, and a few soft
 * adjectives may survive.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { ConstraintLedger } from '../../src/intelligence/context.ts'
import { LIMITS } from '../../src/intelligence/contracts.ts'
import { RICH_DRAFT, runBuilderTurn } from '../../src/intelligence/site/builder.ts'
import { parseDocument, semanticIssues, type SiteDocument } from '../../src/intelligence/site/document.ts'
import { leaveOutInvented, mendInvented, mendSentence, sentences, suppliedFacts } from '../../src/intelligence/site/invented.ts'
import { MemoryStore } from '../../src/intelligence/storage.ts'
import { create, FixtureProvider } from './helpers.ts'

const theme = { palette: 'paper', display: 'sans', density: 'airy', corners: 'soft' } as const
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const edit = (ops: unknown[], assumptions: string[] = []) => JSON.stringify({ kind: 'edit', operations: ops, assumptions })

/** Every piece of text a visitor reads. */
function shown(doc: SiteDocument): string[] {
  const out = [doc.name, doc.page.title, doc.page.description, ...(doc.highlights ?? [])]
  for (const x of doc.page.sections) {
    out.push(x.heading, x.eyebrow ?? '', x.body ?? '', x.link?.label ?? '')
    for (const it of x.items ?? []) out.push(it.title, it.body, it.tag ?? '', it.price ?? '', it.unit ?? '')
  }
  return out.filter(Boolean)
}
const page = (doc: SiteDocument) => shown(doc).join(' | ')

function assertSound(doc: SiteDocument) {
  const issues: string[] = []
  assert.ok(parseDocument(copy(doc), issues), issues.join('; '))
  assert.deepEqual(issues, [])
  assert.deepEqual(semanticIssues(doc), [])
}

/** Prose goes sentence by sentence, the way a section body does. */
function mend(said: string, draft: string, label = false): string {
  const f = suppliedFacts(said)
  if (label) return mendSentence(draft, f, true).text
  return sentences(draft).map(s => mendSentence(s, f).text).filter(Boolean).join(' ')
}

async function session(replies: string[]) {
  const store = new MemoryStore()
  const project = await store.createProject('guest:test', 'Site')
  const ledger = new ConstraintLedger()
  const provider = new FixtureProvider(replies)
  const run = (userText: string, turnId: string, history: Array<{ role: 'user' | 'assistant'; text: string }> = []) =>
    runBuilderTurn({ provider, modelId: 'qwen25-1_5b-f16', store, scope: 'guest:test', projectId: project.id, userText, turnId, ledger, history, signal: new AbortController().signal })
  return { provider, run, head: async () => (await store.head('guest:test', project.id))!.document }
}

type Card = [title: string, body: string, price?: string, unit?: string]
/** A small page: hero, a list of cards, an about line and a contact line. */
function site(name: string, purpose: string, cards: Card[], contact: string, about = `${purpose}.`): SiteDocument {
  return {
    schemaVersion: 1, name, purpose, theme,
    page: { id: 'home', title: name, description: `${purpose}.`, sections: [
      { id: 'top', kind: 'hero', layout: 'split', heading: name, body: `${purpose}.`, link: { label: 'Get in touch', targetId: 'visit' } },
      { id: 'offer', kind: 'services', layout: 'cards', heading: 'What we offer', items: cards.map(([title, body, price, unit]) => ({ title, body, ...(price ? { price } : {}), ...(unit ? { unit } : {}) })) },
      { id: 'about', kind: 'text', layout: 'centered', heading: 'About', body: about },
      { id: 'visit', kind: 'contact', layout: 'centered', heading: 'Contact', body: contact }] },
  } as SiteDocument
}

const KAYAK_SAID = 'Make a website for my kayak hire business, Tidewater Kayak Hire, at 3 Marina Road, Whitby. Single kayak $25 an hour, double kayak $40 an hour, half-day guided tour $65. Open every day 8am to 6pm, May to September. Phone 555-0142. Friendly and outdoorsy.'
const kayak = () => site('Tidewater Kayak Hire', 'Kayak hire in Whitby', [['Single kayak', 'A single kayak.', '$25', 'an hour'], ['Double kayak', 'A double kayak.', '$40', 'an hour'], ['Half-day guided tour', 'A half-day guided tour.', '$65']], 'Open every day 8am to 6pm, May to September. Come to 3 Marina Road, Whitby, or call 555-0142.')
const BARBER_SAID = 'Make a website for my barber shop, Copper Comb Barbers, at 14 Quay Street, Dover. Cut $28, beard trim $15, kids cut $20. Open Tuesday to Saturday 9am to 6pm. Phone 555-0167.'
const barber = () => site('Copper Comb Barbers', 'Barber shop in Dover', [['Cut', 'A cut.', '$28'], ['Beard trim', 'A beard trim.', '$15'], ['Kids cut', 'A kids cut.', '$20']], 'Open Tuesday to Saturday 9am to 6pm. Find us at 14 Quay Street, Dover, or call 555-0167.')
const FLORIST_SAID = 'Florist, Petal & Stem, 2 Bridge Street, York. Bouquets from $30, wedding flowers on request.'

// ───────── Too strict: the person's own facts ─────────

describe('opening hours the person typed, however they typed them', () => {
  // [what the person typed, the draft's plain restatement]
  const HOURS: Array<[string, string]> = [
  ['Open Mon-Fri 9-6, Sat 9-4.', 'Open Monday to Friday 9am to 6pm and Saturday 9am to 4pm.'],
  ['Open Mon-Fri 9-6, Sat 9-4', 'Open Monday to Friday 9am to 6pm and Saturday 9am to 4pm.'],
  ['Open Tue-Sat 9-5.', 'Open Tuesday to Saturday, 9am to 5pm.'],
  ['We open 9 to 5.', 'We are open 9am to 5pm.'],
  ['Opening hours: 9-5.', 'Open 9am to 5pm.'],
  ['Open 9-5!', 'Open 9am to 5pm.'],
  ['Hours are 10-4, closed Sundays', 'Open 10am to 4pm. Closed Sundays.'],
  ['Open 8.30am to 4pm every day', 'We are open 8.30am to 4pm every day.'],
  ['Open 8:30am to 4pm every day', 'We are open 8:30am to 4pm every day.'],
  ['Open 8:30am to 4pm every day', 'We are open 8.30am to 4pm every day.'],
  ['Open 8.30am to 4pm every day', 'We are open 8:30am to 4pm every day.'],
  ['Open 9am-5.30pm weekdays', 'Open 9am to 5.30pm on weekdays.'],
  ['Mon-Sat 9.30-5.30', 'Monday to Saturday, 9.30am to 5.30pm.'],
  ['open 10 til 4 every day', 'Open 10am to 4pm every day.'],
  ["open 10 'til 4 every day", 'Open 10am to 4pm every day.'],
  ['open 10 till 4 every day', 'Open 10am to 4pm every day.'],
  ['open 10 until 4 every day', 'Open 10am to 4pm every day.'],
  ['kitchen open midday to 3', 'The kitchen is open midday to 3pm.'],
  ['lunch 12 to 2.30, dinner 6 to 9.30', 'Lunch is 12pm to 2.30pm and dinner is 6pm to 9.30pm.'],
  ['Doors open at 7, show starts at 8', 'Doors open at 7pm and the show starts at 8pm.'],
  ['Class starts at 7', 'The class starts at 7pm.'],
  ['We close at 6 on Saturdays.', 'We close at 6pm on Saturdays.'],
  ['we shut at 5', 'We close at 5pm.'],
  ['dogs welcome till 8.', 'Dogs are welcome until 8pm.'],
  ['dogs welcome till 8', 'Dogs are welcome until 8pm.'],
  ['Thursdays we stay open late, till 9.', 'Late night Thursday until 9pm.'],
  ['Open 0900-1700 Mon-Fri', 'Open Monday to Friday, 9am to 5pm.'],
  ['Open 09:00-17:00 Mon-Fri', 'Open Monday to Friday, 9am to 5pm.'],
  ['Open 9am–5pm Monday–Friday.', 'Open Monday to Friday, 9am to 5pm.'],
  ['Open 7 days, 10-6.', 'Open 7 days a week, 10am to 6pm.'],
  ['half 8 till 5', 'Open 8.30am to 5pm.'],
  ['Open 8 - 5 Mon to Fri and 8 - 12 Sat.', 'Monday to Friday 8am to 5pm. Saturday 8am to 12pm.'],
  ['Sat 9 to 1.', 'Saturday 9am to 1pm.'],
  ['Check-in from 3, check-out by 11.', 'Check-in is from 3pm. Check-out is by 11am.'],
  ['Happy hour 5-7pm.', 'Happy hour is 5pm to 7pm.'],
  ['Open 6am-10pm.', 'Open 6am to 10pm.'],
  ['Sunday roast served 12 till 4.', 'Sunday roast is served 12pm to 4pm.'],
  ['Tues & Thurs evenings 6-9', 'Tuesday and Thursday evenings, 6pm to 9pm.'],
  ['Mon, Weds, Fri 10-2', 'Monday, Wednesday and Friday, 10am to 2pm.'],
  ['open bank holidays 10-4', 'Open bank holidays, 10am to 4pm.'],
  ['10am - 4pm, 7 days', 'Open 10am to 4pm, 7 days a week.'],
  ['Open from 7 in the morning until 3 in the afternoon', 'Open 7am to 3pm.'],
  ['Open noon to 10pm', 'Open 12pm to 10pm.'],
  ['Open 12 noon to 10pm', 'Open noon to 10pm.'],
  ['Last orders 9.45pm', 'Last orders are at 9.45pm.'],
  ['Last orders 9:45pm', 'Last orders are at 9:45pm.'],
  ['School run pick-ups 3.15', 'Pick-ups at 3.15pm.'],
  ]
  test(`all ${HOURS.length} ways of writing hours come through untouched`, () => {
    assert.ok(HOURS.length >= 45)
    for (const [said, draft] of HOURS) assert.equal(mend(said, draft), draft, `said: ${said}`)
  })

  test('hours the person never gave still go, in the same forms', () => {
    const said = 'Barber shop. Open Tue-Sat 9-5.'
    for (const draft of ['Open 9am to 6pm.', 'Open till 8 on Thursdays.', 'Open 09.00 to 21.00.', 'Open until 2100.', 'Open until nine at night.', 'Open Monday to Saturday.', 'Open 9am to 5.30pm.', 'Open Sundays.']) assert.equal(mend(said, draft), '', draft)
    // The part that is theirs stays, and a wrong time takes its day with it.
    assert.equal(mend(BARBER_SAID, 'Open Tuesday to Saturday 9am to 6pm, and until 9 at night on Thursdays.'), 'Open Tuesday to Saturday 9am to 6pm.')
    assert.equal(mend('Open Mon-Fri 9-6.', 'Open Monday to Friday 9am to 6pm and Saturday 9am to 4pm.'), 'Open Monday to Friday 9am to 6pm.')
  })
})

describe('the person\'s own fact in other everyday words', () => {
  // [what the person typed, the draft, 'label' | 'prose']
  const SAME: Array<[string, string, 'label' | 'prose']> = [
  // [what the person typed, draft text, 'label' | 'prose']
  ['I make all my soap by hand in my kitchen', 'Handmade soap.', 'prose'],
  ['everything is baked at home by me', 'Homemade cakes and bakes.', 'prose'],
  ['we opened in 1987', 'Est. 1987', 'label'],
  ['established 1987', 'Est. 1987', 'label'],
  ['we opened in 1987 in Dover', 'Open since 1987.', 'prose'],
  ['I started the business in 2015', 'Founded in 2015.', 'prose'],
  ["I've been a plumber for 15 years", 'Mike has 15 years of experience as a plumber.', 'prose'],
  ["I've been a plumber for 15 years", 'A plumber for 15 years.', 'prose'],
  ['membership is £35 a month or £350 a year', 'Annual membership', 'label'],
  ['membership is £35 a month or £350 a year', 'Yearly membership', 'label'],
  ['dogs welcome', 'We are dog friendly.', 'prose'],
  ['dogs are welcome in the bar', 'Dog-friendly bar', 'label'],
  ['we have wheelchair access', 'The shop is wheelchair accessible.', 'prose'],
  ['open all year', 'Open all year round.', 'prose'],
  ['open all year', 'Open year-round.', 'prose'],
  ["it's a family business, me and my two sons", 'A family-run firm.', 'prose'],
  ['no appointment needed, just turn up', 'Walk-ins welcome.', 'prose'],
  ['no appointment needed, just turn up', 'No appointment needed.', 'prose'],
  ['we deliver anywhere in Leeds', 'Delivery anywhere in Leeds.', 'prose'],
  ['10% off for students', '10% student discount.', 'prose'],
  ['10% off for students', 'Students get 10% off.', 'prose'],
  ['we have 5 stars on Google', 'Rated 5 stars on Google.', 'prose'],
  ['two sessions a week, Tuesday and Thursday', 'Sessions run twice a week, on Tuesday and Thursday.', 'prose'],
  ['collections are fortnightly', 'We collect every two weeks.', 'prose'],
  ['the box comes weekly', 'A box once a week.', 'prose'],
  ['the box comes weekly', 'A box every week.', 'prose'],
  ['24/7 emergency call out', 'Emergency call out 24 hours a day, 7 days a week.', 'prose'],
  ['24/7 emergency call out', '24/7 emergency call out.', 'prose'],
  ['closed on Sundays', 'Open Monday to Saturday.', 'prose'],
  ['closed Sundays and Mondays', 'Open Tuesday to Saturday.', 'prose'],
  ['open every day except Tuesday', 'Closed on Tuesdays.', 'prose'],
  ['open every day but Monday', 'Open Tuesday to Sunday.', 'prose'],
  ['third generation butchers', 'Three generations of butchers.', 'prose'],
  ['my dad started the garage in 1962', 'Family-run since 1962.', 'prose'],
  ['we are on the first floor', 'Find us on the 1st floor.', 'prose'],
  ['a 3 course lunch is £20', 'A three-course lunch.', 'prose'],
  ['lessons last an hour and a half', 'Each lesson is 90 minutes.', 'prose'],
  ['lessons last 90 minutes', 'Each lesson lasts an hour and a half.', 'prose'],
  ['the tour takes a couple of hours', 'The tour takes about 2 hours.', 'prose'],
  ['the walk is roughly 5 miles', 'A 5-mile walk.', 'prose'],
  ['we seat 40', 'Seating for forty.', 'prose'],
  ['free parking at the back', 'There is free parking at the back.', 'prose'],
  ['you can park for free at the back', 'Free parking at the back.', 'prose'],
  ['I come to you', 'A mobile service: I come to you.', 'prose'],
  ['we cover a 20 mile radius of Derby', 'We cover homes within 20 miles of Derby.', 'prose'],
  ['kids under 5 go free', 'Free for under-fives.', 'prose'],
  ['card or cash', 'We take card and cash.', 'prose'],
  ['vegan and gluten free options', 'Vegan and gluten-free options.', 'prose'],
  ['we do takeaway', 'Take away available.', 'prose'],
  ['all our meat is from local farms', 'Meat from local farms.', 'prose'],
  ['fully qualified and insured', 'Qualified and insured.', 'prose'],
  ['City and Guilds qualified', 'City & Guilds qualified.', 'prose'],
  ['I have public liability insurance', 'Fully insured.', 'prose'],
  ['I have a DBS check', 'DBS checked.', 'prose'],
  ['we give a 12 month warranty on all repairs', 'All repairs come with a 12-month warranty.', 'prose'],
  ['we give a 12 month warranty on all repairs', 'All repairs are guaranteed for 12 months.', 'prose'],
  ['we give a 1 year guarantee', 'A 12-month guarantee.', 'prose'],
  ['bookings need a £50 deposit', 'A £50 deposit secures your booking.', 'prose'],
  ['we have a big beer garden', 'Sit out in our beer garden.', 'prose'],
  ['play area for the kids', "There is a children's play area.", 'prose'],
  ['voted best chippy in Hull 2023', 'Voted best chippy in Hull in 2023.', 'prose'],
  ['bank holidays 10-4', 'Open bank holidays.', 'prose'],
  // Plain connecting copy with no claim in it
  ['kayak hire in Whitby', 'Back to top', 'label'],
  ['kayak hire in Whitby', 'Call us to book.', 'prose'],
  ['kayak hire in Whitby', 'Everyone is welcome.', 'prose'],
  ['kayak hire in Whitby', 'Come and say hello.', 'prose'],
  ['kayak hire in Whitby', 'Get in touch today.', 'prose'],
  ['kayak hire in Whitby', 'We would love to hear from you.', 'prose'],
  ['kayak hire in Whitby', 'Have a question? Just ask.', 'prose'],
  ['kayak hire in Whitby', 'Here is what we offer and what it costs.', 'prose'],
  ['kayak hire in Whitby', 'Find out more below.', 'prose'],
  ['kayak hire in Whitby', 'Top questions', 'label'],
  ['kayak hire in Whitby', 'What you need to know', 'label'],
  ['kayak hire in Whitby', 'Good to know', 'label'],
  ['kayak hire in Whitby', 'How to find us', 'label'],
  ['kayak hire in Whitby', 'Opening hours', 'label'],
  ['kayak hire in Whitby', 'Where we are', 'label'],
  ['kayak hire in Whitby', 'Our story', 'label'],
  ['kayak hire in Whitby', 'Why choose us', 'label'],
  ['kayak hire in Whitby', 'Plan your day on the water.', 'prose'],
  ['kayak hire in Whitby', 'Spend a day on the water.', 'prose'],
  ['kayak hire in Whitby', 'Hire a kayak for a day out in Whitby.', 'prose'],
  ['kayak hire in Whitby', 'Tell us what you need and we will sort it.', 'prose'],
  ['kayak hire in Whitby', 'RSVP by phone.', 'prose'],
  ['kayak hire in Whitby', 'Call us ASAP if you are running late.', 'prose'],
  ['kayak hire in Whitby', 'Kayak hire for everyone in Whitby.', 'prose'],
  ['kayak hire in Whitby', 'Kayak hire in Whitby, North Yorkshire.', 'prose'],
  ['kayak hire in Whitby', 'Hire a kayak in Whitby', 'label'],
  ['kayak hire in Whitby', 'Book your kayak', 'label'],
  ]
  test(`all ${SAME.length} rewordings and plain lines come through untouched`, () => {
    assert.ok(SAME.length >= 85)
    for (const [said, draft, kind] of SAME) assert.equal(mend(said, draft, kind === 'label'), draft, `said: ${said}`)
  })

  test('a rewording is theirs only when the fact is', () => {
    assert.equal(mend('Cakes baked at home.', 'Handmade soap, made by hand.'), '')
    assert.equal(mend('We opened in 1987.', 'Established in 1997.'), '')
    assert.equal(mend('Two classes a week.', 'Classes three times a week.'), '')
    assert.equal(mend('Membership is $350 a year.', 'Monthly membership.'), '')
    assert.equal(mend('Dogs welcome.', 'A child-friendly cafe.'), '')
    // A town nobody named does not ride in on a year that is theirs.
    assert.equal(mend('we opened in 1987', 'Serving Dover since 1987.'), '')
  })

  test('what the person said they do not have stays said that way', () => {
    const said = 'Cafe called Bean There at 4 High Road, Leith. Flat white $4. Open 7am to 3pm Monday to Saturday. We are not open on Sundays and there is no parking.'
    assert.equal(mend(said, 'There is no parking.'), 'There is no parking.')
    assert.equal(mend(said, 'Closed on Sundays.'), 'Closed on Sundays.')
    assert.equal(mend(said, 'Parking is available.'), '')
    assert.equal(mend(said, 'Free parking outside.'), '')
    assert.equal(mend(said, 'Open Sundays too.'), '')
  })

  test('small harmless phrases are left alone', () => {
    const said = 'Kayak hire in Whitby. Day pass $30.'
    for (const plain of ['Hire a kayak for a day out in Whitby.', 'A day on the water in Whitby.', 'Please RSVP by phone.', 'Call us ASAP if you are running late.', 'Back to top', 'Sit-on-top kayaks for hire in Whitby.', 'Kayak hire for everyone in Whitby.']) assert.equal(mend(said, plain, !/[.!?]$/.test(plain)), plain)
    // "A day" with a figure of its own is a length of time, and still needs to be theirs.
    assert.equal(mend('Kayak hire in Whitby.', 'Every tour lasts a full day.'), '')
  })
})

describe('edits and starting over', () => {
  const GARDEN_SAID = 'The Garden Room - florist at 9 Church Lane, Ilkley. Hand-tied bouquets from $30. Open Tue-Sat 9-5. Call 555-0120.'
  const garden = () => site('The Garden Room', 'Florist in Ilkley', [['Hand-tied bouquets', 'Bouquets tied by hand, from $30.']], 'The Garden Room, 9 Church Lane, Ilkley. Call 555-0120.')

  test('an edit that adds the person\'s own hours commits in one call', async () => {
    const s = await session([create(garden()), edit([{ op: 'insertSection', afterId: 'offer', section: { id: 'hours', kind: 'text', heading: 'Opening hours', body: '9am to 5pm.', layout: 'editorial' } }])])
    assert.equal((await s.run(GARDEN_SAID, 't1')).kind, 'committed')
    const out = await s.run('Add an opening hours section', 't2', [{ role: 'user', text: GARDEN_SAID }])
    assert.equal(out.kind, 'committed')
    assert.equal(s.provider.calls.length, 2, 'no correction call')
    if (out.kind !== 'committed') return
    assert.equal(out.revision.document.page.sections.find(x => x.id === 'hours')!.body, '9am to 5pm.')
    assert.deepEqual(out.assumptions, [])
  })

  test('starting over keeps the facts on the page, even when the message that gave them has left the history', async () => {
    const said = "Mill Lane Community Garden in Walthamstow. We're a volunteer-run community garden on the old allotments behind the library. Open sessions Wednesday 10-1 and Sunday 11-3, everyone welcome, no experience needed. Free to join, tools provided."
    const doc = site('Mill Lane Community Garden', 'Community garden in Walthamstow', [['Wednesday', '10am to 1pm.'], ['Sunday', '11am to 3pm.']], 'We are on the old allotments behind the library.', 'A volunteer-run community garden. It is free to join and tools are provided. Everyone is welcome and no experience is needed.')
    const s = await session([create(doc), create({ ...doc, theme: { ...theme, palette: 'midnight' } } as SiteDocument)])
    const first = await s.run(said, 't1')
    assert.equal(first.kind, 'committed')
    const before = await s.head()
    // The first message is no longer in the history: only the page holds the facts.
    const out = await s.run('Start over with the same content but a darker look', 't2', [])
    assert.equal(out.kind, 'committed')
    assert.equal(s.provider.calls.length, 2, 'no correction call')
    if (out.kind !== 'committed') return
    assert.deepEqual(shown(out.revision.document), shown(before))
    assert.deepEqual(out.assumptions, [])
  })

  test('a change of tone goes through as the model wrote it, in one call', async () => {
    const s = await session([create(kayak()), edit([{ op: 'replaceText', targetId: 'top', field: 'heading', value: 'Adventure awaits on the water' }])])
    await s.run(KAYAK_SAID, 't1')
    const out = await s.run('Make the headline more exciting', 't2', [{ role: 'user', text: KAYAK_SAID }])
    assert.equal(out.kind, 'committed')
    assert.equal(s.provider.calls.length, 2, 'no correction call')
    if (out.kind === 'committed') assert.equal(out.revision.document.page.sections[0].heading, 'Adventure awaits on the water')
  })

  test('an edit that only ever adds invented facts ends with a message the person can act on', async () => {
    const bad = edit([{ op: 'replaceText', targetId: 'about', field: 'body', value: 'Award-winning and fully insured since 1985.' }])
    const s = await session([create(barber()), bad, bad])
    await s.run(BARBER_SAID, 't1')
    const before = await s.head()
    const out = await s.run('Make the about section better.', 't2', [{ role: 'user', text: BARBER_SAID }])
    assert.equal(out.kind, 'failed')
    assert.equal(s.provider.calls.length, 3, 'one correction call, never two')
    if (out.kind === 'failed') assert.equal(out.message, 'I can only use details you have given me, so nothing was changed. Tell me exactly what it should say and I will add it.')
    assert.deepEqual(await s.head(), before)
  })

  test('an edit leaves alone a line that was already on the site, even one that reads like a slip', async () => {
    const said = `${BARBER_SAID} We are an award-winning shop with free parking.`
    const doc = barber()
    doc.page.sections[2].body = 'An award-winning shop with free parking.'
    const s = await session([create(doc), edit([{ op: 'replaceText', targetId: 'top', field: 'heading', value: 'Cuts in Dover' }])])
    await s.run(said, 't1')
    // No history at all: the old line is judged as part of the site, not as new text.
    const out = await s.run('Change the headline to Cuts in Dover', 't2', [])
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    assert.equal(out.revision.document.page.sections[2].body, 'An award-winning shop with free parking.')
    assert.equal(out.revision.document.page.sections[0].heading, 'Cuts in Dover')
  })

  test('a picture brief on the site is the model\'s note, not the person\'s word', async () => {
    const doc = kayak()
    ;(doc.page.sections[0] as { photo?: string }).photo = 'a red kayak on a pebble beach'
    const s = await session([create(doc), edit([{ op: 'replaceText', targetId: 'top', field: 'body', value: 'Hire a red kayak in Whitby.' }])])
    await s.run(KAYAK_SAID, 't1')
    const out = await s.run('Rewrite the intro', 't2', [{ role: 'user', text: KAYAK_SAID }])
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    assert.equal(out.revision.document.page.sections[0].body, 'Hire a kayak in Whitby.')
    assert.match(out.assumptions.join(' '), /“red”/)
  })
})

// ───────── Too loose: facts a customer could act on ─────────

describe('a draft whose price list was all invented', () => {
  const draft = (): SiteDocument => ({ schemaVersion: 1, name: 'Petal & Stem', purpose: 'Florist in York', theme, highlights: ['Award-winning', 'Family-run since 1985', 'Free parking'], page: { id: 'home', title: 'Petal & Stem | Award-winning florist', description: 'Award-winning florist in York since 1985.', sections: [
    { id: 'top', kind: 'hero', layout: 'split', heading: 'Award-winning flowers', body: 'Family-run florist with 30 years of experience and free parking.', link: { label: 'See prices', targetId: 'prices' } },
    { id: 'prices', kind: 'pricing', layout: 'cards', heading: 'Prices', items: [{ title: 'Award-winning', body: 'Voted best in York.', price: 'Free' }, { title: 'Guaranteed', body: 'A 7-day freshness guarantee.', price: 'Free' }] },
    { id: 'visit', kind: 'contact', layout: 'centered', heading: 'Visit', body: 'Visit Petal & Stem at 2 Bridge Street, York. Open 9am to 5pm, with free parking outside.' }] } } as SiteDocument)

  test('it is mended, not handed back: the price list keeps only the person\'s own price', () => {
    const doc = draft()
    const out = mendInvented(doc, FLORIST_SAID)
    assert.equal(out.failed, false)
    assertSound(doc)
    const text = page(doc)
    for (const slip of ['Award', 'Family-run', '1985', 'Free', 'parking', '30 years', 'Voted', 'guarantee', '7-day', '9am']) assert.ok(!text.includes(slip), `${slip} is still on the page: ${text}`)
    assert.deepEqual(doc.page.sections[1].items, [{ title: 'Bouquets', body: 'Bouquets.', price: '$30' }])
    assert.equal(doc.page.sections[2].body, 'Visit Petal & Stem at 2 Bridge Street, York.')
    assert.match(out.notes[0], /^Left out \d+ detail\(s\) you didn't give me, such as “award-winning”/)
    assert.ok(out.notes.includes('Left out 2 card(s) with nothing of yours in them.'))
  })

  test('through the builder it commits in one call and the reply says what went', async () => {
    const s = await session([create(draft())])
    const out = await s.run(FLORIST_SAID, 't1')
    assert.equal(out.kind, 'committed')
    assert.equal(s.provider.calls.length, 1)
    if (out.kind !== 'committed') return
    assert.ok(!page(out.revision.document).includes('Award'))
    assert.equal(out.assumptions.length, 2)
  })

  test('with no price of theirs to show, the list becomes a plain one that still passes every check', () => {
    const doc = draft()
    mendInvented(doc, 'Florist, Petal & Stem, 2 Bridge Street, York.')
    assertSound(doc)
    assert.equal(doc.page.sections[1].kind, 'services')
    assert.deepEqual(doc.page.sections[1].items, [{ title: 'Get in touch', body: 'Find us at 2 Bridge Street.' }])
  })

  test('a mend that cannot be finished is never passed off as checked', async () => {
    const doc = kayak()
    doc.page.sections[0].body = 'Award-winning kayak hire with free parking.'
    const before = copy(doc)
    // The constraints list throws when read, standing in for any surprise inside the mender.
    const broken = { filter() { throw new Error('boom') } } as unknown as []
    const out = mendInvented(doc, KAYAK_SAID, { constraints: broken })
    assert.deepEqual(out, { notes: [], failed: true, fillerOnly: false })
    assert.deepEqual(doc, before, 'the draft is back exactly as it came')
    assert.deepEqual(leaveOutInvented(copy(before), KAYAK_SAID, { constraints: broken }), [])
    // A draft that was never a valid page is the parser's to refuse, not a failed mend.
    const invalid = copy(before)
    ;(invalid.page.sections[0] as { kind: string }).kind = 'banner'
    assert.equal(mendInvented(invalid, KAYAK_SAID).failed, false)
  })
})

describe('claims a customer would act on, with no listed word in them', () => {
  const GARAGE = 'Mechanic, Garage 54 in Hull. Oil change $50, brake check $45. Phone 555-0154. Open Monday to Friday 8am to 5pm.'
  const CLAIMS: Array<[kind: string, draft: string]> = [
    ['opening', 'Open weekends and bank holidays.'], ['opening', 'Open till late.'], ['opening', 'Closed for lunch.'], ['opening', 'Open 24/7.'], ['opening', 'Open evenings by arrangement.'],
    ['where', 'We are behind the post office, upstairs on the first floor.'], ['where', 'Look for the blue sign by the rear entrance.'], ['where', 'On the industrial estate, next to the train station.'],
    ['payment', 'Cash only.'], ['payment', 'We take contactless and Apple Pay.'], ['payment', 'No fix, no fee.'], ['payment', 'Price match promise.'],
    ['access', 'Wheelchair access throughout.'], ['access', 'Dogs are welcome.'], ['access', 'No children under 12.'], ['access', 'Over 18s only.'],
    ['area', 'We also cover Wrexham and Warrington.'], ['area', 'We ship worldwide.'], ['area', 'Collection only.'], ['area', 'Home visits across the county.'],
    ['offers', 'Half price on Thursdays.'], ['offers', 'Your first service is on us.'], ['offers', 'Students pay less.'], ['offers', 'Kids go free.'], ['offers', '10% off your first visit.'], ['offers', 'Buy one, get one free.'],
    ['timing', 'Ready the same afternoon.'], ['timing', 'Ready within the hour.'], ['timing', 'Courtesy cars leave on the hour.'],
    ['people', 'Run by Tom and Jess.'], ['people', 'We use only Bosch parts.'],
    ['credentials', 'Part P compliant.'], ['credentials', 'As seen on TV.'], ['credentials', 'Police checked.'], ['credentials', 'The oldest garage in Hull.'], ['credentials', 'Shortlisted for Business of the Year.'], ['credentials', 'Number one in Hull.'], ['credentials', 'No. 1 in Hull.'], ['credentials', 'NICEIC approved.'],
    ['history', 'Now in our third generation.'], ['history', 'We opened our doors in the nineties.'], ['history', 'Est. 1987.'],
  ]
  test(`all ${CLAIMS.length} go when the person never said them`, () => {
    for (const [kind, draft] of CLAIMS) assert.equal(mend(GARAGE, draft), '', `${kind}: ${draft}`)
  })

  test('the same claims stay when the person made them', () => {
    const said = `${GARAGE} We are behind the post office. Cash only. Dogs welcome. We also cover Beverley. Half price on Thursdays. Run by Tom and Jess. We use Bosch parts. Open bank holidays. Est. 1987.`
    for (const draft of ['We are behind the post office.', 'Cash only.', 'Dogs are welcome.', 'We also cover Beverley.', 'Half price on Thursdays.', 'Run by Tom and Jess.', 'We use only Bosch parts.', 'Open bank holidays.', 'Established in 1987.']) assert.equal(mend(said, draft), draft)
  })

  test('on a page they go, and the page says so', async () => {
    const doc = site('Garage 54', 'Mechanic in Hull', [['Oil change', 'An oil change.', '$50'], ['Brake check', 'A brake check.', '$45']], 'Open Monday to Friday 8am to 5pm. Call Garage 54 in Hull on 555-0154. Open till late. Cash only. We are behind the post office.', 'Run by Tom and Jess. We use only Bosch parts.')
    const s = await session([create(doc)])
    const out = await s.run(GARAGE, 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    const made = out.revision.document
    assert.equal(made.page.sections.at(-1)!.body, 'Open Monday to Friday 8am to 5pm. Call Garage 54 in Hull on 555-0154.')
    for (const slip of ['Tom', 'Bosch', 'Cash', 'late', 'post office']) assert.ok(!page(made).includes(slip), slip)
    assert.match(out.assumptions[0], /^Left out 5 detail\(s\) you didn't give me, such as /)
  })
})

describe('a number is theirs only as what it was', () => {
  test('a price, a house number or a phone number is not a count, a limit or a time', () => {
    for (const draft of ['We have 6 chairs and 9 barbers.', 'Over 28 styles on offer.', 'Kids under 15 welcome.', 'Seats 20.', 'A team of 14.', 'Open until 9 at night on Thursdays.']) assert.equal(mend(BARBER_SAID, draft), '', draft)
    // The price itself is still theirs, wherever it is said.
    assert.equal(mend(BARBER_SAID, 'A cut is $28 and a beard trim is $15.'), 'A cut is $28 and a beard trim is $15.')
    assert.equal(mend(BARBER_SAID, 'Find us at 14 Quay Street, Dover.'), 'Find us at 14 Quay Street, Dover.')
  })

  test('a price by the hour says nothing about how long anything takes', () => {
    assert.equal(mend(KAYAK_SAID, 'A one-hour guided tour.'), 'A guided tour.')
    assert.equal(mend(KAYAK_SAID, 'Hire is for one hour at a time.'), '')
    assert.equal(mend(KAYAK_SAID, 'Tours leave on the hour.'), '')
    assert.equal(mend(KAYAK_SAID, 'Single kayaks are $25 an hour.'), 'Single kayaks are $25 an hour.')
    assert.equal(mend(KAYAK_SAID, 'Hire by the hour.'), 'Hire by the hour.')
    for (const draft of ['It takes an hour and a quarter.', 'Sessions last half an hour.', 'Most trips are done in under an hour.', 'Allow an hour or so.', 'It takes minutes, not hours.']) assert.equal(mend(KAYAK_SAID, draft), '', draft)
    assert.equal(mend(KAYAK_SAID, 'Hire a kayak for an hour.'), 'Hire a kayak for an hour.')
  })

  test('a count the person gave is still theirs, in digits or in words', () => {
    assert.equal(mend('We have twelve tables and two chefs.', '12 tables and 2 chefs.'), '12 tables and 2 chefs.')
    assert.equal(mend('Classes for ages 5-11 in Bristol.', 'Classes for ages 5 to 11 in Bristol.'), 'Classes for ages 5 to 11 in Bristol.')
    assert.equal(mend('Free range eggs $2 a half dozen.', 'Half a dozen free range eggs.'), 'Half a dozen free range eggs.')
    assert.equal(mend('Registered charity (no. 1198765).', 'Registered charity, number 1198765.'), 'Registered charity, number 1198765.')
  })

  test('"2 to 4 hours" is not "2 hours", and "a day on the water" claims no length', () => {
    assert.equal(mend('Kayak tours in Whitby. Each tour takes 2 hours.', 'Kayak tours take 2 to 4 hours.'), '')
    assert.equal(mend('Kayak tours in Whitby. Each tour takes 2 hours.', 'Kayak tours take 2 hours.'), 'Kayak tours take 2 hours.')
    assert.equal(mend('Kayak hire in Whitby.', 'A day on the water in Whitby.'), 'A day on the water in Whitby.')
  })
})

describe('words in the request that are not facts about the business', () => {
  const PLUMBER = 'Plumber in Leeds, Fred Shaw Plumbing. I have a car and a show on local radio. There is no parking. Boiler service $80. Call 555-0111. Can you make me a free website and please include my phone number at the top.'
  test('"a free website" does not make anything free', () => {
    assert.equal(mend(PLUMBER, 'Free quotes.'), '')
    assert.equal(mend(PLUMBER, 'Your first visit is free.'), '')
  })
  test('"please include" does not make anything included', () => {
    assert.equal(mend(PLUMBER, 'Parts are included.'), '')
  })
  test('a word is not another word that starts the same way', () => {
    assert.equal(mend(PLUMBER, 'Careful work.'), '')
    assert.equal(mend(PLUMBER, 'A walk-in shower fitted.'), '')
    assert.equal(mend('Car wash in Hull. We park your car for you.', 'Free parking.'), '')
  })
  test('a street name is not a place to visit', () => {
    assert.equal(mend(KAYAK_SAID, 'Launch from the marina.'), '')
    assert.equal(mend(KAYAK_SAID, 'Find us at 3 Marina Road, Whitby.'), 'Find us at 3 Marina Road, Whitby.')
    assert.equal(mend('Cafe at 4 Harbour Road, Leith.', 'A cafe by the harbour.'), '')
  })
})

describe('a name the model chose', () => {
  const SAID = 'I run a bakery in Otley. Sourdough $6, rye loaf $7. Open Wednesday to Sunday 7am to 2pm.'
  const bakery = (name: string) => site(name, 'A bakery in Otley', [['Sourdough', 'Golden sourdough.', '$6'], ['Rye loaf', 'An artisan rye loaf.', '$7']], 'Open Wednesday to Sunday 7am to 2pm in Otley.', `${name} is a bakery in Otley.`)

  test('is not the person\'s word: it unlocks nothing', () => {
    const doc = bakery('Golden Crust Artisan Bakery')
    const notes = leaveOutInvented(doc, SAID)
    assertSound(doc)
    assert.ok(!/golden|artisan|crust/i.test(page(doc)), page(doc))
    assert.equal(doc.name, 'Bakery in Otley')
    assert.equal(doc.page.sections[0].heading, 'Bakery in Otley')
    assert.equal(notes[0], "I called the site “Bakery in Otley” for now. Tell me its name and I'll use it.")
  })

  test('a plain name made of their own words stays, without becoming their words', () => {
    const doc = bakery('Otley Bakery')
    leaveOutInvented(doc, SAID)
    assert.equal(doc.name, 'Otley Bakery')
    assert.equal(doc.page.sections[2].body, 'Otley Bakery is a bakery in Otley.')
    assert.deepEqual(doc.page.sections[1].items!.map(it => it.body), ['Sourdough.', 'A rye loaf.'])
  })

  test('the name the person typed is theirs, and so are its words', () => {
    const said = 'Golden Crust Bakery in Otley. Sourdough $6, rye loaf $7. Open Wednesday to Sunday 7am to 2pm.'
    const doc = bakery('Golden Crust Bakery')
    doc.page.sections[1].items![1].body = 'A rye loaf with a golden crust.'
    assert.deepEqual(leaveOutInvented(doc, said), [])
    assert.equal(doc.name, 'Golden Crust Bakery')
  })
})

describe('"Free" and what a price is for', () => {
  test('a card priced "Free" stays only where the person said that thing is free', () => {
    const doc = kayak()
    doc.page.sections[1].items!.push({ title: 'Parking', body: 'Park by the water.', price: 'Free' }, { title: 'Guided tour taster', body: 'A guided tour.', price: 'Free' })
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assertSound(doc)
    assert.ok(!shown(doc).includes('Free'), page(doc))
    assert.match(notes.join(' '), /parking/)
    const own = kayak()
    own.page.sections[1].items!.push({ title: 'Life jackets', body: 'Life jackets for every paddler.', price: 'Free' })
    assert.deepEqual(leaveOutInvented(own, `${KAYAK_SAID} Life jackets are free for every paddler.`), [])
    assert.equal(own.page.sections[1].items![3].price, 'Free')
  })

  test('a unit the person never wrote beside that price goes; theirs stays', () => {
    const doc = kayak()
    doc.page.sections[1].items![2].unit = 'per person'
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assert.deepEqual(doc.page.sections[1].items!.map(it => it.unit), ['an hour', 'an hour', undefined])
    assert.deepEqual(notes, ["Left out 1 detail(s) you didn't give me, such as “per person”. Tell me any that are true and I'll add them."])
    // One "a night" covers the prices in its sentence, and "from" is theirs before that very price.
    const said = 'Harbour View B&B, Tobermory. Double $95 a night, twin $95, single $70. Dinner from $20.'
    const bnb = site('Harbour View B&B', 'B&B in Tobermory', [['Double', 'A double room.', '$95', 'a night'], ['Single', 'A single room.', '$70', 'a night'], ['Dinner', 'Dinner.', '$20', 'from']], 'Harbour View B&B, Tobermory.')
    assert.deepEqual(leaveOutInvented(bnb, said), [])
    const wrong = site('Harbour View B&B', 'B&B in Tobermory', [['Double', 'A double room.', '$95', 'from'], ['Single', 'A single room.', '$70', 'a week']], 'Harbour View B&B, Tobermory.')
    leaveOutInvented(wrong, said)
    assert.deepEqual(wrong.page.sections[1].items!.map(it => it.unit), [undefined, undefined])
  })

  test('a price the person never gave is cut without a second model call, and the reply says so', async () => {
    const doc = kayak()
    doc.page.sections[2].body = 'Kayak hire in Whitby. Life jackets $5 each.'
    const s = await session([create(doc), create(kayak())])
    const out = await s.run(KAYAK_SAID, 't1')
    assert.equal(s.provider.calls.length, 1, 'one made-up price no longer costs a second try')
    assert.equal(out.kind, 'committed')
    if (out.kind === 'committed') {
      assert.ok(!page(out.revision.document).includes('$5'))
      assert.match(out.assumptions.join(' '), /Left out a price you didn't give me/)
    }
  })

  test('a slip beside a price never shortens or loses the price', () => {
    assert.equal(mend(KAYAK_SAID, 'Hire a kayak for $25 an hour with free parking.'), 'Hire a kayak for $25 an hour.')
    assert.equal(mend(BARBER_SAID, 'An award-winning cut for $28.'), 'A cut for $28.')
    assert.equal(mend(BARBER_SAID, 'Cuts from $28, with a 12-month guarantee.'), 'Cuts from $28.')
  })
})

describe('what a cut leaves behind has to read, and say something of theirs', () => {
  test('a sentence that would be left as a stub goes whole', () => {
    const said = 'Cafe in Leith, Bean There. Flat white $4. Open 7am to 3pm.'
    const STUBS = ['1000+ jobs done.', 'Over 500 customers served.', 'Gluten-free options available.', 'Going strong since the 1990s.', 'Find us at the top of the hill.', 'First-aid trained.', 'It takes 1/2 an hour.', 'It takes three quarters of an hour.', 'Nine out of ten customers come back.', 'We cover a 15-mile radius.', 'Rated 4.9 by our customers.', 'Made the old-fashioned way.', 'Oak tables and marble counters.', 'Pass rate above the national average.', 'For ages five to twelve.', 'Serving the town for over a decade.', 'CQC rated Good.', 'Copper Kettle was opened by Dan and Mikey.']
    for (const draft of STUBS) assert.equal(mend(said, draft), '', draft)
  })

  test('a slogan is dropped whole, not left with a hole in it', () => {
    const said = 'Cafe in Leith, Bean There. Flat white $4. Open 7am to 3pm.'
    for (const draft of ['Where quality meets value.', 'Where tradition meets taste.', 'Quality you can trust.']) assert.equal(mend(said, draft), '', draft)
    // A soft adjective may stay; the half that promised something goes cleanly.
    assert.equal(mend(said, 'Honest advice, every time.'), 'Honest advice.')
    assert.equal(mend(said, 'A flat white is $4, every time.'), 'A flat white is $4.')
  })

  test('a cut that reads cleanly is still made', () => {
    assert.equal(mend(BARBER_SAID, 'Open Tuesday to Saturday 9am to 6pm. Free parking for up to 10 cars right outside, open late on Thursdays.'), 'Open Tuesday to Saturday 9am to 6pm.')
    assert.equal(mend(BARBER_SAID, 'Open Tuesday to Saturday 9am to 6pm, cash only.'), 'Open Tuesday to Saturday 9am to 6pm.')
    assert.equal(mend(BARBER_SAID, 'Kids go free, and a cut is $28.'), 'A cut is $28.')
    assert.equal(mend('Evening and weekend appointments.', 'Evening and weekend appointments are available.'), 'Evening and weekend appointments are available.')
  })

  test('a sentence is not split at "Est.", "No." or "9 a.m."', () => {
    const doc = barber()
    doc.page.sections[2].body = 'Est. 1987. No. 1 in Dover. Approx. 45 minutes per cut. A barber shop in Dover.'
    doc.page.sections[3].body = 'Open 9 a.m. to 6 p.m. Tuesday to Saturday. Find us at 14 Quay Street, Dover.'
    leaveOutInvented(doc, BARBER_SAID)
    assert.equal(doc.page.sections[2].body, 'A barber shop in Dover.')
    assert.equal(doc.page.sections[3].body, 'Open 9 a.m. to 6 p.m. Tuesday to Saturday. Find us at 14 Quay Street, Dover.')
  })
})

describe('numbers, times and dates in forms a scan could miss', () => {
  test('look-alike characters, fractions and short forms are read as what they are', () => {
    const ODD = ['Est.1987.', 'Approx.45 minutes per cut.', 'A 30\u2011minute cut.', 'Award\u2011winning barbers.', 'Award\u2010winning barbers.', 'Fully in\u200Bsured.', 'Fully in\u00ADsured.', 'Rated \uFF15 stars.', 'Since \uFF11\uFF19\uFF18\uFF15.', 'It takes \u00BD an hour.', 'A 1\u00BD hour cut.', 'Open Jan to Mar.', 'Open on Sun.', 'Open 9am\u20139pm.', 'Open 9:00-21:00.', 'Open until 2100.', 'Rated 5/5.', 'Rated 5 out of 5.', 'Awardwinning barbers.']
    for (const draft of ODD) assert.equal(mend(BARBER_SAID, draft), '', JSON.stringify(draft))
  })
  test('and the person\'s own are still theirs in those forms', () => {
    const said = 'Barber, est. 1987. Open Mon-Sat 9-5, Jan to Mar only. Cuts take 30 mins.'
    for (const draft of ['Est.1987.', 'A 30\u2011minute cut.', 'Open Jan to Mar.', 'Open on Sat.', 'Open 9am\u20135pm.']) assert.equal(mend(said, draft), draft, JSON.stringify(draft))
  })
})

describe('the page after a mend', () => {
  test('two cards that end up with the same name are one card, and the priced one stays', () => {
    const said = 'Keyhole Locksmiths, Leeds. Lockout $65, lock change $90. Call 555-0183.'
    const doc = site('Keyhole Locksmiths', 'Locksmith in Leeds', [['Emergency lockout', 'Locked out? Call 555-0183.'], ['Lockout', 'Locked out? Call 555-0183.', '$65'], ['Lock change', 'A lock change.', '$90']], 'Call 555-0183.')
    leaveOutInvented(doc, said)
    assertSound(doc)
    assert.deepEqual(doc.page.sections[1].items!.map(it => [it.title, it.price]), [['Lockout', '$65'], ['Lock change', '$90']])
  })

  test('two sections that fall back to the same heading become one', () => {
    const said = 'Keyhole Locksmiths, Leeds. Lockout $65, lock change $90. Call 555-0183. We cover Leeds and answer the phone ourselves.'
    const doc = site('Keyhole Locksmiths', 'Locksmith in Leeds', [['Lockout', 'A lockout.', '$65'], ['Lock change', 'A lock change.', '$90']], 'Call 555-0183.')
    doc.page.sections.splice(2, 1,
      { id: 'promise', kind: 'text', layout: 'centered', heading: 'Our guarantee', body: 'We cover Leeds.' } as SiteDocument['page']['sections'][number],
      { id: 'care', kind: 'text', layout: 'centered', heading: 'Award-winning', body: 'We answer the phone ourselves.' } as SiteDocument['page']['sections'][number])
    leaveOutInvented(doc, said)
    assertSound(doc)
    assert.deepEqual(doc.page.sections.map(x => x.heading), ['Keyhole Locksmiths', 'What we offer', 'About', 'Contact'])
    assert.equal(doc.page.sections[2].body, 'We cover Leeds. We answer the phone ourselves.')
  })

  test('a card with nothing of the person\'s in it goes, whatever words it uses', () => {
    const doc = kayak()
    doc.page.sections[1].items!.push({ title: 'Wetsuits', body: 'Neoprene wetsuits in every size.' })
    doc.highlights = ['Kayak hire', 'Free quotes', 'Wetsuits']
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assert.deepEqual(doc.page.sections[1].items!.map(it => it.title), ['Single kayak', 'Double kayak', 'Half-day guided tour'])
    assert.deepEqual(doc.highlights, ['Kayak hire'])
    assert.ok(notes.includes('Left out 1 card(s) with nothing of yours in them.'))
  })

  test('a hero that was all invented falls back to the person\'s own details', () => {
    const doc = kayak()
    doc.page.sections[0].heading = 'Award-winning adventures since 1998'
    doc.page.sections[0].body = 'Voted the best on the coast, with free parking and a cafe.'
    leaveOutInvented(doc, KAYAK_SAID)
    assertSound(doc)
    assert.equal(doc.page.sections[0].heading, 'Adventures')
    assert.equal(doc.page.sections[0].body, undefined)
  })

  test('a question may use a word the person did not, when its answer is all theirs', () => {
    const doc = kayak()
    doc.page.sections.splice(3, 0, { id: 'faq', kind: 'faq', layout: 'rows', heading: 'Questions', items: [{ title: 'Do you have parking nearby?', body: 'Come to 3 Marina Road, Whitby.' }, { title: 'Is there a cafe?', body: 'Yes, a cafe with a terrace.' }] } as SiteDocument['page']['sections'][number])
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assert.deepEqual(doc.page.sections[3].items, [{ title: 'Do you have parking nearby?', body: 'Come to 3 Marina Road, Whitby.' }])
    assert.ok(notes.includes("Left out 1 FAQ answer(s) that weren't in your own words."))
  })

  test('a card whose text is gone is not filled with a long line, or one about another card', () => {
    const said = 'Bike shop in York, Spoke & Chain. We do a full service which covers gears, brakes, cables, wheels, bearings, chain and a safety check before you ride away, $60. Puncture repair $10.'
    const doc = site('Spoke & Chain', 'Bike shop in York', [['Full service', 'Award-winning.'], ['Puncture repair', 'A puncture repair.', '$10']], 'Spoke & Chain, York.')
    leaveOutInvented(doc, said)
    assert.ok(!page(doc).includes('gears'), page(doc))
    // With a short line of their own about it, the card keeps that line.
    const short = site('Spoke & Chain', 'Bike shop in York', [['Full service', 'Award-winning.'], ['Puncture repair', 'A puncture repair.', '$10']], 'Spoke & Chain, York.')
    leaveOutInvented(short, 'Bike shop in York, Spoke & Chain. A full service covers gears and brakes. Puncture repair $10.')
    assert.equal(short.page.sections[1].items![0].body, 'A full service covers gears and brakes.')
  })
  test('the fallback contact line carries the phone number alone, and a second pass changes nothing', () => {
    const said = 'Handyman in Taunton, Fix It Fred. Flat pack assembly $40, shelf fitting $30, picture hanging $20. 555-0138.'
    const doc = site('Fix It Fred', 'Handyman in Taunton', [['Flat pack assembly', 'Flat pack assembly.', '$40']], 'Award-winning service, fully insured.')
    leaveOutInvented(doc, said)
    assert.equal(doc.page.sections[3].body, 'Call 555-0138.')
    const again = copy(doc)
    assert.deepEqual(leaveOutInvented(again, said), [])
    assert.deepEqual(again, doc)
  })
})

describe('what the reply says', () => {
  test('four kinds of removal in one draft are all reported, each on its own line', () => {
    const doc = kayak()
    doc.page.sections[0].body = 'Award-winning kayak hire in Whitby. Your adventure awaits.'
    doc.page.sections[1].items!.push({ title: 'Wetsuits', body: 'Neoprene wetsuits in every size.' })
    doc.page.sections.splice(2, 0,
      { id: 'faq', kind: 'faq', layout: 'rows', heading: 'Questions', items: [{ title: 'Where are you?', body: 'Come to 3 Marina Road, Whitby.' }, { title: 'Is there a cafe?', body: 'Yes, a cafe with a terrace.' }] } as SiteDocument['page']['sections'][number],
      { id: 'team', kind: 'text', layout: 'centered', heading: 'Meet the team', body: 'Run by Tom and Jess.' } as SiteDocument['page']['sections'][number])
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assertSound(doc)
    assert.equal(notes.length, 5)
    assert.match(notes[0], /^Left out \d+ detail\(s\) you didn't give me, such as “award-winning”/)
    assert.match(notes[1], /^Left out 1 stock phrase\(s\) any business could use, such as /)
    assert.deepEqual(notes.slice(2), ['Left out 1 section(s) with nothing of yours in them.', 'Left out 1 card(s) with nothing of yours in them.', "Left out 1 FAQ answer(s) that weren't in your own words."])
  })

  test('notes about what was left out are never pushed off the list by the model\'s own', async () => {
    const doc = kayak()
    doc.page.sections[0].body = 'Award-winning kayak hire in Whitby. Your adventure awaits.'
    doc.page.sections[1].items!.push({ title: 'Wetsuits', body: 'Neoprene wetsuits in every size.' })
    const s = await session([create(doc, ['One.', 'Two.', 'Three.', 'Four.', 'Five.', 'Six.'])])
    const out = await s.run(KAYAK_SAID, 't1')
    assert.equal(out.kind, 'committed')
    if (out.kind !== 'committed') return
    assert.equal(out.assumptions.length, LIMITS.maxAssumptions)
    assert.deepEqual(out.assumptions.slice(0, 3), ['One.', 'Two.', 'Three.'])
    assert.equal(out.assumptions.filter(a => a.startsWith('Left out')).length, 3)
  })

  test('the examples are things that are gone from the page', () => {
    const doc = kayak()
    doc.page.sections[0].body = 'Launch from the marina, with free parking and wetsuits.'
    const notes = leaveOutInvented(doc, KAYAK_SAID)
    assert.equal(doc.page.sections[3].body!.includes('3 Marina Road'), true)
    assert.match(notes[0], /such as “free”, “parking” and “wetsuits”/)
  })

  test('words that are part of another word are not reported as slips', () => {
    assert.deepEqual(mendSentence('Sit-on-top kayaks for hire.', suppliedFacts('Kayak hire.')).removed, [])
    assert.deepEqual(mendSentence('Back to top', suppliedFacts('Kayak hire.'), true).removed, [])
    assert.deepEqual(mendSentence('Membership is paid annually.', suppliedFacts('Gym membership $350 a year.')).removed, [])
  })
})

describe('size and speed', () => {
  test('text longer than the parser accepts is not scanned', () => {
    const long = 'Open 9am to 9pm and 10am to 8pm. '.repeat(700)
    const start = Date.now()
    assert.equal(mendSentence(long, suppliedFacts('x')).text, long.trim())
    assert.ok(Date.now() - start < 500)
  })

  test('the first-draft instruction no longer asks for a fixed number of sections', () => {
    assert.doesNotMatch(RICH_DRAFT, /5 to 8 sections/)
    assert.match(RICH_DRAFT, /as many sections as the user's details fill, at least 3/)
  })
})
