/** What the example sites say and their colours. Small enough for the homepage's first download; the pages themselves are drawn in siteTemplates.ts. */
export type Genre='bakery'|'florist'|'barber'|'fitness'|'design'|'services'
// Each template controls its own structure, color and artwork. Only text nodes are editable.
export const templates = [
  {
    id:'ember', name:'Ember Coffee', prompt:'Make a café website with a menu and opening hours.',
    palette:['#fff5e5','#402217','#b04420','#ffc98e'],
    headline:'Coffee for slow mornings.', intro:'Single origins, tiny cakes and a sunny window seat in the East Quarter.',
    offer:'Menu', items:[
      ['House filter','A light roast with notes of apricot and honey.'],
      ['Oat flat white','Double espresso under silky oat milk.'],
      ['Olive oil cake','A slice of lemon cake with a sugar crust.']
    ],
    about:'Our table', story:'It started with a borrowed grinder and a Saturday stall. Now there’s room for the whole neighborhood. Grab a book from the shelf and stay for another cup.',
    visit:'Visit the café', details:'12 Lantern Lane, East Quarter\nTuesday to Sunday, 8 am to 3 pm'
  },
  {
    id:'forma', name:'Forma Clay', prompt:'Showcase a ceramics collection and an open studio.',
    palette:['#f5f2ff','#252041','#50419a','#b6aff6'],
    headline:'Small rituals, in stoneware.', intro:'A collection of quiet objects, hand thrown in a two-person studio.',
    offer:'Collection', items:[
      ['Dawn cups','Satin porcelain with a softly rounded lip.'],
      ['River bowls','Broad forms with a speckled cobalt glaze.'],
      ['Still vases','Tall, narrow silhouettes for single stems.']
    ],
    about:'From clay to kiln', story:'We throw in short runs and let the pots dry slowly between firings. A brush leaves its own mark on each rim, so even a matching set has a little variation.',
    visit:'Open studio', details:'6 Foundry Row, East Quarter\nSaturdays, 11 am to 4 pm'
  },
  {
    id:'solstice', name:'Solstice Studio', prompt:'Introduce a photography studio and its portrait sessions.',
    palette:['#fffaef','#31271e','#925225','#ffd270'],
    headline:'Portraits in natural light.', intro:'Quiet portraits and editorial photography, on location and in our daylight studio.',
    offer:'Sessions', items:[
      ['Portraits','A relaxed hour by the studio window.'],
      ['Editorial','On-location stories for independent publications.'],
      ['Families','Unhurried afternoons in familiar places.']
    ],
    about:'How we work', story:'First we talk about where you feel at home. Then we plan the light, setting and pace together. A walk, a kitchen table or a favorite chair can be the start of a portrait.',
    visit:'Session inquiries', details:'Weekdays by appointment\nhello@solstice.example'
  }
] as const

export type SiteId = typeof templates[number]['id']
export const fields = [
  ['name','Business name',60],['headline','Headline',110],['intro','Introduction',280],
  ['item1','First offering',80],['body1','First description',200],
  ['item2','Second offering',80],['body2','Second description',200],
  ['item3','Third offering',80],['body3','Third description',200],
  ['story','Story',480],['details','Visitor information',240]
] as const
export type Copy = Record<typeof fields[number][0],string>

export function template(id:SiteId){
  const t=templates.find(item=>item.id===id)
  if(!t) throw new Error('Unknown website template.')
  return t
}
export function initialCopy(id:SiteId):Copy{
  const {name,headline,intro,story,details,items:[[item1,body1],[item2,body2],[item3,body3]]}=template(id)
  return {name,headline,intro,story,details,item1,body1,item2,body2,item3,body3}
}

// No user values in CSS, SVG, attributes, URLs, file names, or executable contexts.
export const colors = {
  dark:['#161625','#f7f5ff','#c3b5ff','#353055'],
  light:['#fffcf7','#242134','#574388','#e1dafa'],
  blue:['#f3f7ff','#112853','#2d5494','#bad8ff'],
  pink:['#fff5f8','#4c1933','#992764','#ffcce0'],
  violet:['#f6f3ff','#251749','#6642ac','#d7c3ff'],
  orange:['#fff5e5','#402217','#a3411e','#ffc98e'],
  black:['#111111','#ffffff','#f0d786','#494442'],
  red:['#fff6f2','#4f1414','#a42a1d','#ffc4ba']
} as const
export type Shade=keyof typeof colors|'original'
