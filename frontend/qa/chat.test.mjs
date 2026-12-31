import {test} from 'node:test'
import assert from 'node:assert/strict'
import {respond} from '../src/siteChat.ts'
import {templates,fields,siteHTML} from '../src/siteTemplates.ts'
import {SOLID_SCRIPT} from '../src/intelligence/site/solidScript.ts'
const bare=html=>html.replace(`<script>${SOLID_SCRIPT}</script>`,'')
const draft=respond('Make a café website called Juniper').page
test('examples resolve to their corresponding drafts',()=>{
  for(const t of templates){
    const result=respond(t.prompt,draft)
    assert.equal(result.page.id,t.id)
    assert.equal(result.page.copy.name,t.name)
    assert.equal(result.page.general,false)
  }
  assert.equal(draft.copy.name,'Juniper')
  assert.equal(draft.id,'ember')
})
test('service requests can use a general draft with no photography claims',()=>{
  const p=respond('Build a website for a florist called Flora').page
  assert.equal(p.general,true)
  assert.equal(p.copy.name,'Flora')
  const html=siteHTML(p.id,p.copy,p.shade,p.general)
  assert.match(html,/Florist/)
  assert.doesNotMatch(html,/Solstice|Portraits|photography/)
})
test('natural changes preserve prior context and leave earlier drafts intact',()=>{
  const blue=respond('Make it blue',draft).page
  assert.equal(blue.shade,'blue')
  const title=respond('Change the headline to Fresh flowers daily',blue).page
  const named=respond('Call it Daybreak',title).page
  assert.equal(named.copy.headline,'Fresh flowers daily')
  assert.equal(named.shade,'blue')
  assert.equal(named.copy.name,'Daybreak')
  assert.equal(draft.copy.name,'Juniper')
  assert.equal(respond('Undo',named).step,-1)
  assert.equal(respond('Redo',named).step,1)
})
test('all fields by message, data escaped in preview and download',()=>{
  const attack='</title><script>alert("ok")</script>'
  for(const [k,label,max] of fields){
    const p=respond(label+': '+attack,draft).page
    assert.equal(p.copy[k],attack)
    const html=siteHTML(p.id,p.copy,p.shade,p.general)
    assert.doesNotMatch(bare(html),/<script/i)
    assert.match(html,/&lt;script&gt;/)
    assert.equal(respond(label+': '+'A'.repeat(max+1),draft).page,undefined)
  }
})
test('no silent edits, HTML execution or claims of external work',()=>{
  for(const request of ['Add checkout','Publish this website','add a booking system','https://example.org','<script>alert(1)</script>','Build a site with payments','Change the font','','Change the coffee price','Make it green','help','z'.repeat(651)]){
    const r=respond(request,draft)
    assert.equal(r.page,undefined,request)
    assert.ok(r.reply.length)
  }
  assert.throws(()=>siteHTML('ember',draft.copy,'__proto__'))
})
test('asks for a subject instead of inventing an empty site',()=>{
  assert.equal(respond('make me a website').page,undefined)
  assert.equal(respond('make me a website called Blue Cow').page.copy.name,'Blue Cow')
  assert.equal(respond('build a dark bakery website').page.shade,'dark')
})
test('domain-specific fictional copy and artwork metadata survive follow-up edits',()=>{
  const variants=[
    ['bakery','bakery','Country loaf'],['flower shop','florist','The small bunch'],
    ['barbershop','barber','Scissor cut'],['yoga studio','fitness','Foundations'],
    ['graphic designer','design','Brand identity'],['window cleaner','services','First conversation']
  ]
  for (const [subject,genre,offer] of variants){
    const response=respond('Could you build a site for my '+subject+' called “Blue House”?')
    const p=response.page
    assert.equal(p.genre,genre)
    assert.equal(p.copy.name,'Blue House')
    assert.equal(p.copy.item1,offer)
    assert.equal(p.shade,'original')
    assert.match(response.reply,/fictional/)
    const edited=respond('Please make my website purple',p).page
    assert.equal(edited.genre,genre)
    assert.equal(edited.shade,'violet')
    assert.deepEqual(edited.copy,p.copy)
    for(const [k,,max] of fields)assert.ok(p.copy[k].length>0&&p.copy[k].length<=max,k)
  }
})
test('compound edits are atomic and keep free text intact',()=>{
  const p=respond('Make it dark and change the headline to Fresh at six',draft).page
  assert.equal(p.shade,'dark')
  assert.equal(p.copy.headline,'Fresh at six')
  assert.equal(draft.shade,'original')
  const q=respond('Call it Bread and Butter, set the first offering to Brioche and change the story to “Rise and make a wish”',p).page
  assert.equal(q.copy.name,'Bread and Butter')
  assert.equal(q.copy.item1,'Brioche')
  assert.equal(q.copy.story,'Rise and make a wish')
  assert.equal(respond('Headline: Stop and make it count',q).page.copy.headline,'Stop and make it count')
  assert.equal(respond('Make it dark',q).page,undefined)
  assert.equal(respond('Make it dark and change the headline to Fresh at six',q).page,undefined)
  assert.equal(p.copy.name,'Juniper')
})
test('new draft accepts a name, shade and one or more edits without confusing brand colors',()=>{
  const p=respond('Create a bakery site called Dark Arts and make it blue and change the title to Daily Bread',draft).page
  assert.equal(p.genre,'bakery')
  assert.equal(p.copy.name,'Dark Arts')
  assert.equal(p.copy.headline,'Daily Bread')
  assert.equal(p.shade,'blue')
  const q=respond('Can you make a site for my bakery called Red Fox with a dark theme?',p).page
  assert.equal(q.copy.name,'Red Fox')
  assert.equal(q.shade,'dark')
  assert.equal(respond('Build a website called Blue Cow').page.shade,'original')
})
test('readback questions use current copy and never change the draft',()=>{
  const p=respond('Make it dark and set the second offering to Matcha',draft).page
  for(const [msg,expected] of [
    ['What is it called?',p.copy.name],['What is my headline?',p.copy.headline],
    ['What are my visitor details?',p.copy.details],['What is the second offering?','Matcha'],
    ['What color is the site?','dark'],['What is on the menu?','Matcha'],
    ['How do I export?','Export HTML'],['Are you AI?','templates'],['Is it live?', 'Nothing is published']
  ]){
    const result=respond(msg,p)
    assert.equal(result.page,undefined)
    assert.ok(result.reply.includes(expected),msg+' ➝ '+result.reply)
  }
})
test('ambiguous, external and unsupported requests leave the previous page untouched',()=>{
  const snapshot=structuredClone(draft)
  for(const msg of [
    'Make it dark and add a map','Make it dark and change the headline to '+'x'.repeat(111),
    'Make it blue and make it dark','Create a site for a florist and a coffee shop',
    'Build a website for a gym with a contact form','Make the café website cooler',
    'Make changes to my website','Make it green','Make my website faster',
    'Make a bakery website and publish it', 'Change the headline to Great and deploy the site',
    'Make it blue and send emails','Call it ""','Make a website for a bakery called ""'
  ])assert.equal(respond(msg,draft).page,undefined,msg)
  assert.deepEqual(draft,snapshot)
})
test('all new template variants render real escaped HTML and support a grounded summary',()=>{
  for(const subject of ['florist','bakery','barber','designer','fitness studio','repair shop']){
    const p=respond('Build a site for a '+subject+' called Day & Night').page
    const q=respond('Story: <script>alert(1)</script>',p).page
    const html=siteHTML(q.id,q.copy,q.shade,q.general,q.genre)
    assert.match(html,/Day &amp; Night/)
    assert.match(html,/&lt;script&gt;/)
    assert.doesNotMatch(bare(html),/<script|Solstice|Portraits/)
    const summary=respond('Describe my site',q)
    assert.ok(summary.reply.includes(q.copy.headline))
    assert.ok(summary.reply.includes(q.copy.item3))
    assert.equal(summary.page,undefined)
  }
})
test('hours, email and address edits keep other visitor details',()=>{
  const withHours=respond('Change the hours to 7 am to 2 pm',draft).page
  assert.match(withHours.copy.details,/12 Lantern Lane/)
  assert.doesNotMatch(withHours.copy.details,/8 am/)
  const moved=respond('Address: 3 Hummingbird Plaza',withHours).page
  assert.match(moved.copy.details,/7 am to 2 pm/)
  assert.doesNotMatch(moved.copy.details,/12 Lantern Lane/)
  const mail=respond('Email: hello@juniper.example',moved).page
  assert.match(mail.copy.details,/Hummingbird Plaza/)
  assert.match(mail.copy.details,/7 am to 2 pm/)
  assert.match(mail.copy.details,/hello@juniper.example/)
  assert.equal(respond('Hours: '+'a'.repeat(239),mail).page,undefined)
})

