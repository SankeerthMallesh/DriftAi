import {colors,fields,template,type Copy,type Genre,type Shade,type SiteId} from './siteData.ts'
import {artwork,filmArt,goodsArt,sceneArt} from './siteArtwork.ts'
import {SOLID_SCRIPT,SOLID_SCRIPT_SHA256} from './intelligence/site/solidScript.ts'
import {FILM_CSS,FOOT_WORD,THICK_ART,TITLE_CSS,filmHtml,filmLength,nameWidth,scrollCss} from './intelligence/site/finish.ts'
import {HEADING_FONT_CSS,HEADING_FONT_LETTERS,SERIF_FONT_CSS} from './intelligence/site/headingFont.ts'
export * from './siteData.ts'

// Thumbnails reuse only built-in art and colors. Never interpolate edited text.
export function thumbnail(id:SiteId){
  const t=template(id)
  return 'data:image/svg+xml,'+encodeURIComponent(artwork(t.id,t.palette))
}
function escapeText(value:string){
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'","&#39;")
}

const genres={
  bakery:{offer:'Bakes',about:'Our kitchen',visit:'Visit us',palette:['#fff7e9','#492113','#9f3519','#f1bf70']},
  florist:{offer:'Flowers',about:'The studio',visit:'Get in touch',palette:['#fff8f8','#381632','#98205c','#f8b6bf']},
  barber:{offer:'Services',about:'The shop',visit:'Visit us',palette:['#fcf8ed','#142637','#a52b1f','#acd3e6']},
  fitness:{offer:'Training',about:'Our approach',visit:'Get in touch',palette:['#221b24','#fff7ea','#ff9460','#554150']},
  design:{offer:'Services',about:'The practice',visit:'Get in touch',palette:['#f5f2eb','#161315','#243cba','#d7d1fc']},
  services:{offer:'Services',about:'About us',visit:'Get in touch',palette:['#f7faff','#14223c','#105696','#b7dafc']},
} as const

const rgb=(h:string)=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16))
/** The page stays nearly white with a hint of the paper colour, so the pictures carry the colour. Dark pages stay as they are. */
const plain=(h:string)=>rgb(h)[1]<128?h:'#'+rgb(h).map(v=>Math.round(255-(255-v)*.3).toString(16).padStart(2,'0')).join('')
/** Things people read as a list, a menu or a price board. The others get cards. */
const ROWS=new Set<string>(['ember','bakery','barber','florist'])
const SERIF=new Set<string>(['ember','solstice','bakery','florist'])

