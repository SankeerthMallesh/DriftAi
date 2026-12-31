/**
 * Trusted static renderer: typed document → self-contained HTML. Model text is escaped exactly
 * once; every attribute value comes from a validated token, id or escaped text; CSS, SVG
 * illustrations and the single calculator script come only from this module. The artifact
 * carries its own CSP (the script is allowed by hash only), has no forms, no remote anything.
 */
import { LIMITS } from '../contracts.ts'
import { PRICE_RE } from '../context.ts'
import type { Item, Section, SiteDocument, Theme } from './document.ts'
import { HEADING_FONT_CSS, HEADING_FONT_LETTERS, SERIF_FONT_CSS } from './headingFont.ts'
import { compositionCss, compositionFor, offerOf, type Composition } from './composition.ts'
import { guessArt, ILLUSTRATIONS, illustrationSvg, type Illustration } from './illustrations.ts'
import { solidModel } from './solids.ts'
import { SOLID_SCRIPT, SOLID_SCRIPT_SHA256 } from './solidScript.ts'
import { FILM_CSS, filmHtml, filmLength, nameWidth, scrollCss, TITLE_CSS, type FilmStop } from './finish.ts'
import { defaultLogo, logoSvg, type Logo, type LogoColors } from './logo.ts'
import { flavors, isDark, resolvePalette, styleCss } from './theme.ts'

export { guessArt } from './illustrations.ts'
export { PALETTE } from './theme.ts'

export const RENDERER_VERSION = 'drift-site-renderer/9'

/** The only two scripts a Drift site may contain, each fixed text allowed by its hash. First, the price calculator. */
export const CALC_SCRIPT = String.raw`(()=>{for(const c of document.querySelectorAll('[data-calc]')){const opts=[...c.querySelectorAll('.calc-opt')];if(!opts.length)continue;let q=1,cur=opts.find(o=>o.getAttribute('aria-pressed')==='true')||opts[0];const qty=c.querySelector('[data-qty]'),tot=c.querySelector('[data-total]'),line=c.querySelector('[data-line]'),name=c.querySelector('[data-sum-name]');const fmt=(s,n)=>s+(Math.round(n*100)%100?n.toFixed(2):String(Math.round(n)));const draw=()=>{const p=Number(cur.dataset.price)||0,s=cur.dataset.cur||'';qty.textContent=String(q);name.textContent=cur.dataset.name||'';line.textContent=p?fmt(s,p)+' × '+q:'Free';tot.textContent=p?fmt(s,p*q):'Free';for(const o of opts)o.setAttribute('aria-pressed',o===cur?'true':'false')};for(const o of opts)o.addEventListener('click',()=>{cur=o;draw()});for(const b of c.querySelectorAll('[data-step]'))b.addEventListener('click',()=>{q=Math.min(30,Math.max(1,q+Number(b.dataset.step)));draw()});draw()}})()`
export const CALC_SCRIPT_SHA256 = '0KyFdOZtUpqIOuSswyLw1NdKp+rSyMQfoBpbjRb4rqA='
/** Second, the picture that turns into the next thing for sale. Without it the first picture and the whole list still show. */
export const SPIN_SCRIPT = String.raw`(()=>{const calm=matchMedia('(prefers-reduced-motion:reduce)');for(const root of document.querySelectorAll('[data-spin]')){const picks=[...root.querySelectorAll('.pick')],arts=[...root.querySelectorAll('.turn .illo')],turn=root.querySelector('.turn');if(!turn||picks.length<2||arts.length!==picks.length)continue;let next=0,at=0,goal=0,frame=0,then=0;const show=()=>{root.dataset.at=String(next);arts.forEach((a,i)=>a.classList.toggle('on',i===next))};const step=now=>{const dt=Math.min(.032,(now-then)/1000||.016);then=now;at+=(goal-at)*(1-Math.exp(-dt*7));if(goal-at<.5)at=goal;if(goal-at<270)show();turn.style.transform=at===goal?'':'rotateY('+at%360+'deg)';frame=at===goal?0:requestAnimationFrame(step)};picks.forEach((b,i)=>b.addEventListener('click',()=>{if(i===next)return;next=i;picks.forEach((p,n)=>p.setAttribute('aria-pressed',String(n===i)));if(calm.matches)return show();goal+=360;if(!frame){then=performance.now();frame=requestAnimationFrame(step)}}))}})()`
export const SPIN_SCRIPT_SHA256 = 'dVfltyGEnUvlbaDMZbU4AyTavkXXzorLPTsXcz0YbtI='

export const ARTIFACT_CSP =
  `default-src 'none'; script-src 'sha256-${CALC_SCRIPT_SHA256}' 'sha256-${SPIN_SCRIPT_SHA256}' 'sha256-${SOLID_SCRIPT_SHA256}'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'`

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ESC[c])
}
const ID_RE = /^[a-z][a-z0-9-]{0,31}$/
function safeId(id: string): string {
  if (!ID_RE.test(id)) throw new Error('renderer received an invalid id')
  return id
}

function hashNum(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return Math.abs(h)
}

/** A short navigation label: the first clause if it's short, else whole words up to ~24 chars. */
export function shortLabel(t: string): string {
  const clause = t.split(/[,:;–—.?!]/)[0].trim()
  if (clause.length >= 3 && clause.length <= 26) return clause
  if (t.length <= 26) return t
  const words = t.split(/\s+/)
  let out = ''
  for (const w of words) {
    if ((out ? out.length + 1 : 0) + w.length > 24) break
    out = out ? `${out} ${w}` : w
  }
  return `${out || t.slice(0, 24)}…`
}

function paragraphs(text: string | undefined, cls = ''): string {
  if (!text) return ''
  return text
    .split(/\n{1,}/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => `<p${cls ? ` class="${cls}"` : ''}>${escapeHtml(p)}</p>`)
    .join('')
}

const eyebrow = (s: Section) => (s.eyebrow ? `<p class="eyebrow">${escapeHtml(s.eyebrow)}</p>` : '')
/** A drawing, with the same thing as a real object for SOLID_SCRIPT to put in its place. */
const illo = (id: Illustration, seed: string, label = '') => illustrationSvg(id, hashNum(seed), label ? escapeHtml(label) : '').replace('<svg ', `<svg data-m="${solidModel(id)}" `)

/** AI pictures for this render, keyed by slot ("<sectionId>" or "<sectionId>/<itemIndex>"). */
export type SiteImages = ReadonlyMap<string, string>
const PHOTO_URL = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/
export const MAX_PHOTO_URL = 400_000
let IMAGES: SiteImages = new Map()
function photoTag(key: string, alt: string): string | null {
  const src = IMAGES.get(key)
  if (!src || src.length > MAX_PHOTO_URL || !PHOTO_URL.test(src)) return null
  return `<img class="photo" src="${src}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">`
}
/** A picture if one was made for this slot, else the built-in illustration. */
function visual(key: string, alt: string, art: Illustration | null, seed: string): string {
  return photoTag(key, alt) ?? (art ? illo(art, seed) : '')
}

/** "cardamom buns, a knotted bun…" unless the description already starts with the name. */
function subjectFirst(title: string, photo: string): string {
  const t = title.trim()
  const head = t.toLowerCase().replace(/s$/, '')
  if (!t || photo.trim().toLowerCase().startsWith(head)) return photo
  // Lower case and a comma, not "Basic Tune-up: …": a capitalised label reads like a caption and
  // the picture AI painted it across the image.
  return `${t.toLowerCase()}, ${photo}`
}