test('recent chat lines are sent oldest first, without notes results and inside the server limits', async () => {
  const {recentTurns} = await import('../src/conversation.ts')
  const thread = [
    {from: 'owner', text: 'why', resolvedQuestion: 'Why does staffing change at 60 sales?'},
    {from: 'bot', reply: {reply: 'A second worker is needed above 60 sales.'}},
    {from: 'notes', reply: {title: 'Notes'}},
    {from: 'owner', text: '   '},
    {from: 'owner', text: 'x'.repeat(1390) + '😀'.repeat(20)},
  ]
  const turns = recentTurns(thread)
  assert.deepEqual(turns.map(t => t.speaker), ['owner', 'advisor', 'owner'])
  assert.equal(turns[0].text, 'Why does staffing change at 60 sales?')   // the resolved question, not the bare "why"
  assert.equal(Array.from(turns[2].text).length, 1400)                   // cut on a whole character
  assert.ok(turns[2].text.isWellFormed())
  const long = Array.from({length: 20}, (_, n) => ({from: 'owner', text: 'line ' + n}))
  assert.deepEqual(recentTurns(long).map(t => t.text), ['line 14', 'line 15', 'line 16', 'line 17', 'line 18', 'line 19'])
  assert.deepEqual(recentTurns([]), [])
})
test('a whole description after the name keeps only the name',()=>{
  const flower=respond('Make a website for a flower shop called Wren & Fern on Mill Lane. We make hand-tied bouquets, wedding flowers, and a weekly flower subscription. Bouquets start at $35. Open Wednesday to Saturday, 9am to 5pm. Same-day local delivery on orders before noon.')
  assert.equal(flower.page?.copy.name,'Wren & Fern')
  const ramen=respond('Make a website for a ramen shop called Saltmarsh Noodle Bar on Harbor Street. We serve shoyu ramen and pork gyoza.')
  assert.equal(ramen.page?.copy.name,'Saltmarsh Noodle Bar')
  assert.equal(respond('Build a website for a bakery called St. Clair Bakes').page?.copy.name,'St. Clair Bakes')
  assert.equal(respond('Build a website for a florist called Petal, Stem and Leaf').page?.copy.name,'Petal')
})