export function siteHTML(id:SiteId,copy:Copy,shade:Shade='original',general=false,genre:Genre='services',film=true):string{
  const original=template(id)
  if(typeof genre!=='string'||!Object.hasOwn(genres,genre))throw Error('Unknown website style.')
  if(typeof shade!=='string'||(shade!=='original'&&!Object.hasOwn(colors,shade)))throw Error('Unknown palette.')
  const t=general?genres[genre]:original
  const kind=general?genre:id
  const palette=shade==='original'?t.palette:colors[shade]
  const [paper,ink,accent,tint]=palette
  const safe={} as Copy
  for(const [key,label,limit] of fields){
    const text=copy[key]
    if(typeof text!=='string'||!text.trim()||text.length>limit||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
      throw new Error(`Enter 1–${limit} characters for ${label.toLowerCase()}.`)
    safe[key]=escapeText(text)
  }
  // The headings' own font comes along inside the page, unless they need letters it doesn't have.
  const own=HEADING_FONT_LETTERS.test([copy.name,copy.headline,copy.item1,copy.item2,copy.item3].join(' '))
  const serif=SERIF.has(kind)
  const wide=own?nameWidth(copy.name,serif?'serif':'sans'):0
  const goods=general?[]:goodsArt(id)
  // The camera's way round what this place sells, ending on its name.
  const rooms=['var(--tint)','color-mix(in srgb,var(--accent) 30%,var(--paper))','color-mix(in srgb,var(--tint) 45%,var(--paper))']
  const stops=[...([1,2,3] as const).map(i=>({model:filmArt(kind)[i-1],say:safe[`item${i}`],back:rooms[i-1]})),{model:'',say:safe.name,back:'var(--deep)'}]
  const cards=([1,2,3] as const).map(i=>`
    <article>${goods[i-1]??''}<h3 dir="auto">${safe[`item${i}`]}</h3><p dir="auto">${safe[`body${i}`]}</p></article>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'sha256-${SOLID_SCRIPT_SHA256}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe.name} · Fictional Drift template</title>
<meta property="og:title" content="Drift template">
<meta name="theme-color" content="${plain(paper)}">
<style>
:root{--paper:${paper};--ink:${ink};--accent:${accent};--tint:${tint};--page:${plain(paper)};--pale:${rgb(paper)[1]<128?ink:paper};--deep:${rgb(paper)[1]<128?paper:ink};--display:${serif?'"Drift Serif",Georgia,serif':'"Drift Heading",system-ui,sans-serif'};--em:${wide||1};--quiet:color-mix(in srgb,var(--ink) 4%,var(--page));--hair:color-mix(in srgb,var(--ink) 14%,var(--page));--side:color-mix(in srgb,var(--accent) 56%,#000);--floor:color-mix(in srgb,var(--side) 34%,transparent);--space:clamp(64px,8vw,96px);--R:clamp(24px,3vw,32px);--ease:cubic-bezier(.23,1,.32,1);color-scheme:${rgb(paper)[1]<128?'dark':'light'}}
*{box-sizing:border-box}
::selection{background:color-mix(in srgb,var(--accent) 28%,transparent)}
body{margin:0;background:var(--page);color:var(--ink);font:1rem/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere;overflow-x:clip;-webkit-text-size-adjust:100%}
main,header,footer{max-width:1200px;margin:auto;padding-inline:24px}
a{display:inline-flex;gap:12px;align-items:center;min-height:44px;color:inherit;text-underline-offset:5px;touch-action:manipulation}
a:focus-visible{outline:3px solid var(--accent);outline-offset:4px;border-radius:6px}
.note{margin:0;max-width:none;padding:8px 24px;text-align:center;font-size:.875rem;line-height:1.4;background:var(--quiet)}
header,nav,footer>div{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0 32px}
header{min-height:80px}
header b{max-width:100%;font:600 1.5rem/1.15 var(--display);letter-spacing:-.02em}
nav a{text-decoration:none}
h1,h2,h3,p{margin:0;white-space:pre-line}
h1,h2,h3{font:600 clamp(2.5rem,6vw,4.5rem)/1 var(--display);letter-spacing:-.035em;text-wrap:balance}
h2{font-size:clamp(2rem,4.6vw,3rem);line-height:1.04}
h3{font-size:1.5rem;letter-spacing:-.015em;line-height:1.15}
p{max-width:52ch;text-wrap:pretty}
.hero{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);align-items:center;gap:24px 64px}
.hero>div{padding-block:24px}
.hero p{max-width:38ch;margin:24px 0 32px;font-size:1.25rem;line-height:1.5}
.hero .art{padding:0;overflow:hidden;border-radius:var(--R)}
.art svg,.art .solid{display:block;width:100%;height:auto}
.art{--a1:var(--accent);--a2:color-mix(in srgb,var(--accent) 62%,#000);--a3:var(--pale);background:radial-gradient(110% 100% at 26% 6%,color-mix(in srgb,var(--tint) 62%,var(--pale)),var(--tint) 72%)}
.cards{--a1:color-mix(in srgb,var(--tint) 88%,var(--accent));--a2:var(--accent);--a3:var(--pale)}
.i-1{fill:var(--a1)}.i-2{fill:var(--a2)}.i-3{fill:var(--a3)}.i-ink{fill:var(--deep)}.i-paper{fill:var(--pale)}
.solid[class]{filter:none;cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.solid[class]:active{cursor:grabbing}
.hero .o{${THICK_ART}}
.cta{justify-content:center;min-height:48px;padding:12px 24px;background:var(--accent);color:var(--paper);border-radius:999px;text-decoration:none;font-weight:650;white-space:nowrap}
#offer,.info{margin-top:var(--space)}
#offer,#story,#visit{scroll-margin-top:24px}
#offer:focus,#story:focus,#visit:focus{outline:0}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:clamp(32px,4vw,48px)}
article{min-width:0;padding:32px;border-radius:var(--R);background:var(--quiet)}
article h3{margin:0 0 8px}
.good{display:block;width:100%;height:clamp(180px,20vw,240px);margin-bottom:16px;--d:.7;overflow:visible;${THICK_ART}}
.good [fill="var(--tint)"]{fill:color-mix(in srgb,var(--tint) 88%,var(--accent))}
.rows .cards{display:block;border-top:1px solid var(--hair)}
.rows article{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);align-items:baseline;gap:8px 48px;padding:32px 0;border-radius:0;background:none;border-bottom:1px solid var(--hair)}
.rows article h3{margin:0;font-size:clamp(1.5rem,2.6vw,2rem)}
.rows article p{font-size:1.25rem;line-height:1.45}
#story{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:24px 48px}
#story p{font-size:clamp(1.25rem,2.3vw,1.5rem);line-height:1.45;letter-spacing:-.01em}
#visit{--cp:clamp(24px,5vw,64px);display:grid;grid-template-columns:calc((100% + 2*var(--cp) - 48px)/2.4 - var(--cp)) minmax(0,1fr);gap:24px 48px;align-items:end;margin-top:var(--space);padding:clamp(48px,8vw,96px) var(--cp);border-radius:var(--R);background:var(--tint)}
#visit h2{font-size:clamp(2.5rem,5.4vw,4rem);line-height:1}
#visit p{font-size:1.25rem;line-height:1.5}
footer{padding-block:48px}
footer small{font-size:.875rem}
${FOOT_WORD}
.foot-word{margin-top:32px;color:var(--accent)${wide?'':';display:none'}}
.ember .art,.bakery .art{border-radius:45% 45% var(--R) var(--R) / 52% 52% var(--R) var(--R)}
:is(.design,.fitness,.barber,.solstice){--R:8px}
:is(.design,.fitness,.barber,.solstice) .cta{border-radius:4px}
@media(min-width:1000px){
  :is(.forma,.barber) .hero{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr)}
  :is(.forma,.barber) .art{grid-row:1;grid-column:1}
}
@media(max-width:700px){
  main,header,footer{padding-inline:16px}
  header{padding-block:12px 0}
  nav{flex:1 0 100%;justify-content:flex-start;gap:0 24px}
  .hero,.cards,#story,#visit,.rows article{grid-template-columns:minmax(0,1fr)}
  .hero>div:not(.art){padding-block:32px 8px}
  .rows article{padding-block:24px}
}
@media(hover:hover) and (pointer:fine){
  .cta:hover{background:color-mix(in srgb,var(--accent) 88%,#000)}
  :is(nav,footer) a:hover{text-decoration:underline}
}
@media(prefers-reduced-motion:no-preference){
  html{scroll-behavior:smooth}
  .cta{transition:transform .16s var(--ease),background-color .16s ease}
  .cta:active{transform:scale(.97)}
}
@media(forced-colors:active){.cta{border:1px solid}}
${TITLE_CSS}${scrollCss('.note','#visit')}.note{position:sticky;top:0;z-index:5}
${film?`${FILM_CSS}${filmLength(stops.length)}.film{width:100vw;margin-inline:calc(50% - 50vw);margin-top:var(--space)}:root{--film-end:var(--pale)}`:''}
${own?serif?SERIF_FONT_CSS:HEADING_FONT_CSS:''}
</style></head>
<body id="top" class="${kind}">
<p class="note">Fictional template</p>
<header><b dir="auto">${safe.name}</b>
<nav aria-label="Main"><a href="#offer">${t.offer}</a><a href="#story">Story</a><a href="#visit">Contact</a></nav></header>
<main>
<section class="hero">
  <div><h1 dir="auto">${safe.headline}</h1><p dir="auto">${safe.intro}</p>
  <a class="cta" href="#offer">View ${t.offer.toLowerCase()}</a></div>
  <div class="art">${artwork(kind,palette).replace('<svg ',`<svg class="scene" data-m="${sceneArt[kind]}" `)}</div>
</section>
${film?filmHtml(stops):''}
<section id="offer" tabindex="-1"${goods.length||!ROWS.has(kind)?'':' class="rows"'}><h2>${t.offer}</h2><div class="cards">${cards}
</div></section>
<div class="info">
  <section id="story" tabindex="-1"><h2>${t.about}</h2><p dir="auto">${safe.story}</p></section>
  <section id="visit" tabindex="-1"><h2>${t.visit}</h2><p dir="auto">${safe.details}</p></section>
</div></main>
<footer class="foot-in"><div><small>Fictional example · Drift template</small><a href="#top">Back to top</a></div><p class="foot-word" aria-hidden="true">${safe.name}</p></footer><script>${SOLID_SCRIPT}</script></body></html>`
}
