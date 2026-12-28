import {colors, fields, initialCopy, templates, type Copy, type Genre, type Shade, type SiteId} from './siteTemplates.ts'

export type {Genre} from './siteTemplates.ts'
export type Page = {id:SiteId, copy:Copy, shade:Shade, general:boolean, genre?:Genre}
export type Answer = {reply:string, page?:Page, step?:1|-1}

const examples='Try “Make a site for a florist called Flora” or pick one of the examples.'
const tips='Try “Make it blue”, “Call it Daybreak” or “Change the headline to Fresh at six”.'
const colorsHelp='Choose dark, light, blue, pink, violet, orange, black, red or original.'
const unavailable='No live services or publishing here. You can export a static HTML file.'
const brands:Record<Genre,Copy>={
  bakery:{
    name:'Morning Fold',headline:'A little warm bread goes a long way.',
    intro:'Follow the scent of a dark crust and the crackle of butter between thin layers of pastry.',
    item1:'Country loaf',body1:'A deep bake, an open crumb and a little tang. Tear it at the table.',
    item2:'Pear Danish',body2:'Thin slices of pear settle into almond cream and flaky pastry.',
    item3:'Buns for two',body3:'Soft knots of cardamom dough, finished with citrus sugar.',
    story:'The first batch is for the early risers. As the loaves cool, the pastry trays move in and the window fills with the second bake.',
    details:'For a whole loaf or a box of pastries, include a pickup day in your note.\nhello@morningfold.example'
  },
  florist:{
    name:'Florist Studio',headline:'A garden, gathered by hand.',
    intro:'Floristry for kitchen tables, long lunches and the people you want to surprise.',
    item1:'The small bunch',body1:'A single color, a few loose stems and just enough height for a bedside jar.',
    item2:'Market bouquet',body2:'A hand-tied mix of seasonal flowers, chosen for color and movement.',
    item3:'Table flowers',body3:'Low bowls of blooms that leave room for conversation.',
    story:'Florist’s choice starts with one stem. A second adds contrast, a third brings texture, and the space between them lets each flower stand on its own.',
    details:'Share a date, your favorite colors and a budget.\nstems@floriststudio.example'
  },
  barber:{
    name:'Chair No. 2',headline:'A cut that grows in well.',
    intro:'Bring a photo or tell us how you wear your hair. We’ll start there.',
    item1:'Scissor cut',body1:'A little length on top, with a shape that follows your natural part.',
    item2:'Clipper fade',body2:'Choose the height and finish, from a soft taper to a close fade.',
    item3:'Beard trim',body3:'Even out the length and clean up the cheek and neck lines.',
    story:'A good cut should still feel right after a few weeks. We look at the direction of growth and talk through the amount of styling you want to do at home.',
    details:'Send your preferred day and service for a chair inquiry.\nchair@barber.example'
  },
  fitness:{
    name:'Form Club',headline:'Room to move.',
    intro:'A studio for finding a rhythm, learning the basics and building a routine you enjoy.',
    item1:'Foundations',body1:'Meet the equipment and work through a short sequence with a coach.',
    item2:'Small groups',body2:'Move through stations in pairs with time to ask questions.',
    item3:'Open studio',body3:'Follow your own program and make use of the floor at your pace.',
    story:'Every session has a focus. We introduce the movement, make space to practice and finish with a few minutes to reflect on what felt good.',
    details:'Ask about class times, accessibility or a first visit.\nteam@formclub.example'
  },
  design:{
    name:'Offset Studio',headline:'Distinctive work for small teams.',
    intro:'Identity, print and digital design, from a first pencil sketch to the final artwork.',
    item1:'Brand identity',body1:'A wordmark, palette and type choices drawn from the character of a business.',
    item2:'Print',body2:'Posters, menus and packaging, with attention to paper, scale and finish.',
    item3:'Digital',body3:'Flexible pages and components that read clearly on a phone or a large screen.',
    story:'We begin with the audience and the idea. A handful of rough directions leads to one considered system, tested across the places it will be used.',
    details:'Tell us what you’re making, what needs to change and when you need it.\nbrief@offset.example'
  },
  services:{
    name:'Fieldwork',headline:'Start with a conversation.',
    intro:'A closer look at the work, the process and how to get in touch.',
    item1:'First conversation',body1:'Describe what you need, what you’ve tried so far and what a good result would look like.',
    item2:'Project plan',body2:'Compare the options and decide on a scope, a budget and a timeline.',
    item3:'Delivery',body3:'Review the finished work together and agree on any remaining changes.',
    story:'Our first question is always the same. What would you like to be different when the work is finished?',
    details:'Send a short note about your project and preferred timing.\nhello@fieldwork.example'
  }
}

