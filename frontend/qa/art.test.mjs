import test from 'node:test'
import assert from 'node:assert/strict'
import {artwork} from '../src/siteArtwork.ts'
import {templates,colors,initialCopy,siteHTML,thumbnail} from '../src/siteTemplates.ts'
import {SOLID_SCRIPT} from '../src/intelligence/site/solidScript.ts'
import {HEADING_FONT_CSS,SERIF_FONT_CSS} from '../src/intelligence/site/headingFont.ts'

// Our own two letterings and our one script travel inside the page. Only those exact bytes are set aside, once each; any other url( or script still fails.
const bare=html=>html.replace(HEADING_FONT_CSS,'').replace(SERIF_FONT_CSS,'').replace(`<script>${SOLID_SCRIPT}</script>`,'')

const variants=[
  ...templates.map(({id})=>({id})),
  ...['bakery','florist','barber','fitness','design','services'].map(genre=>({id:'solstice',genre})),
]
const render=({id,genre},shade='original',copy=initialCopy(id))=>siteHTML(id,copy,shade,!!genre,genre)
const svg=html=>html.match(/<svg[^>]*>[\s\S]*?<\/svg>/)[0].replace(/ class="scene" data-m="[^"]+"/,'')

function luminance(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(c=>{
    const s=Number.parseInt(c,16)/255
    return s<=.04045?s/12.92:((s+.055)/1.055)**2.4
  })
  return .2126*r+.7152*g+.0722*b
}
function contrast(a,b){
  const [min,max]=[a,b].map(luminance).sort((x,y)=>x-y)
  return (max+.05)/(min+.05)
}

test('all nine draft styles retain their own art under one shared theme',()=>{
  const illustrations=variants.map(v=>svg(render(v,'blue')))
  assert.equal(new Set(illustrations).size,9)
  for(const {id} of templates){
    assert.equal(decodeURIComponent(thumbnail(id).split(',')[1]),svg(render({id})))
  }
})

test('all 81 exported combinations use local artwork, readable color pairs and anchor navigation',()=>{
  for(const variant of variants)for(const shade of ['original',...Object.keys(colors)]){
    const html=render(variant,shade)
    const [paper,ink,accent,tint]=html.match(/:root\{[^}]+/)[0].match(/#[a-f0-9]{6}/gi)
    for(const [a,b] of [[paper,ink],[paper,accent],[tint,ink]]){
      assert.ok(contrast(a,b)>=4.5,'low contrast '+a+' '+b)
    }
    assert.match(html,/Fictional template[\s\S]*?<h1/)
    assert.match(html,/:focus-visible/)
    assert.match(html,/prefers-reduced-motion:no-preference/)
    assert.doesNotMatch(bare(html),/<(?:script|form|iframe|object|embed|link|img|image)\b|@import|url\s*\(|\bsrc\s*=|\son\w+\s*=/i)
    assert.doesNotMatch(svg(html),/NaN|undefined|var\(|Infinity/)
    const anchors=[...html.matchAll(/href="([^"]+)"/g)]
    assert.equal(anchors.length,5)
    for(const [,href] of anchors){
      assert.match(href,/^#[a-z]+$/)
      assert.ok(html.includes('id="'+href.slice(1)+'"'))
    }
    assert.ok(Buffer.byteLength(bare(html))<32000)
    assert.ok(Buffer.byteLength(html)<68000)
  }
})

test('genre, palette and edited content cannot insert executable art or markup',()=>{
  const source=initialCopy('ember')
  const attack='"><script>alert(1)</script>'
  for(const bad of ['constructor','__proto__',attack,['blue'],['fitness']]){
    assert.throws(()=>siteHTML('ember',source,bad,true,'fitness'))
    assert.throws(()=>siteHTML('ember',source,'original',true,bad))
    assert.throws(()=>artwork(bad,colors.blue))
  }
  assert.throws(()=>artwork('ember',['#ff0000','#ffffff',attack,'#000000']))
  const edited=Object.fromEntries(Object.keys(source).map(k=>[k,attack]))
  for(const v of variants){
    const html=render(v,'original',edited)
    assert.doesNotMatch(bare(html),/<script/)
    assert.equal(svg(html),svg(render(v)))
    assert.deepEqual(html.match(/<[^>]*>/g),render(v).match(/<[^>]*>/g))
  }
})
