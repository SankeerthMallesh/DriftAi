/** Attached files: real samples of each kind, made with Word-, Excel- and PowerPoint-compatible tools. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { passages, withFile } from '../../src/chat/attach.ts'
import { htmlText } from '../../src/chat/files/markup.ts'
import { documentText, openFile } from '../../src/chat/files/read.ts'
import { lookOf, shown } from '../../src/chat/files/sheet.ts'

const sample = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/files/${name}`, import.meta.url)))
const read = async (name: string) => (await documentText(name === 'deck.ppt' ? new Uint8Array(gunzipSync(sample('deck.ppt.gz'))) : sample(name), name))!
const can = { photos: true, voiceSeconds: 60 }

describe('documents', () => {
  for (const name of ['plan.docx', 'plan.doc', 'plan.odt', 'plan.rtf']) test(`${name}: words, accents, quotes and tables`, async () => {
    const { text } = await read(name)
    assert.match(text, /^Crumb Bakery plan\nWe sell sourdough & café “specials”\.\nItem[\t,]Price\nLoaf[\t,]\$6\.50\nRefunds are given within 14 days\.$/)
  })
  for (const name of ['sales.xlsx', 'sales.xls', 'sales.ods']) test(`${name}: every sheet, with real dates, percents and worked-out sums`, async () => {
    const { text, about } = await read(name)
    assert.equal(about, '3 sheets')
    assert.match(text, /Sheet “Sales”:\nDay,Item,Sold,Price,Margin,Total\n2026-03-01,"Loaf, large",10,6\.5,25%,65\n/)
    assert.match(text, /Sheet “Costs”:\nFlour,-12\.5\n,,,far away\nTRUE/)
    if (!name.endsWith('ods')) assert.match(text, /Sheet “Old” \(hidden\)/)
  })
  for (const name of ['deck.pptx', 'deck.ppt', 'deck.odp']) test(`${name}: slides and speaker notes, without template text`, async () => {
    const { text, about } = await read(name)
    assert.equal(about, '2 slides')
    for (const s of ['Spring launch', 'Free coffee on Fridays', 'Budget', 'Spend $200', 'Mention the loyalty card']) assert.ok(text.includes(s), s)
    assert.doesNotMatch(text, /Click to/)
  })
  test('emails, web pages, e-books, ZIPs and other text', async () => {
    assert.match((await read('mail.eml')).text, /From: Zoë <zoe@example\.com>[^]*Subject: Order for Friday\nAttachments, not opened: menu\.pdf\n\nTwo café trays, please\. Thanks/)
    assert.equal((await read('fake.xls')).text, 'Item\tCost\n\nMilk & cream\t4.20', 'a web page called .xls, with its script left out')
    assert.equal((await read('book.epub')).text, 'One\n\nTwo', 'in reading order, not file order')
    assert.match((await read('bundle.zip')).text, /Files inside: docs\/plan\.docx, notes\.txt[^]*Refunds are given[^]*Call the landlord/)
    assert.equal((await read('utf16.csv')).text, 'item,cost\ncafé,3')
    assert.ok((await read('letter.pages')).photo, 'Pages files give a picture of the first page')
  })
  test('what can’t be read says why, in plain words', async () => {
    const open = (name: string, b: Uint8Array) => openFile(new File([b as BlobPart], name), can)
    await assert.rejects(open('junk.exe', sample('junk.exe')), /can’t read what’s inside “junk\.exe”/)
    await assert.rejects(open('bomb.zip', sample('bomb.zip')), /too big/)
    await assert.rejects(open('empty.txt', new Uint8Array()), /no words/)
    await assert.rejects(open('half.docx', sample('plan.docx').subarray(0, 9000)), /damaged/)
  })
  test('a damaged file ends with an answer, never a hang or a crash', async () => {
    let seed = 7
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (const name of ['plan.docx', 'plan.doc', 'sales.xls', 'sales.xlsx', 'plan.rtf', 'mail.eml', 'book.epub']) {
      const good = sample(name)
      for (let i = 0; i < 40; i++) {
        const b = good.slice(0, i % 4 ? undefined : next(good.length))
        for (let k = 0; k < 12 && b.length; k++) b[next(b.length)] = next(256)
        const began = performance.now()
        await openFile(new File([b as BlobPart], name), can).catch((e: Error) => assert.match(e.message, /“/))
        assert.ok(performance.now() - began < 3000, `${name} #${i}`)
      }
    }
  })
  test('cell formats', () => {
    assert.equal(shown(45000, lookOf(14)), '2023-03-15')
    assert.equal(shown(1, 'date'), '1900-01-01')
    assert.equal(shown(0.5, lookOf(20)), '12:00')
    assert.equal(shown(45000.75, lookOf(200, 'm/d/yy h:mm')), '2023-03-15 18:00')
    assert.equal(lookOf(200, '"Paid" #,##0.00'), undefined)
    assert.equal(lookOf(200, '[Red]$#,##0'), undefined)
    assert.equal(shown(0.1 + 0.2, undefined), '0.3')
    assert.equal(htmlText('a &lt;b&gt; &#8217;<br>c'), 'a <b> ’\nc')
  })
})

describe('long files', () => {
  const long = ['Staff handbook for Crumb Bakery', ...Array.from({ length: 900 }, (_, i) => i === 700 ? 'Refunds: a customer may return a cake within 14 days.' : `Section ${i}: general notes about opening hours and cleaning.`)].join('\n')
  test('the part that answers the question is sent, even from deep inside', () => {
    const p = passages(long, 'What is our refund policy?')
    assert.equal(p.all, false)
    assert.match(p.text, /^Staff handbook/)
    assert.match(p.text, /return a cake within 14 days/)
    assert.ok(new TextEncoder().encode(p.text).length <= 8000)
    assert.match(withFile('What is our refund policy?', { name: 'h.docx', text: long, cut: false }), /don’t give totals for the whole file/)
  })
  test('without a match, it is the start; a short file goes whole', () => {
    assert.ok(long.startsWith(passages(long, 'zebra?').text.slice(0, 5000)))
    assert.deepEqual(passages('short', 'x'), { text: 'short', all: true })
    assert.doesNotMatch(withFile('x?', { name: 'a.txt', text: 'short', cut: false }), /long file/)
  })
})