function palette(word:string):Shade|undefined {
  const c=word.toLowerCase().replace(/^purple$/,'violet').replace(/^white$/,'light').replace(/^navy$/,'dark')
  return c==='original'||Object.hasOwn(colors,c)?c as Shade:undefined
}
function fieldFor(phrase:string){
  const key=phrase.toLowerCase().trim().replace(/^(?:the |my |our |your )/,'')
  const aliases:Record<string,string>={
    'business':'name','site name':'name','brand name':'name','website name':'name',
    title:'headline',tagline:'headline','main heading':'headline','hero text':'headline',heading:'headline',
    subtitle:'intro',subheading:'intro',description:'intro',about:'story','about us':'story',
    contact:'details','visitor details':'details','contact information':'details','contact details':'details','contact info':'details',
    'opening hours':'details',hours:'details',address:'details',email:'details'
  }
  const normalized=key.replace(/(first|second|third) (service|product|item|dish|class)$/,'$1 offering')
    .replace(/^(?:service|product|offering|item) ?([1-3])$/,'item$1')
    .replace(/^(?:description|body) ?([1-3])$/,'body$1')
  return fields.find(([k,l])=>k===normalized||l.toLowerCase()===normalized||k===aliases[key])
}
const unquote=(value:string)=>value.trim().replace(/^(?:["“]([\s\S]*)["”]|'([\s\S]*)')$/,'$1$2')
const stripRequest=(s:string)=>s.replace(/^(?:(?:can|could|would) you |please )+/i,'').trim()
const external=/\b(?:publish|deploy|checkout|payments?|sell online|sign[ -]?in|log[ -]?in|database|shopping cart|booking system|send emails?|integrate|upload|javascript|scripts?|html code|stripe|connect|launch it|go live)\b|https?:\/\/|[<>]/i
const needsSubject='What kind of website would you like? '+examples