/** The places a picture would go, most important first, with what it should show. */
export function imageSlots(doc: SiteDocument, max = 5): Array<{ key: string; prompt: string; alt: string }> {
  const out: Array<{ key: string; prompt: string; alt: string }> = []
  // The business's name stays out of picture prompts: given a name, the picture AI paints it on a
  // sign or a fake logo (a ramen hero came back with a misspelt shop sign).
  const ctx = doc.purpose
  const nameRe = doc.name.trim() ? new RegExp(doc.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null
  // Every prompt says what kind of business it is for, so "a punctured tyre" at a bike shop is a
  // bicycle tyre, not a car's.
  const kind = doc.purpose.trim().toLowerCase().replace(/[.!?]+$/, '')
  const withKind = (p: string) => !kind || kind.length > 60 || p.toLowerCase().includes(kind) ? p : `${p.replace(/[.\s]+$/, '')}, for ${kind}`
  const clean0 = (p: string) => nameRe ? p.replace(nameRe, ' ').replace(/\s+([,.:;])/g, '$1').replace(/^[\s,.:;]+/, '').replace(/\.{2,}/g, '.').replace(/\s{2,}/g, ' ').trim() || p : p
  const clean = (p: string) => clean0(withKind(p))
  for (const s of doc.page.sections) {
    if (s.kind === 'hero' || (s.kind === 'text' && s.layout === 'split') || (s.kind === 'steps' && (s.art || s.photo))) {
      out.push({ key: s.id, prompt: clean(s.photo ?? `${s.heading}. For ${ctx}`), alt: s.photo ?? s.heading })
    }
    if ((s.kind === 'services' && s.layout === 'cards') || (s.kind === 'pricing' && s.layout === 'cards') || s.kind === 'gallery') {
      // The card's name leads the prompt so the picture shows that product, not just whatever the
      // description mentions first.
      ;(s.items ?? []).forEach((it, n) => out.push({ key: `${s.id}/${n}`, prompt: clean(it.photo ? subjectFirst(it.title, it.photo) : `${it.title.toLowerCase()}, ${it.body}. For ${ctx}`), alt: it.photo ?? it.title }))
    }
  }
  return out.slice(0, max)
}

/** The hero's picture when there is no photo: a card listing what the business offers (with the
 *  prices the person gave), so the first screen shows the real offer instead of clip art. */
function heroPanel(doc: SiteDocument): string {
  const offer = offerOf(doc, 4)
  if (!offer) return ''
  const { items } = offer
  const art = doc.page.sections[0].art ?? guessArt(`${doc.name} ${doc.purpose}`)
  const rows = items.map(it => `<li><span>${escapeHtml(it.title)}</span>${it.price ? `<b>${escapeHtml(it.price)}</b>` : ''}</li>`).join('')
  const chips = (doc.highlights ?? []).slice(0, 2).map(h => `<span>${escapeHtml(h)}</span>`).join('')
  // One real object standing on the card, so the first screen has something to look at.
  return `${art ? `<div class="panel-obj" aria-hidden="true">${illo(art, doc.name)}</div>` : ''}<div class="panel" role="img" aria-label="${escapeHtml(`${offer.heading}: ${items.map(it => it.title + (it.price ? ` ${it.price}` : '')).join(', ')}`)}"><div class="panel-top"><p>${escapeHtml(offer.heading)}</p></div><ul aria-hidden="true">${rows}</ul>${chips ? `<div class="panel-chips" aria-hidden="true">${chips}</div>` : ''}</div>`
}

/** A drawing in up to four layers, back to front, so it can come apart and go together again. */
function pieces(svg: string): string {
  const shapes = svg.match(/<(?:path|circle|ellipse|rect)\b[^>]*\/>/g) ?? []
  const solid = shapes.filter(x => !/class="i-(?:bg|shadow)"/.test(x)), layers = Math.min(4, solid.length)
  if (layers < 2) return svg
  const groups = Array.from({ length: layers }, (_, n) => `<g class="y${n + 4 - layers}">${solid.slice(Math.round(n * solid.length / layers), Math.round((n + 1) * solid.length / layers)).join('')}</g>`)
  return svg.slice(0, svg.indexOf('>') + 1) + groups.join('') + '</svg>'
}

/** The drawings that belong to this business: the opening one, then one for each thing it names. */
function artsOf(doc: SiteDocument, fallback: Illustration | null): Illustration[] {
  const main = doc.page.sections[0].art ?? fallback
  const named = doc.page.sections.flatMap(s => [...(s.items ?? []).map(it => it.art ?? guessArt(it.title)), s.art ?? null]).filter((a): a is Illustration => a !== null)
  return [...new Set([...(main ? [main] : []), ...named])]
}
/** A different drawing for every item, or none: the same one three times says nothing. */
function itemArts(items: Item[]): Illustration[] | null {
  if (!LOOK || IMAGES.size) return null
  const arts = items.map(it => it.art ?? guessArt(it.title) ?? guessArt(it.body)).filter((a): a is Illustration => a !== null)
  return items.length > 1 && new Set(arts).size === items.length ? arts : null
}
/** The film's stops: what is for sale, one object each. With one drawing for it all, the camera goes round that instead. */
function filmStops(doc: SiteDocument, items: Item[], fallback: Illustration | null): FilmStop[] {
  const own = items.map(it => it.art ?? guessArt(it.title)), main = doc.page.sections[0].art ?? fallback
  const each = own.every(a => a !== null) && new Set(own).size === items.length
  if (IMAGES.size || (!each && !main)) return []
  const rooms = [resolvePalette(doc.theme).field, ...flavors(doc.theme)], shown = each ? items : items.slice(0, 3)
  return [...shown.map((it, n) => ({ model: solidModel(each ? own[n]! : main!), say: escapeHtml(it.title), more: it.price ? escapeHtml(it.price) : '', back: rooms[n % rooms.length] })), { model: '', say: escapeHtml(doc.name), back: resolvePalette(doc.theme).band }]
}
const tilt = (inner: string) => `<div class="tilt">${inner}</div>`

/** The opening picture for this kind of business (see composition.ts), filling its side of the
 *  screen. Drawings come from what the page offers, so two bakeries don't open on the same shelf. */
function signature(kind: Composition, doc: SiteDocument, hero: Section, fallback: Illustration | null): string {
  const photo = photoTag(hero.id, hero.photo ?? hero.heading)
  const offer = offerOf(doc, 4)
  const arts = artsOf(doc, fallback)
  const draw = (n: number) => illo(arts[n % arts.length], `${hero.id}-${n}`)
  const said = offer ? escapeHtml(`${offer.heading}: ${offer.items.map(it => it.title + (it.price ? ` ${it.price}` : '')).join(', ')}`) : ''
  const price = (it: Item) => it.price ? `<b>${escapeHtml(it.price)}</b>` : ''
  const box = (cls: string, inner: string, label = '') => `<div class="hero-art ${cls}"${label ? ` role="img" aria-label="${label}"` : ''}>${inner}</div>`
  const list = (cls: string) => `<ul class="sig-list ${cls}" aria-hidden="true">${offer!.items.map(it => `<li><span>${escapeHtml(it.title)}</span>${price(it)}</li>`).join('')}</ul>`
  if (kind === 'wall' || kind === 'window') {
    // The page's own photos, or drawings if it has none. The two side by side look like a mistake.
    const photos = [...IMAGES.keys()].map(key => photoTag(key, key === hero.id ? hero.photo ?? hero.heading : '')).filter((x): x is string => x !== null)
    // The same drawing twice looks like a mistake, so there are only as many frames as pictures.
    const count = Math.min(3, photos.length || arts.length)
    const at = (n: number) => photos[n] ?? draw(n)
    if (kind === 'window' && count && !(photo && count === 1)) {
      // Three arches in a row: the middle one is the tallest, so the main picture goes there.
      const order = count === 1 ? [0] : hero.layout === 'split' ? [0, 1] : count === 3 ? [1, 0, 2] : [1, 0]
      return box('sig-window', `<ul class="sig-list${count === 1 ? ' one' : count === 2 ? ' two' : ''}" role="presentation">${order.map(n => `<li>${at(n)}</li>`).join('')}</ul>`)
    }
    if (count === 3) return box('sig-wall', `<ul class="sig-list" role="presentation">${[0, 1, 2].map(n => `<li>${at(n)}</li>`).join('')}</ul>`)
  }
  if (photo) return box('is-photo sig-photo', photo)
  if (offer) {
    // Food comes in flavours, and other shops qualify once two things they sell look different.
    const sold = offer.items.map(it => it.art ?? guessArt(it.title))
    if (arts.length && offer.items.some(it => it.price) && (kind === 'shelf' || (kind === 'board' && new Set(sold.map(a => a ?? arts[0])).size > 1))) {
      const turn = offer.items.map((_, n) => pieces(illo(sold[n] ?? arts[0], `${hero.id}-${n}`)).replace('class="illo"', `class="illo f${n}${n ? '' : ' on'}"`)).join('')
      const picks = offer.items.map((it, n) => `<button type="button" class="pick" aria-pressed="${n === 0}"><span>${escapeHtml(it.title)}</span>${price(it)}</button>`).join('')
      return `<div class="hero-art sig-spin is-panel" data-spin data-at="0"><div class="in"><div class="pic" aria-hidden="true"><div class="turn">${tilt(turn)}</div></div><div class="sig-list plain" role="group" aria-label="${escapeHtml(offer.heading)}">${picks}</div></div></div>`
    }
    if (kind === 'ledger' || !arts.length) return box('sig-ledger is-panel', (arts.length ? `<div class="led-obj">${tilt(pieces(draw(0)))}</div>` : '') + list(''), said)
    if (offer.items.some(it => it.price)) return box('sig-board is-panel', `<div class="in"><div class="pic">${tilt(pieces(draw(0)))}</div>${list('plain')}</div>`, said)
  }
  return arts.length ? box('sig-poster', tilt(pieces(draw(0)))) : ''
}

function blobArt(kind: 'abstract' | 'geometry', seed: string): string {
  const n = hashNum(seed)
  return `<div class="blob blob-${kind} v${n % 3}" aria-hidden="true"><span></span><span></span><span></span></div>`
}

let LOOK: Composition | null = null
let LINK_TARGETS: ReadonlyMap<string, { index: number; kind: Section['kind'] }> = new Map()
/** A section's link, when it helps: the hero and the closing call to action always; any other
 *  section only when it jumps somewhere useful (contact, pricing, booking), not just to the next section. */
function linkHtml(s: Section, cls: string): string {
  if (!s.link) return ''
  if (s.kind !== 'hero' && s.kind !== 'cta') {
    const here = LINK_TARGETS.get(s.id)
    const there = LINK_TARGETS.get(s.link.targetId)
    if (!here || !there || there.index === here.index + 1 || !['contact', 'pricing', 'cta'].includes(there.kind)) return ''
  }
  // A button is one line. Only a label too long for a small phone may take two.
  return `<a class="${cls}${s.link.label.length > 20 ? ' long' : ''}" href="#${safeId(s.link.targetId)}">${escapeHtml(s.link.label)}</a>`
}

/** "$65" → { cur: "$", amount: 65 }; "Free" → amount 0. */
function parsePrice(p: string): { cur: string; amount: number } {
  const m = p.match(/^([$€£])\s?(\d{1,6})(?:[.,](\d{1,2}))?$/)
  if (!m) return { cur: '', amount: 0 }
  return { cur: m[1], amount: Number(`${m[2]}.${m[3] ?? '0'}`) }
}

function priceHtml(it: Item): string {
  if (!it.price) return ''
  return `<p class="price"><b>${escapeHtml(it.price)}</b>${it.unit ? ` <small>${escapeHtml(it.unit)}</small>` : ''}</p>`
}

function cardsHtml(items: Item[], seed: string, withArt: boolean, plans = false): string {
  // All cards get a picture or none do, so the row stays even.
  if (!withArt && items.every((_, n) => IMAGES.has(`${seed}/${n}`))) withArt = true
  const objects = itemArts(items)
  // Among three or more prices, the one the owner labelled stands out, as on a good pricing page.
  // Nothing is picked for them: no label, or several, and all the cards look the same.
  const labelled = plans && items.length >= 3 ? items.filter(it => it.tag && !PRICE_RE.test(it.tag)) : []
  return `<ul class="cards n-${Math.min(items.length, 8)}" role="list">${items
    .map((it, n) => {
      const art = withArt ? (it.art ?? guessArt(`${it.title} ${it.body}`)) : null
      const photo = photoTag(`${seed}/${n}`, it.photo ?? it.title)
      // A tag that is (or repeats) a price would show the price twice on the card.
      const tag = it.tag && !PRICE_RE.test(it.tag) && it.tag !== it.price ? it.tag : undefined
      // A real photo gets the full picture panel; without one, a small icon beside the title
      // reads as design rather than a big piece of clip art.
      const pic = photo ? `<div class="pic is-photo">${photo}${tag ? `<span class="tag">${escapeHtml(tag)}</span>` : ''}</div>` : ''
      const object = !photo && objects ? `<div class="pic obj" aria-hidden="true">${tilt(pieces(illo(objects[n], `${seed}-${n}`)))}</div>` : ''
      const icon = !photo && !object && art ? `<span class="card-ico" aria-hidden="true">${illo(art, `${seed}-${n}`)}</span>` : ''
      const tagInline = !pic && tag ? `<span class="tag inline">${escapeHtml(tag)}</span>` : ''
      return `<li class="card${pic ? ' has-pic' : ''}${object ? ' has-obj' : ''}${labelled.length === 1 && labelled[0] === it ? ' is-pick' : ''}">${pic || object}<div class="card-b">${icon || tagInline ? `<div class="card-top">${icon}${tagInline}</div>` : ''}<h3>${escapeHtml(it.title)}</h3>${paragraphs(it.body)}${priceHtml(it)}</div></li>`
    })
    .join('')}</ul>`
}

function calculatorHtml(s: Section): string {
  const items = s.items ?? []
  const opts = items
    .map((it, n) => {
      const { cur, amount } = parsePrice(it.price ?? '')
      return `<button type="button" class="calc-opt" aria-pressed="${n === 0 ? 'true' : 'false'}" data-price="${amount}" data-cur="${escapeHtml(cur)}" data-name="${escapeHtml(it.title)}"><span>${escapeHtml(it.title)}</span><small>${escapeHtml(it.price ?? '')}${it.unit ? ` ${escapeHtml(it.unit)}` : ''}</small></button>`
    })
    .join('')
  const first = items[0]
  const fp = parsePrice(first?.price ?? '')
  const firstTotal = fp.amount ? escapeHtml(first.price ?? '') : 'Free'
  const ask = s.link ? `<a class="btn full" href="#${safeId(s.link.targetId)}">${escapeHtml(s.link.label)}</a>` : ''
  return `<div class="calc" data-calc><div class="calc-panel"><h3>Choose</h3><div class="calc-pick" role="group" aria-label="${escapeHtml(s.heading)}">${opts}</div><h3>How many</h3><div class="stepper"><button type="button" data-step="-1" aria-label="One fewer">−</button><output data-qty aria-live="polite">1</output><button type="button" data-step="1" aria-label="One more">+</button></div></div><aside class="calc-sum" aria-live="polite"><h3>Estimate</h3><ul><li><span data-sum-name>${escapeHtml(first?.title ?? '')}</span><span data-line>${firstTotal} × 1</span></li></ul><div class="tot"><small>Total</small><b data-total>${firstTotal}</b></div>${ask}<p class="fine">An estimate only. Nothing is paid here.</p></aside></div><noscript><p class="fine">Turn on JavaScript to add up a total.</p></noscript>`
}

function sectionHtml(s: Section, index: number, doc: SiteDocument, fallbackArt: Illustration | null): string {
  const id = safeId(s.id)
  // Only a label the draft gave. Numbering every section (01, 02…) says nothing to a visitor.
  const eb = eyebrow(s)
  const layout = `l-${escapeHtml(s.layout)}`
  const h = index === 0 ? 'h1' : 'h2'
  // A headline that is really a sentence steps down one size, so the button stays on the first screen.
  const how = [index === 0 && s.heading.length > 44 ? 'long' : '', /^[“"‘]/.test(s.heading) ? 'hang' : ''].filter(Boolean).join(' ')
  const long = how ? ` class="${how}"` : ''
  const heading = `<${h} id="${id}-title"${long}>${escapeHtml(s.heading)}</${h}>`
  const body = paragraphs(s.body)
  const items = s.items ?? []
  // A second ground only where it does a job: behind cards and the price calculator. Striping every
  // other section makes each page look like the same template.
  const tone = (s.kind === 'services' || s.kind === 'pricing') && s.layout !== 'rows' && !LOOK ? ' alt' : ''
  const open = (cls: string) => `<section id="${id}" class="sec ${cls} ${layout}${tone}" aria-labelledby="${id}-title"><div class="w">`
  const close = `</div></section>`
  switch (s.kind) {
    case 'hero': {
      const art = s.art ?? fallbackArt
      const panel = IMAGES.has(s.id) || s.layout === 'editorial' || s.layout === 'image-led' ? '' : heroPanel(doc)
      const pv = panel || (s.layout==='editorial'&&!s.art&&!IMAGES.has(s.id)?'':visual(s.id, s.photo ?? s.heading, art, s.id))
      const visualHtml = panel ? `<div class="hero-art is-panel">${panel}</div>` : pv ? `<div class="hero-art${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</div>` : s.artwork && s.artwork !== 'none' ? `<div class="hero-art">${blobArt(s.artwork, s.id)}</div>` : ''
      const sig = LOOK ? signature(LOOK, doc, s, fallbackArt) : ''
      const visual_ = sig || visualHtml
      const next = doc.page.sections[1]
      const second = next && (!s.link || s.link.targetId !== next.id) ? `<a class="textlink" href="#${safeId(next.id)}">${escapeHtml(shortLabel(next.eyebrow && next.eyebrow.length <= 24 ? next.eyebrow : next.heading))} →</a>` : ''
      return `<section id="${id}" class="sec hero ${layout}${visual_ ? ' has-art' : ''}${sig ? ' has-sig' : ''}" aria-labelledby="${id}-title"><div class="w"><div class="hero-copy">${s.eyebrow ? `<p class="eyebrow pill">${escapeHtml(s.eyebrow)}</p>` : ''}${heading}${paragraphs(s.body, 'lead')}<div class="actions">${linkHtml(s, 'btn')}${second}</div></div>${visual_}</div></section>`
    }
    case 'text': {
      const art = s.layout === 'split' ? (s.art ?? guessArt(`${s.heading} ${s.body ?? ''}`) ?? fallbackArt) : null
      const pv = s.layout === 'split' ? visual(s.id, s.photo ?? s.heading, art, s.id) : ''
      return `${open('text')}<div class="${pv ? 'showcase' : 'prose-wrap'}"><div><div class="t-head">${eb}${heading}</div><div class="prose">${body}</div>${linkHtml(s, 'textlink')}</div>${pv ? `<figure class="shot${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</figure>` : ''}</div>${close}`
    }
    case 'services': {
      const withArt = items.every(it => it.art ?? guessArt(`${it.title} ${it.body}`))
      const thumbs = s.layout === 'rows' ? itemArts(items) : null
      return `${open('services')}<div class="sec-head">${eb}${heading}${body}</div>${s.layout === 'rows' ? `<ul class="rows${thumbs ? ' has-obj' : ''}" role="list">${items.map((it, n) => `<li>${thumbs ? `<span class="thumb" aria-hidden="true">${illo(thumbs[n], `${s.id}-${n}`)}</span>` : ''}<h3>${escapeHtml(it.title)}</h3><div>${paragraphs(it.body)}</div>${priceHtml(it)}</li>`).join('')}</ul>` : cardsHtml(items, s.id, withArt)}${linkHtml(s, 'textlink')}${close}`
    }
    case 'steps': {
      const pv = s.art || s.photo ? visual(s.id, s.photo ?? s.heading, s.art ?? null, s.id) : ''
      const list = `<ol class="step-list">${items.map((it, n) => `<li class="step"><b class="num" aria-hidden="true">${n + 1}</b><div><h3>${escapeHtml(it.title)}</h3>${paragraphs(it.body)}</div></li>`).join('')}</ol>`
      return `${open('steps')}<div class="${pv ? 'showcase flip' : `steps-wrap n-${items.length}`}">${pv ? `<figure class="shot${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</figure>` : ''}<div>${eb}${heading}${body}${list}${linkHtml(s, 'textlink')}</div></div>${close}`
    }
    case 'pricing': {
      if (s.layout === 'calculator') return `${open('pricing')}<div class="sec-head">${eb}${heading}${body}</div>${calculatorHtml(s)}${close}`
      const withArt = items.every(it => it.art ?? guessArt(`${it.title} ${it.body}`))
      return `${open('pricing')}<div class="sec-head">${eb}${heading}${body}</div>${cardsHtml(items, s.id, withArt, true)}${linkHtml(s, 'btn')}${close}`
    }
    case 'faq':
      return `${open('faq')}<div class="faq-grid"><div class="sec-head">${eb}${heading}${body}</div><div class="qa">${items
        .map(it => `<details><summary>${escapeHtml(it.title)}</summary>${paragraphs(it.body)}</details>`)
        .join('')}</div></div>${close}`
    case 'gallery': {
      const kind = s.artwork === 'geometry' ? 'geometry' : 'abstract'
      const tiles = (items.length ? items : [{ title: '', body: '' }, { title: '', body: '' }, { title: '', body: '' }] as Item[])
        .map((it, n) => {
          const art = it.art ?? (it.title ? guessArt(`${it.title} ${it.body}`) : null)
          const photo = photoTag(`${s.id}/${n}`, it.photo ?? it.title)
          return `<figure class="tile">${photo ? `<div class="pic is-photo">${photo}</div>` : art ? `<div class="pic">${illo(art, `${s.id}-${n}`)}</div>` : blobArt(kind, `${s.id}-${n}`)}${it.title ? `<figcaption><strong>${escapeHtml(it.title)}</strong>${it.body ? ` ${escapeHtml(it.body)}` : ''}</figcaption>` : ''}</figure>`
        })
        .join('')
      return `${open('gallery')}<div class="sec-head">${eb}${heading}${body}</div><div class="tiles">${tiles}</div>${close}`
    }
    case 'cta': {
      const near = (LOOK || doc.theme.style === 'casual' || doc.theme.style === 'bold') && !IMAGES.size ? artsOf(doc, fallbackArt).slice(0, 2) : []
      const objects = near.map((a, n) => `<span class="cta-obj" aria-hidden="true">${illo(a, `${id}-${n}`)}</span>`).join('')
      return `<section id="${id}" class="sec cta ${layout}" aria-labelledby="${id}-title"><div class="w"><div class="cta-box${objects ? ' has-obj' : ''}">${objects}<div>${eyebrow(s)}${heading}${body}</div>${linkHtml(s, 'btn light')}</div></div></section>`
    }
    case 'contact':
      // With no closing call, this is how the page ends, so it gets the closing panel.
      return `${open(LOOK && index === doc.page.sections.length - 1 && !doc.page.sections.some(x => x.kind === 'cta') ? 'contact end' : 'contact')}<div class="contact-card"><div>${eb}${heading}</div><div class="prose">${body}</div></div>${close}`
  }
}

function css(t: Theme): string {
  const p = resolvePalette(t)
  const pad = t.density === 'airy' ? 'clamp(48px, 7vw, 96px)' : 'clamp(48px, 5.5vw, 64px)'
  const radius = t.corners === 'soft' ? '16px' : '4px'
  const font = t.display === 'serif'
    ? `ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, Cambria, "Times New Roman", serif`
    : `"Avenir Next", "Segoe UI Variable Display", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
  return `:root{--iso:rotateX(-20deg) rotateY(40deg) scale(.94);--bg:${p.bg};--surface:${p.surface};--alt:${p.alt};--ink:${p.ink};--muted:${p.muted};--accent:${p.accent};--accent-ink:${p.accentInk};--fill:${p.fill};--fill-ink:${p.fillInk};--line:${p.line};--a1:${p.art1};--art:${p.art1};--a2:${p.art2};--a3:${p.art3};--band:${p.band};--band-ink:${p.bandInk};--pad:${pad};--r:${radius};--rs:calc(var(--r)*.6);--display:${font};--field:${p.field};--rb:${t.corners === 'soft' ? '999px' : '4px'};--ease:cubic-bezier(.23,1,.32,1);--body:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
${isDark(t) ? ':root{color-scheme:dark}' : ''}*{box-sizing:border-box}button,a{touch-action:manipulation}::selection{background:color-mix(in srgb,var(--accent) 30%,transparent)}html{accent-color:var(--accent);scrollbar-gutter:stable;scroll-behavior:smooth;interpolate-size:allow-keywords}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.6 var(--body);overflow-wrap:anywhere;-webkit-text-size-adjust:100%;overflow-x:clip;hanging-punctuation:first last}.hang{text-indent:-.42em}:is(.l-centered,.cta-box) .hang{text-indent:0}
.w{max-width:1200px;margin:0 auto;padding:0 24px}
.skip{position:absolute;left:-999px;top:8px;background:var(--ink);color:var(--bg);padding:8px 12px;border-radius:8px;z-index:9}.skip:focus{left:8px}
h1,h2,h3{font-family:var(--display);line-height:1.05;margin:0 0 .5em;letter-spacing:-.022em;text-wrap:balance}h1{font-size:clamp(2.5rem,6vw,4.5rem);line-height:1;letter-spacing:-.032em}h2{font-size:clamp(2rem,4vw,3rem)}h3{font-size:1.25rem;line-height:1.2;letter-spacing:-.01em}
p{margin:0 0 1em;max-width:62ch;text-wrap:pretty}p:last-child{margin-bottom:0}.lead{font-size:1.25rem;line-height:1.5;color:var(--muted);max-width:46ch}.price,.panel li b,.tot b,.stepper output,.calc-sum{font-variant-numeric:tabular-nums slashed-zero}
a:focus-visible,summary:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:6px}
.eyebrow{font:600 1rem/1.3 var(--body);color:var(--accent);margin:0 0 16px}
.eyebrow.pill{color:var(--ink)}
.l-centered .eyebrow{margin-left:auto;margin-right:auto}
.btn{display:inline-flex;align-items:center;justify-content:center;text-align:center;min-height:48px;padding:12px 24px;border-radius:var(--rb);background:var(--fill);color:var(--fill-ink);text-decoration:none;font-weight:650;border:0;transition:transform .16s var(--ease),background-color .16s ease}.btn:active{transform:scale(.97)}
.btn:not(.long),.textlink{white-space:nowrap}.btn.long{text-wrap:balance}.btn.light{background:var(--ink);color:var(--bg)}.btn.full{width:100%}
.textlink{color:var(--ink);font-weight:650;text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:5px;display:inline-block;padding:12px 0}
header.top{position:sticky;top:0;z-index:6;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.bar{display:flex;gap:16px;align-items:center;justify-content:space-between;min-height:68px}
.brand{min-width:0;display:flex;align-items:center;gap:12px;font:700 1.25rem/1.1 var(--display);color:var(--ink);text-decoration:none}.brand .mark{width:38px;height:38px;flex:none;overflow:visible}.mark,.tilt{--side:color-mix(in srgb,var(--ink) 46%,var(--field));--thick:drop-shadow(-1px -.5px 0 var(--side)) drop-shadow(-2px -1px 0 var(--side)) drop-shadow(-3px -1.6px 0 var(--side))}.mark{--side:color-mix(in srgb,var(--ink) 40%,var(--fill))}.mark>:first-child{--by:-5px -3px}.mark>:last-child{--by:5px 3px}
nav.main ul{display:flex;gap:4px 24px;list-style:none;margin:0;padding:0}nav.main a{white-space:nowrap;color:var(--muted);text-decoration:none;font-size:1rem;padding:12px 0;display:inline-block}
.bar .btn{white-space:nowrap;flex:none;min-height:44px;padding:8px 16px;font-size:1rem}
.ticker{background:var(--band);color:var(--band-ink);overflow:hidden;white-space:nowrap;font:600 1rem/1 var(--body);border-bottom:1px solid var(--line)}
.ticker-track{display:inline-flex;gap:0;padding:12px 0;animation:tick 32s linear infinite}.ticker span{display:inline-flex;align-items:center;gap:16px;padding:0 16px}.ticker span::after{content:"";width:7px;height:7px;border-radius:50%;background:var(--a1)}
@keyframes tick{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.sec{padding:var(--pad) 0;scroll-margin-top:72px}.sec.alt{background:var(--alt)}.sec:not(.alt):not(.hero):not(.cta)+.sec:not(.alt):not(.cta){padding-top:0}.sec:not(.alt):not(.hero):not(.cta)+.sec:not(.alt):not(.cta)>.w::before{content:"";display:block;height:1px;background:var(--line);margin-bottom:var(--pad)}
.hero{--hp:clamp(48px,7.5vw,96px);padding:var(--hp) 0;overflow:clip;isolation:isolate;position:relative}.hero .w{display:grid;gap:clamp(32px,6vw,96px);align-items:center}.hero.l-split.has-art .w{grid-template-columns:1.15fr .85fr}.hero.l-centered .w{text-align:center;justify-items:center}.hero.l-centered p{margin-left:auto;margin-right:auto}
.hero-art::before{content:"";position:absolute;z-index:-1;background:var(--field);inset:calc(var(--hp)*-1) -50vw calc(var(--hp)*-1) calc(clamp(18px,3vw,44px)*-1)}.hero.l-centered .hero-art::before{inset:50% -50vw calc(var(--hp)*-1)}.hero-art .i-bg,.hero-art .i-shadow{opacity:0}
.hero .actions{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;margin-top:32px}.hero.l-centered .actions{justify-content:center}
.hero-art{position:relative;width:100%;align-self:stretch;display:grid;place-items:center}.hero.l-centered .hero-art{max-width:520px}.hero-art>.illo{width:150%;max-width:680px}.hero-art>.illo,.shot>.illo{--a3:var(--surface)}.hero.l-centered .hero-art>.illo{width:100%}.hero-art>.blob{width:100%;border:0}
.illo{display:block;width:100%;height:auto}.solid[class]{filter:none!important;cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none}.solid[class]:active{cursor:grabbing}.is-solid.is-solid.is-solid{transform:none!important;animation:none!important}.i-bg{fill:var(--a3);opacity:.55}.i-1{fill:var(--a1)}.i-2{fill:var(--a2)}.i-3{fill:var(--a3)}.i-ink{fill:var(--ink)}.i-paper{fill:var(--surface)}.i-shadow{fill:var(--ink);opacity:.08}.i-line{fill:none;stroke:var(--ink);stroke-width:4;stroke-linecap:round;stroke-linejoin:round}.i-wline{fill:none;stroke:var(--surface);stroke-width:4;stroke-linecap:round;opacity:.85}
.photo{display:block;width:100%;height:100%;object-fit:cover}.hero-art.is-photo{aspect-ratio:4/5;max-height:min(74svh,680px);border-radius:var(--r);overflow:hidden}.hero.l-centered .hero-art.is-photo{aspect-ratio:16/9;max-width:none}.shot.is-photo{padding:0;overflow:hidden;aspect-ratio:4/3}.pic.is-photo{padding:0;aspect-ratio:4/3;overflow:hidden}.tile .pic.is-photo{padding:0}
.hero-art.is-photo[class]{padding:0}.hero-art.is-photo::before{display:none}
.sec-head{max-width:720px;margin-bottom:clamp(32px,4vw,48px)}.sec-head p{color:var(--muted)}
.showcase{display:grid;grid-template-columns:1fr 1fr;gap:clamp(32px,6vw,96px);align-items:center}.showcase.flip>:first-child{order:0}
.shot{margin:0;background:var(--field);border-radius:var(--r);padding:clamp(24px,4vw,48px);overflow:hidden}.shot>.illo{width:124%;margin:-12%}.shot>.solid{width:100%;margin:0}.shot .i-bg,.shot .i-shadow{opacity:0}
.text.l-centered .prose-wrap{text-align:center}.text.l-centered p{margin-left:auto;margin-right:auto}.text.l-editorial .prose-wrap>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:48px}.text.l-editorial .t-head{grid-row:span 2;align-self:start;position:sticky;top:96px}.text.l-editorial .prose p:first-child,.text.l-centered .prose p:first-child{font:400 clamp(1.25rem,2.2vw,1.5rem)/1.45 var(--display);color:var(--ink);letter-spacing:-.01em}.prose p{color:var(--muted)}
.cards{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:24px}
.cards.n-1{grid-template-columns:minmax(0,560px)}.cards.n-2,.cards.n-4{grid-template-columns:repeat(2,minmax(0,1fr))}.cards.n-3,.cards.n-5,.cards.n-6{grid-template-columns:repeat(3,minmax(0,1fr))}.cards.n-7,.cards.n-8{grid-template-columns:repeat(4,minmax(0,1fr))}
@media (min-width:1180px){.cards.n-4{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:980px){.cards.n-3,.cards.n-5,.cards.n-6,.cards.n-7,.cards.n-8{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.cards[class]{grid-template-columns:1fr}}
.cards+.btn,.cards+.textlink{margin-top:24px}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.card-top .tag.inline{margin:0}.card-ico{width:52px;height:52px;flex:none;border-radius:14px;overflow:hidden;background:color-mix(in srgb,var(--a3) 45%,var(--surface));display:grid;place-items:center}.card-ico .illo{width:130%;max-width:none;filter:none}
.hero-art.is-panel{max-width:none}
.panel{width:100%;max-width:420px;background:var(--surface);border-radius:var(--r);padding:24px 24px;text-align:left;box-shadow:0 1px 2px color-mix(in srgb,var(--ink) 10%,transparent),0 18px 40px -22px color-mix(in srgb,var(--ink) 38%,transparent)}
.panel-top{display:flex;align-items:center;gap:12px;margin-bottom:16px}.hero .panel-top p{margin:0;font:600 1rem/1.2 var(--body);color:var(--muted)}
.is-panel{display:grid;justify-items:center}.panel-obj{width:min(100%,380px);margin-bottom:-24px;position:relative;z-index:1}.panel-obj :is(.i-bg,.i-shadow),.cta-obj :is(.i-bg,.i-shadow){opacity:0}.cta-obj{display:none}.led-obj{position:relative;aspect-ratio:4/3;width:min(76%,330px);margin:8px auto -8px}
.panel ul{list-style:none;margin:0;padding:0}.panel li{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:12px 0;border-top:1px solid var(--line);font:600 1rem/1.3 var(--display);color:var(--ink)}
.panel li span{min-width:0}.panel li b{font:700 1.25rem/1 var(--display);color:var(--accent);white-space:nowrap}
.panel-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.panel-chips span{font:600 .875rem/1 var(--body);padding:8px 12px;border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,var(--surface));color:var(--ink)}

.card{background:var(--surface);border-radius:var(--r);overflow:hidden;display:flex;flex-direction:column;min-width:0;box-shadow:0 0 0 1px color-mix(in srgb,var(--ink) 9%,transparent),0 1px 2px color-mix(in srgb,var(--ink) 6%,transparent)}
.card.is-pick[class]{background:var(--band);color:var(--band-ink);box-shadow:none}.card.is-pick[class] :is(h3,.card-b p,.price small){color:var(--band-ink)}.card.is-pick[class] .price{color:var(--band-ink)!important}.card.is-pick[class] .card-b{padding:24px}.card.is-pick[class] .tag{background:var(--band-ink);color:var(--band);border:0}

.pic{position:relative;background:color-mix(in srgb,var(--a3) 45%,var(--surface));padding:16px 24px 6px}.tag{position:absolute;left:14px;top:14px;background:var(--surface);color:var(--ink);font:600 .875rem/1 var(--body);padding:8px 12px;border-radius:999px;border:1px solid var(--line)}.tag.inline{position:static;display:inline-block;align-self:flex-start;margin-bottom:12px}
.card-b{padding:24px 24px 24px;display:flex;flex-direction:column;flex:1}.card-b p{color:var(--muted)}
.price{margin:auto 0 0;padding-top:16px;color:var(--ink)!important}.price b{font:650 2rem/1 var(--display);letter-spacing:-.02em}.price small{color:var(--muted);font-size:1rem}
.rows{list-style:none;margin:0;padding:0;border-bottom:1px solid var(--line)}.rows li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:8px 48px;align-items:baseline;padding:24px 0;border-top:1px solid var(--line)}.rows h3{font-size:clamp(1.25rem,2.2vw,1.5rem);margin:0}.rows p{color:var(--muted);margin:0}.rows li>div{grid-column:2;grid-row:1;padding-right:160px}.rows .price{grid-column:2;grid-row:1;justify-self:end;padding:0;text-align:right}
.step-list{list-style:none;margin:clamp(32px,4vw,48px) 0 0;padding:0;display:grid;gap:clamp(24px,3vw,48px)}.steps-wrap.n-2 .step-list,.steps-wrap.n-4 .step-list{grid-template-columns:repeat(2,minmax(0,1fr))}.steps-wrap.n-3 .step-list,.steps-wrap.n-5 .step-list,.steps-wrap.n-6 .step-list{grid-template-columns:repeat(3,minmax(0,1fr))}.step{border-top:2px solid var(--ink);padding-top:16px;display:grid;gap:16px;align-content:start}.step h3{margin-bottom:.35em}.step p{color:var(--muted);margin:0}.num{font:600 clamp(2rem,4vw,3rem)/1 var(--display);letter-spacing:-.04em;color:var(--accent)}.showcase .step{grid-template-columns:auto 1fr;gap:24px}
.calc{display:grid;grid-template-columns:1.4fr 1fr;gap:24px;align-items:start}.calc-panel,.calc-sum{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:24px}.calc h3{font-size:1rem;margin:0 0 12px}.calc h3:not(:first-child){margin-top:24px}
.calc-pick{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.calc-opt:active,.stepper button:active{transform:scale(.97)}.stepper button{transition:transform .16s var(--ease)}.calc-opt{font:inherit;text-align:left;display:flex;flex-direction:column;gap:4px;min-height:64px;padding:16px 16px;border-radius:var(--rs);border:1.5px solid var(--line);background:var(--bg);color:var(--ink);cursor:pointer;font-weight:650;transition:transform .16s var(--ease),border-color .15s ease,background-color .15s ease}.calc-opt small{font-weight:500;color:var(--muted)}.calc-opt[aria-pressed=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--surface))}
.stepper{display:inline-flex;align-items:center;gap:6px;border:1.5px solid var(--line);border-radius:999px;padding:4px}.stepper button{font:inherit;width:44px;height:44px;border-radius:50%;border:0;background:var(--alt);color:var(--ink);font-size:1.5rem;cursor:pointer}.stepper output{min-width:40px;text-align:center;font:700 1.25rem/1 var(--display)}
.calc-sum ul{list-style:none;margin:0 0 16px;padding:0}.calc-sum li{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed var(--line);color:var(--muted)}.tot{display:flex;justify-content:space-between;align-items:baseline;margin:6px 0 16px}.tot b{font:700 2.5rem/1 var(--display)}.fine{font-size:.875rem;color:var(--muted);margin:12px 0 0}
.faq-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:32px 48px}.faq-grid .sec-head{margin:0}.qa{border-top:1px solid var(--line)}.qa details{border-bottom:1px solid var(--line);padding:6px 0}.qa summary{cursor:pointer;font-weight:650;font-size:1.25rem;min-height:56px;display:flex;align-items:center;justify-content:space-between;gap:16px;list-style:none}.qa summary::-webkit-details-marker{display:none}.qa summary::after{content:"+";font-size:1.5rem;color:var(--accent);transition:transform .2s ease}.qa details[open] summary::after{transform:rotate(45deg)}.qa details p{color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:24px}.gallery.l-editorial .tiles{grid-template-columns:1.35fr 1fr}.gallery.l-editorial .tile:first-child{grid-row:span 2;display:flex;flex-direction:column}.gallery.l-editorial .tile:first-child>.pic,.gallery.l-editorial .tile:first-child>.blob{flex:1;aspect-ratio:auto;min-height:320px}.tile .pic{display:grid;place-items:center}.tile{margin:0}.tile .pic{border-radius:var(--r);padding:24px}.tile figcaption{margin-top:12px;color:var(--muted);font-size:1rem}
.blob{position:relative;aspect-ratio:4/3;border-radius:var(--r);overflow:hidden;background:var(--surface);border:1px solid var(--line)}.blob span{position:absolute;display:block}
.blob-abstract span:nth-child(1){width:70%;height:70%;left:-10%;top:-12%;border-radius:50%;background:radial-gradient(circle at 30% 30%,var(--a1),transparent 70%)}.blob-abstract span:nth-child(2){width:65%;height:65%;right:-12%;bottom:-15%;border-radius:50%;background:radial-gradient(circle at 60% 60%,var(--a2),transparent 70%)}.blob-abstract span:nth-child(3){width:40%;height:40%;left:35%;top:30%;border-radius:50%;background:radial-gradient(circle,var(--a3),transparent 70%)}
.blob-geometry span:nth-child(1){width:46%;height:62%;left:8%;top:18%;background:var(--a1);border-radius:var(--rs)}.blob-geometry span:nth-child(2){width:38%;aspect-ratio:1;right:10%;top:12%;background:var(--a2);border-radius:50%}.blob-geometry span:nth-child(3){width:54%;height:16%;right:6%;bottom:12%;background:var(--a3);border-radius:var(--rs)}
.cta{padding:var(--pad) 0;background:var(--field)}.cta-box{display:grid;gap:32px;justify-items:center;text-align:center}.cta-box h2{font-size:clamp(2.5rem,5.4vw,4rem);line-height:1;margin-bottom:.3em}.cta-box p{margin-left:auto;margin-right:auto}.cta.l-split .cta-box{grid-template-columns:minmax(0,1fr) auto;text-align:left;justify-items:start;align-items:end}.cta.l-split .cta-box p{margin-left:0}
.contact-card{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:24px 48px;align-items:start}.contact-card h2{margin:0}.contact .prose p{color:var(--ink);font-size:clamp(1.25rem,1.9vw,1.5rem);line-height:1.45;max-width:40ch}.contact.l-centered .contact-card{grid-template-columns:minmax(0,1fr);justify-items:center;text-align:center}
footer.foot{background:var(--band);color:var(--band-ink);padding:64px 0 48px;border-top:1px solid color-mix(in srgb,var(--band-ink) 22%,var(--band))}.foot-grid{display:grid;grid-template-columns:1.4fr 1fr;gap:48px}.foot p{color:color-mix(in srgb,var(--band-ink) 88%,var(--band));max-width:44ch}.foot .foot-h{font:600 1rem/1 var(--body);letter-spacing:0;margin:0 0 16px;color:color-mix(in srgb,var(--band-ink) 88%,var(--band))}.foot ul{list-style:none;margin:0;padding:0;columns:2;gap:24px}.foot a{color:var(--band-ink);text-decoration:none;display:inline-block;padding:6px 0;opacity:.9}.foot a.brand{display:flex;color:var(--band-ink);margin-bottom:12px;opacity:1}.foot small{display:block;margin-top:32px;color:color-mix(in srgb,var(--band-ink) 88%,var(--band));font-size:.875rem}
.hero h1.long{font-size:clamp(2rem,4.4vw,3rem);max-width:20ch;line-height:1.08}
@media (max-width:860px){.gallery.l-editorial .tile:first-child{grid-row:auto}.gallery.l-editorial .tile:first-child>.pic,.gallery.l-editorial .tile:first-child>.blob{min-height:0;aspect-ratio:4/3}.text.l-editorial .t-head{position:static}.text.l-editorial .prose-wrap>div{gap:16px}nav.main{display:none}.hero.l-split.has-art .w,.showcase,.calc,.faq-grid,.foot-grid,.text.l-editorial .prose-wrap>div{grid-template-columns:1fr}.showcase .shot{order:-1}.gallery.l-editorial .tiles{grid-template-columns:1fr}.steps-wrap[class] .step-list[class]{grid-template-columns:1fr}.step{grid-template-columns:52px 1fr;gap:16px}.rows li{grid-template-columns:minmax(0,1fr) auto;gap:6px 24px}.rows li>div{grid-column:1/-1;grid-row:2;padding:0}.rows .price{grid-column:2;grid-row:1}.contact-card,.cta.l-split .cta-box{grid-template-columns:minmax(0,1fr)}.cta.l-split .cta-box{align-items:start}.hero.l-split .hero-art::before,.hero.l-editorial .hero-art::before{inset:-24px -50vw calc(var(--hp)*-1)}.hero.l-split.has-art .w,.hero.l-editorial.has-art .w{gap:64px}.hero-art{padding-top:12px}.hero-art>.illo{width:min(112%,440px);margin:-6% 0}.hero-art.is-photo{aspect-ratio:4/3}}
@media (max-width:520px){body{font-size:1rem}.w{padding:0 16px}.bar .btn{display:none}}
@media (hover:hover) and (pointer:fine){.brand:hover .mark,:is(.pic,.sig-poster):hover .tilt{transform:var(--iso)}.brand:hover .mark>*{filter:var(--thick)}.brand:hover .mark>:not(:only-child){translate:var(--by)}:is(.pic,.sig-poster):hover .tilt g{translate:var(--by);filter:var(--thick)}}
@media (hover:hover) and (pointer:fine){.btn:hover{background-color:color-mix(in srgb,var(--fill) 88%,#000)}.btn.light:hover{background-color:color-mix(in srgb,var(--ink) 86%,var(--bg))}nav.main a:hover{color:var(--ink)}.ticker:hover .ticker-track{animation-play-state:paused}.foot a:hover{opacity:1;text-decoration:underline}}
@media (hover:none){.brand:active .mark,:is(.pic,.sig-poster):active .tilt{transform:var(--iso)}.brand:active .mark>*{filter:var(--thick)}.brand:active .mark>:not(:only-child){translate:var(--by)}:is(.pic,.sig-poster):active .tilt g{translate:var(--by);filter:var(--thick)}}
@media (prefers-reduced-motion:no-preference){.mark,.mark>*,.tilt,.tilt g{transition:transform .45s var(--ease),translate .45s var(--ease),filter .45s var(--ease)}header .mark,.hero-art .tilt{animation:flat 1s .4s var(--ease) backwards}header .mark>*,.hero-art .tilt g{animation:apart 1s .4s var(--ease) backwards;animation-name:apart,thick}header .mark>:only-child{--by:0 0}@keyframes flat{from{transform:var(--iso)}}@keyframes apart{from{translate:var(--by)}}@keyframes thick{from{filter:var(--thick)}}.hero-copy>.lead{--y:8px;animation:rise .5s var(--ease) .2s both}.hero-copy>.actions{--y:4px;animation:rise .4s var(--ease) .3s both}.hero-copy>.eyebrow,.hero-art{animation:show .5s ease both}@keyframes rise{from{opacity:0;transform:translateY(var(--y,16px))}}@keyframes show{from{opacity:0}}.qa details::details-content{height:0;overflow:clip;transition:height .2s var(--ease),content-visibility .2s allow-discrete}.qa details[open]::details-content{height:auto}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.mark,.tilt{transform:none!important}.mark>*,.tilt g{translate:none!important;filter:none!important}.ticker-track{animation:none}.btn{transition:background-color .16s ease}.btn:active{transform:none}.calc-opt:active,.stepper button:active{transform:none}}
@media (prefers-reduced-transparency:reduce),(prefers-contrast:more){header.top{background:var(--bg);backdrop-filter:none}.card,.panel{box-shadow:0 0 0 1px var(--ink)}}${TITLE_CSS}${scrollCss('header.top', '.look .cta-box,.look .contact.end .contact-card')}${styleCss(t.style)}`
}

/** The site's logo choice: the person's own, or one Drift picks for the business. */
export function siteLogo(doc: SiteDocument): Logo {
  return doc.logo ?? defaultLogo({ name: doc.name, about: `${doc.purpose} ${doc.page.title}`, art: doc.page.sections[0]?.art })
}
/** Colours for a logo: on the page, or on the dark band at the bottom of the site. */
export function logoColors(theme: Theme, tone: Logo['tone'], onBand = false): LogoColors {
  const p = resolvePalette(theme)
  if (onBand) return { main: p.bandInk, on: p.band, soft: p.band, page: p.band }
  return { main: tone === 'solid' ? p.fill : p.accent, on: p.fillInk, soft: p.art3, page: p.bg }
}
function brandMark(doc: SiteDocument, onBand: boolean): string {
  const logo = siteLogo(doc)
  // A bare drawing has no plate behind it, so it takes the readable colour, never the raw one.
  const tone = logo.shape === 'none' ? 'outline' : logo.tone
  return logoSvg(logo, doc.name, logoColors(doc.theme, tone, onBand), { className: 'mark', serif: doc.theme.display === 'serif' })
}

// Extra compositions for original drafts. Existing two layouts keep their existing HTML/CSS.
const CUSTOM_HERO_CSS = `
.hero.l-editorial .w{align-items:center}.hero.l-editorial.has-art .w{grid-template-columns:minmax(0,1.5fr) minmax(0,.8fr)}
.hero.l-editorial h1{font-size:clamp(2.5rem,7vw,6rem);max-width:12ch;line-height:.96;letter-spacing:-.045em}
.hero.l-image-led.has-art{padding-top:0}.hero.l-image-led.has-art .w{grid-template-columns:minmax(0,1fr);gap:var(--hp)}
.hero.l-image-led.has-art .hero-art{grid-row:1;height:clamp(240px,46svh,480px);padding:0}
.hero.l-image-led.has-art .hero-art::before{inset:0 -50vw}
.hero.l-image-led.has-art .hero-art>.illo{width:auto;height:100%;max-width:100%}
.hero.l-image-led.has-art .hero-art.is-photo{aspect-ratio:auto;max-height:none;border-radius:0;margin-inline:calc(50% - 50vw);width:100vw;height:clamp(280px,58svh,620px)}
.hero.l-image-led.has-art .hero-copy{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px 64px}.hero.l-image-led.has-art .hero-copy>*{grid-column:2}.hero.l-image-led.has-art .hero-copy>h1{grid-column:1;grid-row:1/span 4;margin:0}.hero.l-image-led.has-art .actions{margin-top:8px}
@media(max-width:860px){.hero.l-editorial.has-art .w,.hero.l-image-led.has-art .hero-copy{grid-template-columns:minmax(0,1fr)}.hero.l-image-led.has-art .hero-copy>:is(*,h1){grid-column:1;grid-row:auto}}
`
export function renderSite(doc: SiteDocument, images: SiteImages = new Map()): string {
  IMAGES = images
  const sections = doc.page.sections
  LINK_TARGETS = new Map(sections.map((x, index) => [x.id, { index, kind: x.kind }]))
  const hero = sections[0]
  LOOK = compositionFor(doc)
  const fallbackArt = hero?.art ?? guessArt(`${doc.name} ${doc.purpose} ${doc.page.title}`)
  const short = (t: string) => escapeHtml(shortLabel(t))
  // A long FAQ heading ("Questions From Our Cyclists") would be cut off; "FAQ" says it plainly.
  const navLabel = (x: Section) => x.kind === 'faq' && !(x.eyebrow && x.eyebrow.length <= 24) && x.heading.length > 26 ? 'FAQ' : short(x.eyebrow && x.eyebrow.length <= 24 ? x.eyebrow : x.heading)
  const navItems = sections.slice(1).filter(s => s.kind !== 'cta' && !navLabel(s).endsWith('…')).slice(0, 4).map(s => `<li><a href="#${safeId(s.id)}">${navLabel(s)}</a></li>`).join('')
  const footItems = sections.slice(1).filter(s => s.kind !== 'cta').map(s => `<li><a href="#${safeId(s.id)}">${navLabel(s)}</a></li>`).join('')
  const headBtn = hero?.link ? `<a class="btn" href="#${safeId(hero.link.targetId)}">${escapeHtml(hero.link.label)}</a>` : ''
  const highlights = doc.highlights ?? []
  const ticker = highlights.length
    ? `<div class="ticker" aria-hidden="true"><div class="ticker-track">${[...highlights, ...highlights, ...highlights, ...highlights].map(h => `<span>${escapeHtml(h)}</span>`).join('')}</div></div>`
    : ''
  const needsScript = sections.some(s => s.kind === 'pricing' && s.layout === 'calculator')
  const mark = brandMark(doc, false)
  // The clean look and the simple style have a plain footer, not the dark band.
  const footMark = brandMark(doc, !LOOK && doc.theme.style !== 'simple')
  const headed = [doc.name, ...sections.flatMap(s => [s.heading, ...(s.items ?? []).flatMap(it => [it.title, it.price ?? ''])])].join(' ')
  const serif = doc.theme.display === 'serif'
  const own = LOOK && HEADING_FONT_LETTERS.test(headed)
  const headingFont = !own ? '' : serif ? SERIF_FONT_CSS + '.look{--display:"Drift Serif",Georgia,serif}' : HEADING_FONT_CSS + '.look{--display:"Drift Heading",system-ui,sans-serif}'
  // Only with a font whose widths are known: any other could run off the page.
  const em = own ? nameWidth(doc.name, serif ? 'serif' : 'sans') : 0
  const word = em ? `<p class="foot-word" aria-hidden="true" style="--em:${em}">${escapeHtml(doc.name.trim())}</p>` : ''
  // The film plays just before the list it is about.
  const offer = offerOf(doc, 4), stops = offer ? filmStops(doc, offer.items, fallbackArt) : []
  const body = sections.map((s, n) => (stops.length && s.items?.[0] === offer!.items[0] ? filmHtml(stops) : '') + sectionHtml(s, n, doc, fallbackArt)).join('\n')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex, nofollow">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(doc.page.title)}</title>
<meta name="description" content="${escapeHtml(doc.page.description)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escapeHtml(doc.page.title)}">
<meta property="og:description" content="${escapeHtml(doc.page.description)}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="${resolvePalette(doc.theme).bg}">
<meta name="generator" content="${RENDERER_VERSION}">
<style>${css(doc.theme)}${hero?.layout==='editorial'||hero?.layout==='image-led'?CUSTOM_HERO_CSS:''}${compositionCss(LOOK)}${LOOK ? `.look{${flavors(doc.theme).map((f, n) => `--f${n + 1}:${f}`).join(';')}}` : ''}${body.includes(' data-spin') ? [1, 2, 3].map(n => `.look:has([data-at="${n}"]){--field:var(--f${n})}`).join('') : ''}${headingFont}${stops.length ? `${FILM_CSS}${filmLength(stops.length)}:root{--film-end:var(--band-ink)}` : ''}</style>
</head>
<body${LOOK ? ` class="look look-${LOOK}${doc.theme.corners === 'square' ? ' sq' : ''}${isDark(doc.theme) ? ' dk' : ''}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="w bar"><a class="brand" href="#${safeId(hero?.id ?? 'main')}">${mark}${escapeHtml(doc.name)}</a>${navItems ? `<nav class="main" aria-label="Sections"><ul>${navItems}</ul></nav>` : ''}${headBtn}</div></header>
${ticker}
<main id="main">
${body}
</main>
<footer class="foot"><div class="w${word ? ' foot-in' : ''}"><div class="foot-grid"><div><a class="brand" href="#${safeId(hero?.id ?? 'main')}">${footMark}${escapeHtml(doc.name)}</a><p>${escapeHtml(doc.page.description)}</p></div><div><p class="foot-h">On this page</p><ul>${footItems}</ul></div></div><small>${escapeHtml(doc.name)} · Draft made with Drift. Not published.</small>${word}</div></footer>
${needsScript ? `<script>${CALC_SCRIPT}</script>` : ''}${body.includes(' data-m=') ? `<script>${SOLID_SCRIPT}</script>` : ''}${body.includes(' data-spin') ? `<script>${SPIN_SCRIPT}</script>` : ''}
</body>
</html>
`
  IMAGES = new Map()
  const issues = staticArtifactIssues(html)
  if (issues.length) throw new Error(`renderer produced an unsafe artifact: ${issues.join('; ')}`)
  return html
}

/** Defence in depth: the bytes we ship must not contain any of these, whatever produced them. */
export function staticArtifactIssues(html: string): string[] {
  const issues: string[] = []
  const bytes = new TextEncoder().encode(html).length
  if (bytes > LIMITS.maxRenderedHtmlBytes) issues.push(`artifact larger than ${LIMITS.maxRenderedHtmlBytes} bytes`)
  // Our own CSP and our three fixed scripts, once each, are the only allowed exceptions; strip them first.
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}">`
  let scanned = html.split(cspTag).join('')
  if (scanned.length !== html.length - cspTag.length) issues.push('CSP declaration missing or repeated')
  for (const own of [CALC_SCRIPT, SOLID_SCRIPT, SPIN_SCRIPT]) scanned = scanned.replace(`<script>${own}</script>`, () => '')
  // Our own heading fonts, exactly as built, once each. Any other font, file or address is still refused.
  scanned = scanned.replace(HEADING_FONT_CSS, '').replace(SERIF_FONT_CSS, '')
  // Our own picture tags: an inline data: image (webp/jpeg, base64 only) and escaped alt text.
  scanned = scanned.replace(/<img class="photo" src="data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}" alt="[^"<>]*" loading="lazy" decoding="async">/g, '')
  const forbidden: Array<[RegExp, string]> = [
    [/<script\b/i, 'script tag'],
    [/<(iframe|object|embed|form|input|textarea|select|math|link|base|img|video|audio|source|foreignobject|use|image|animate|set)\b/i, 'active or remote element'],
    [/\son[a-z]+\s*=/i, 'event handler attribute'],
    [/url\s*\(/i, 'CSS url()'],
    [/@import/i, 'CSS @import'],
    [/\b(?:https?|ftp|javascript|data|vbscript|file|blob):/i, 'URL scheme'],
    [/http-equiv\s*=\s*"?refresh/i, 'meta refresh'],
    [/\bsrcdoc\b|\bsrc\s*=|xlink:/i, 'src or xlink attribute'],
  ]
  for (const [re, label] of forbidden) if (re.test(scanned)) issues.push(label)
  for (const m of scanned.matchAll(/\bhref\s*=\s*"([^"]*)"/gi)) if (!/^#[a-z][a-z0-9-]{0,31}$/.test(m[1]) && m[1] !== '#main') issues.push(`non-internal link ${m[1].slice(0, 40)}`)
  const metaCsp = html.indexOf('Content-Security-Policy')
  const firstBody = html.indexOf('<body')
  if (metaCsp < 0 || metaCsp > firstBody) issues.push('CSP must come before content')
  return issues
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Safe download file name: letters, digits, hyphens only. */
export function safeFileName(name: string, version: number): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40)
  return `${slug || 'drift-site'}-v${version}.html`
}

export { ILLUSTRATIONS }