function question(message:string,p?:Page):Answer|undefined{
  const s=message.toLowerCase().replace(/[.?!]+$/,'').replace(/[’]/g,"'")
  if(/^(?:help|what can (?:i|you) (?:do|change|edit)|how (?:can|do) i (?:edit|change) (?:it|this))$/.test(s))return {reply:p?tips:examples}
  if(/^(?:how do i |how can i |can i )?(?:save|export|download|keep)\b/.test(s))return {reply:p?'Choose Export HTML to keep this version. Changes live only in this tab.':'Make a draft first, then use Export HTML to keep it.'}
  if(/^(?:is (?:it|this|my site|the site) (?:live|online|published|saved)|did you (?:save|publish)\b)/.test(s))return {reply:'Nothing is published or saved to an account. Export HTML to keep a copy.'}
  if(/^(?:hi|hey|hello|yo|hiya|howdy|good (?:morning|afternoon|evening))(?: there| drift)?(?:,? how are you)?[!, ]*$/.test(s))return {reply:p?'Hi! '+p.copy.name+' is open in the preview. '+tips:'Hi! Tell me about the business and I’ll draft a page for it. '+examples}
  if(/^how are you(?: doing)?(?: today)?$/.test(s))return {reply:'Ready to build. '+(p?tips:examples)}
  if(/^(?:thanks?|thank you|thx|cheers|great|nice|perfect|cool|awesome|love it|looks (?:good|great|nice))(?: so much| a lot| drift)?[! ]*$/.test(s))return {reply:p?'Glad it helps. Want to change anything else? '+tips:'Any time. '+examples}
  if(/^(?:who|what) are you$|^what(?:'s| is) (?:this|drift)$/.test(s))return {reply:'I’m Drift. I turn a short description into a website draft you can edit by chatting. Turn on Drift AI below for open conversation and original designs.'}
  if(/^(?:bye|goodbye|see you|that's all|i'm done)$/.test(s))return {reply:p?'See you soon. Choose Export HTML first if you want to keep this page.':'See you soon.'}
  if(/^(?:what (?:should|would) (?:i|you) (?:change|improve|add|do(?: next)?)|any (?:ideas|suggestions|tips|advice)|give me (?:some )?ideas)$/.test(s))return {reply:p?'Start with the headline: say what you do and who it’s for. Then replace the three sample offerings with your own, and put real hours and contact details in the visitor information.':'Start with what you sell, where you are and how people reach you. Those three make the first draft much better.'}
  if(/^(?:are you (?:an? )?ai|did you use ai|how did you (?:make|build|create)|is this (?:real|ai)|where (?:did|does) .* come from)/.test(s))
    return {reply:'I use local templates and your messages. The sample content is fictional. No AI or web search runs here.'}
  if(!p)return
  if(/^(?:what|which) (?:colou?rs?|palette|theme)(?: is| does| are| did| can)\b/.test(s))return {reply:'This draft uses the '+p.shade+' palette. '+colorsHelp}
  if(/^(?:describe|summarize|summarise) (?:my |the |this )?(?:website|site|page|draft|preview)$/.test(s))
    return {reply:[p.copy.name,p.copy.headline,[p.copy.item1,p.copy.item2,p.copy.item3].join(' · ')].join('\n')}
  if(/^(?:what (?:is|are)|what's|which|show me|read me)\b/.test(s)){
    const subject=s.replace(/^(?:what (?:is|are)|what's|which|show me|read me) (?:the |my |our )?(?:current )?/,'')
    if(/^(?:palette|colou?rs?|theme)\b/.test(subject))return {reply:'This draft uses the '+p.shade+' palette. '+colorsHelp}
    if(/^(?:services|items|offerings|products|menu|on the menu)\b/.test(subject))return {reply:[p.copy.item1,p.copy.item2,p.copy.item3].join(' · ')}
    if(/^(?:it|site|business|website) called$/.test(subject))return {reply:p.copy.name}
    const field=fieldFor(subject)
    if(field)return {reply:p.copy[field[0]]}
  }
  if(/^(?:when (?:do|are) .*(?:open|close)|how (?:can|do) i (?:contact|visit)\b)/.test(s))return {reply:'The draft lists these visitor details.\n'+p.copy.details}
}

// Individual contact edits must not erase unrelated visitor details. A whole-block
// replacement is always available by using the full “Visitor information” label.
const contactLines={
  email:/@|^email:/i,
  hours:/^(?:hours:|(?:mon|tue|wed|thu|fri|sat|sun|weekday|weekend|daily|every day|open ))|\d\s*(?:am|pm)\b/i,
  address:/^address:|^\d+\s+[a-z].*\b(?:lane|rd|road|street|st|ave|avenue|square|way|drive|blvd|alley|row)\b/i
}
type ContactLine=keyof typeof contactLines
type Edit={field:keyof Copy|'shade',value:string,label:string,line?:ContactLine}
function edit(text:string):Edit|string|undefined{
  const s=stripRequest(text)
  const rename=s.match(/^(?:call|name|rename) (?:it|this|the (?:business|site|website))(?: to)?\s+([\s\S]+)$/i)
  const change=s.match(/^(?:(?:set|update|change|replace|edit|rewrite|make|switch) )?([\w ]{1,34}?)(?:\s*[:=]\s*|\s+(?:to read|to say|to|with|is|should (?:be|say)|says?)\s+)([\s\S]*)$/i)
  const field=fieldFor(rename?'name':change?.[1]??'')
  if(field){
    const [key,label,max]=field
    const value=unquote(rename?.[1]??change?.[2]??'')
    if(!value.trim()||value.length>max)return 'Use 1–'+max+' characters for '+label.toLowerCase()+'.'
    const part=change?.[1].toLowerCase().replace(/^(the |our |my )/,'').replace(/^opening hours$/,'hours')
    if(key==='details'&&(part==='email'||part==='address'||part==='hours'))return {field:key,value,label:part,line:part}
    return {field:key,value,label:label.toLowerCase()}
  }
  const theme=s.match(/^(?:(?:make|turn|change|switch|set|use|try|go|give) )?(?:(?:it|this|(?:the |my |our )?(?:site|website|page|homepage)|(?:the |my )?(?:theme|colou?rs?|background|palette))[: ]+)?(?:to )?(?:a )?([a-z]+)(?: theme| palette| mode| background| colo[u]?r scheme)?[.!?]?$/i)
  if(theme){
    const value=palette(theme[1])
    if(value)return {field:'shade',value,label:'palette'}
  }
}

// Explicit "Field: text" messages are literal. For conversational edits, split only at
// command boundaries so ordinary names and prose (e.g. Bread and Butter) stay intact.
function clauses(message:string){
  if(/^[\w ]{1,28}[:=]/.test(message))return [message]
  const result:string[]=[]
  let start=0
  for(const match of message.matchAll(/(?:,?\s+and\s+|,\s*|;\s*|\n+)(?=(?:please )?(?:change|call|name|rename|set|make|switch|use|replace|turn|update|edit|add|remove|publish|deploy|connect|send|upload|integrate|start|build|create)\b)/gi)){
    const part=message.slice(start,match.index)
    if((part.match(/["“”]/g)?.length??0)%2)continue
    result.push(part.trim())
    start=match.index!+match[0].length
  }
  return [...result,message.slice(start).trim()]
}

const kinds:[Genre|SiteId,RegExp][]=[
  ['ember',/\b(?:cafes?|coffee|espresso)\b|café/i],
  ['forma',/\b(?:clay|ceramics?|pottery|stoneware)\b/i],
  ['solstice',/\b(?:photos?|photography|photographers?|portraits?)\b/i],
  ['bakery',/\b(?:bakery|bakeries|bakers?|patisserie|pastries|bread|pastry shop)\b/i],
  ['florist',/\b(?:florists?|floristry|floral|flowers?)\b/i],
  ['barber',/\b(?:barbers?|barbershops?|haircut|hair salon)\b/i],
  ['fitness',/\b(?:fitness|gyms?|yoga|pilates|personal trainers?)\b/i],
  ['design',/\b(?:(?:graphic|brand|web) design|designers?|(?:creative|design) studio)\b/i]
]
const request=/^(?:(?:make|build|create|design|show|draft|start|give)(?: me| us)?|i (?:want|need)(?: to (?:make|build|create))?|i['’]d like)\s+/i
const site=/\b(?:(?:web ?)?site|page|portfolio)\b/i
const colorWord=/\b(?:dark|light|blue|pink|purple|violet|red|orange|black|white|navy)\b/gi
function create(message:string,hasDraft:boolean):Page|string|undefined{
  const exact=templates.find(t=>t.prompt===message||t.name.toLowerCase()===message.toLowerCase())
  if(exact)return {id:exact.id,copy:initialCopy(exact.id),shade:'original',general:false}
  const s=stripRequest(message).replace(/[.!?]$/,'')
  if(hasDraft&&(!request.test(s)||!site.test(s)))return
  if(hasDraft&&/^(?:make|give) (?:the |my |our |this |that |changes? |edits? |improvements? )/i.test(s))return
  if(/\b(?:don't|don’t|do not|never|remove|instead of|without|no|how|why|what|change|update|replace|edit)\b/i.test(s))return
  const body=s.replace(request,'').replace(/^(?:(?:a|an|my|our|the|new|simple|clean|modern|responsive) )+/i,'')
  const [subject,raw,extra]=body.split(/\s+(?:called|named)\s+/i)
  if(extra!==undefined||/\b(?:called|named)$/i.test(subject))return 'Please specify one business name.'
  if(hasDraft&&/\b(?:(?:web ?)?site|page|portfolio) (?!for |about |with |in )/i.test(subject))return
  const [title,style]=(raw??'').split(/,?\s+(?:with|in) (?:a |an )?(?=\w+ (?:theme|palette|mode|colou?rs?)\b)/i)
  // A whole description often follows the name ("called Wren & Fern on Mill Lane. We make…"):
  // the name ends at the first sentence break or comma, or before "on/at Mill Lane".
  const name=unquote(title.split(/(?<!\b(?:St|Mr|Mrs|Ms|Dr))[.!?](?:\s|$)|,\s|\s+[-–]\s+/)[0]
    .replace(/\s+(?:on|at|in)\s+(?:the\s+)?[A-Z][\w'’ ]*?\b(?:Street|St|Lane|Ln|Road|Rd|Avenue|Ave|Way|Drive|Dr|Square|Place|Boulevard|Blvd|Row|Market|Mall)\b.*$/,'').trim())
  if(raw!==undefined&&!name.trim())return 'Please specify a business name.'
  if(name.length>60)return 'Use a shorter name, up to 60 characters.'
  const look=subject+' '+(style??'')
  const shades=new Set(look.match(colorWord)?.map(palette))
  if(shades.size>1)return 'Which one palette should I use? '+colorsHelp
  if(/\b(?:green|teal|yellow|gold|brown|grey|gray|turquoise|beige|lime)\b/i.test(look))return colorsHelp
  const [shade='original']=shades
  const target=subject.replace(colorWord,'').trim()
    .replace(/^(?:landing )?(?:(?:web ?)?site|page|portfolio)\b\s*(?:(?:for|about) (?:my |our |an? |the )?)?/i,'')
    .split(/\s+(?:(?:web ?)?site|(?:landing )?page|portfolio|with|in a)\b/i)[0].trim()
  const matches=kinds.filter(([,test])=>test.test(target))
  if(matches.length>1)return 'I found more than one kind of business. Which one should the template focus on?'
  const kind=matches[0]?.[0]
  if(!request.test(s)&&(!kind||/^(?:can|is|where|does|add|show|tell|are|will|please|use)\b/i.test(s)))return
  const vague=!target||target.length>60||/^(?:it|this|that|business|company|me|for|with|to|look|more|better|faster|bigger|smaller|a|an)\b/i.test(target)
  if(!kind&&(!site.test(subject)||(!name&&vague)))return needsSubject
  const genre=kind==='ember'||kind==='forma'||kind==='solstice'?undefined:kind??'services'
  const id:SiteId=kind==='ember'||kind==='forma'?kind:'solstice'
  const copy=genre?{...brands[genre]}:initialCopy(id)
  if(name)copy.name=name
  else if(genre==='services')copy.name=target.charAt(0).toUpperCase()+target.slice(1)
  return {id,copy,shade,general:!!genre,...(genre?{genre}:{})}
}

// Each message is one reversible change. Validate every clause before returning
// a new page so unsupported requests never leave a partially edited preview.
export function respond(input:string,current?:Page):Answer{
  const message=input.trim()
  if(!message||message.length>650||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(message))
    return {reply:'Send a short message, up to 650 characters.'}
  if(/^(undo|go back)[.!]?$/i.test(message))return {step:-1,reply:'Undone.'}
  if(/^(redo|restore)[.!]?$/i.test(message))return {step:1,reply:'Restored.'}
  const info=question(message,current)
  if(info)return info
  let page=current,created=false
  const edits=new Map<Edit['field'],string>()
  for(const [i,part] of clauses(message).entries()){
    const change=edit(part)
    if(typeof change==='string')return {reply:change}
    if(change){
      if(!page)return {reply:needsSubject}
      const {field,label,line}=change
      let value=change.value
      if(line){
        const rows=page.copy.details.split('\n')
        const test=contactLines[line]
        if(rows.filter(row=>test.test(row)).length>1||value.includes('\n'))
          return {reply:'Use “Visitor information: …” to replace multiple lines together.'}
        const index=rows.findIndex(row=>test.test(row))
        const label=line[0].toUpperCase()+line.slice(1)
        rows[index<0?rows.length:index]=test.test(value)?value:label+': '+value
        value=rows.join('\n')
        const limit=fields.find(([key])=>key==='details')![2]
        if(value.length>limit)return {reply:'Keep all visitor information within '+limit+' characters.'}
      }
      if(edits.has(field))return {reply:'Please choose just one '+label+' for this version.'}
      edits.set(field,label)
      if(field==='shade'){
        if(value!==page.shade)page={...page,shade:value as Shade}
      }else if(page.copy[field]!==value)page={...page,copy:{...page.copy,[field]:value}}
      continue
    }
    if(external.test(part)||/\b(?:(?:contact |sign-up |inquiry |a |the )forms?|bookings?|reservations?|hosting|shopping cart|online orders?|accept orders|e-?commerce|publish|send)\b/i.test(part))return {reply:unavailable}
    const next=i===0?create(part,!!current):undefined
    if(typeof next==='string')return {reply:next}
    if(!next)return {reply:/\b(?:theme|colou?r|palette|green|teal|yellow|brown|gold|gray|grey|turquoise)\b/i.test(part)?colorsHelp:current?'I didn’t change your page. '+tips:examples}
    page=next
    created=true
  }
  if(!page||page===current)return {reply:'That’s already in the preview.'}
  if(created)return {page,reply:(page.genre==='services'?'I used a general services template. ':'Here’s your template preview. ')+'The sample details are fictional. Try “Make it dark” or “Headline: Your new title”.'}
  const changed=[...edits.keys()].filter(field=>field==='shade'?page.shade!==current?.shade:page.copy[field]!==current?.copy[field])
  const labels=changed.map(field=>edits.get(field)!)
  return {page,reply:'Updated the '+new Intl.ListFormat('en').format(labels)+'.'}
}
