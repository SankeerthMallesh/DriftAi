/**
 * Trusted static renderer: typed document → self-contained HTML. Model text is escaped exactly
 * once; every attribute value comes from a validated token, id or escaped text; CSS, SVG
 * illustrations and the single calculator script come only from this module. The artifact
 * carries its own CSP (the script is allowed by hash only), has no forms, no remote anything.
 */
import { LIMITS } from '../contracts.ts'
import { PRICE_RE } from '../context.ts'
import type { Item, Section, SiteDocument, Theme } from './document.ts'
import { guessArt, ILLUSTRATIONS, illustrationSvg, type Illustration } from './illustrations.ts'
import { defaultLogo, logoSvg, type Logo, type LogoColors } from './logo.ts'
import { resolvePalette, styleCss } from './theme.ts'

export { guessArt } from './illustrations.ts'
export { PALETTE } from './theme.ts'

export const RENDERER_VERSION = 'drift-site-renderer/2'

/** The only script a Drift site may contain: the price calculator. Fixed text, allowed by hash. */
export const CALC_SCRIPT = String.raw`(()=>{for(const c of document.querySelectorAll('[data-calc]')){const opts=[...c.querySelectorAll('.calc-opt')];if(!opts.length)continue;let q=1,cur=opts.find(o=>o.getAttribute('aria-pressed')==='true')||opts[0];const qty=c.querySelector('[data-qty]'),tot=c.querySelector('[data-total]'),line=c.querySelector('[data-line]'),name=c.querySelector('[data-sum-name]');const fmt=(s,n)=>s+(Math.round(n*100)%100?n.toFixed(2):String(Math.round(n)));const draw=()=>{const p=Number(cur.dataset.price)||0,s=cur.dataset.cur||'';qty.textContent=String(q);name.textContent=cur.dataset.name||'';line.textContent=p?fmt(s,p)+' × '+q:'Free';tot.textContent=p?fmt(s,p*q):'Free';for(const o of opts)o.setAttribute('aria-pressed',o===cur?'true':'false')};for(const o of opts)o.addEventListener('click',()=>{cur=o;draw()});for(const b of c.querySelectorAll('[data-step]'))b.addEventListener('click',()=>{q=Math.min(30,Math.max(1,q+Number(b.dataset.step)));draw()});draw()}})()`
export const CALC_SCRIPT_SHA256 = '0KyFdOZtUpqIOuSswyLw1NdKp+rSyMQfoBpbjRb4rqA='

export const ARTIFACT_CSP =
  `default-src 'none'; script-src 'sha256-${CALC_SCRIPT_SHA256}'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; media-src 'none'`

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
const illo = (id: Illustration, seed: string, label = '') => illustrationSvg(id, hashNum(seed), label ? escapeHtml(label) : '')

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
  const offer = doc.page.sections.find(x => (x.kind === 'pricing' || x.kind === 'services') && (x.items ?? []).some(it => it.price)) ?? doc.page.sections.find(x => x.kind === 'services' && (x.items ?? []).length >= 2)
  const items = (offer?.items ?? []).slice(0, 4)
  if (items.length < 2) return ''
  const art = doc.page.sections[0].art ?? guessArt(`${doc.name} ${doc.purpose}`)
  const rows = items.map(it => `<li><span>${escapeHtml(it.title)}</span>${it.price ? `<b>${escapeHtml(it.price)}</b>` : ''}</li>`).join('')
  const chips = (doc.highlights ?? []).slice(0, 2).map(h => `<span>${escapeHtml(h)}</span>`).join('')
  return `<div class="panel" role="img" aria-label="${escapeHtml(`${offer!.heading}: ${items.map(it => it.title + (it.price ? ` ${it.price}` : '')).join(', ')}`)}"><div class="panel-top">${art ? `<span class="panel-ico">${illo(art, doc.name)}</span>` : ''}<p>${escapeHtml(offer!.heading)}</p></div><ul aria-hidden="true">${rows}</ul>${chips ? `<div class="panel-chips" aria-hidden="true">${chips}</div>` : ''}</div>`
}

function blobArt(kind: 'abstract' | 'geometry', seed: string): string {
  const n = hashNum(seed)
  return `<div class="blob blob-${kind} v${n % 3}" aria-hidden="true"><span></span><span></span><span></span></div>`
}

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
  return `<a class="${cls}" href="#${safeId(s.link.targetId)}">${escapeHtml(s.link.label)}</a>`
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

function cardsHtml(items: Item[], seed: string, withArt: boolean): string {
  // All cards get a picture or none do, so the row stays even.
  if (!withArt && items.every((_, n) => IMAGES.has(`${seed}/${n}`))) withArt = true
  return `<ul class="cards n-${Math.min(items.length, 8)}" role="list">${items
    .map((it, n) => {
      const art = withArt ? (it.art ?? guessArt(`${it.title} ${it.body}`)) : null
      const photo = photoTag(`${seed}/${n}`, it.photo ?? it.title)
      // A tag that is (or repeats) a price would show the price twice on the card.
      const tag = it.tag && !PRICE_RE.test(it.tag) && it.tag !== it.price ? it.tag : undefined
      // A real photo gets the full picture panel; without one, a small icon beside the title
      // reads as design rather than a big piece of clip art.
      const pic = photo ? `<div class="pic is-photo">${photo}${tag ? `<span class="tag">${escapeHtml(tag)}</span>` : ''}</div>` : ''
      const icon = !photo && art ? `<span class="card-ico" aria-hidden="true">${illo(art, `${seed}-${n}`)}</span>` : ''
      const tagInline = !pic && tag ? `<span class="tag inline">${escapeHtml(tag)}</span>` : ''
      return `<li class="card${pic ? ' has-pic' : ''}">${pic}<div class="card-b">${icon || tagInline ? `<div class="card-top">${icon}${tagInline}</div>` : ''}<h3>${escapeHtml(it.title)}</h3>${paragraphs(it.body)}${priceHtml(it)}</div></li>`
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

function sectionHtml(s: Section, index: number, doc: SiteDocument, fallbackArt: Illustration | null, ordinal = 0): string {
  const id = safeId(s.id)
  // The model's own label if it gave one, else a quiet section number (01, 02…).
  const eb = s.eyebrow ? eyebrow(s) : ordinal ? `<p class="kicker" aria-hidden="true">${String(ordinal).padStart(2, '0')}</p>` : ''
  const layout = `l-${escapeHtml(s.layout)}`
  const h = index === 0 ? 'h1' : 'h2'
  const heading = `<${h} id="${id}-title">${escapeHtml(s.heading)}</${h}>`
  const body = paragraphs(s.body)
  const items = s.items ?? []
  const tone = index % 2 === 1 ? ' alt' : ''
  const open = (cls: string) => `<section id="${id}" class="sec ${cls} ${layout}${tone}" aria-labelledby="${id}-title"><div class="w">`
  const close = `</div></section>`
  switch (s.kind) {
    case 'hero': {
      const art = s.art ?? fallbackArt
      const panel = IMAGES.has(s.id) || s.layout === 'editorial' || s.layout === 'image-led' ? '' : heroPanel(doc)
      const pv = panel || (s.layout==='editorial'&&!s.art&&!IMAGES.has(s.id)?'':visual(s.id, s.photo ?? s.heading, art, s.id))
      const visualHtml = panel ? `<div class="hero-art is-panel">${panel}</div>` : pv ? `<div class="hero-art${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</div>` : s.artwork && s.artwork !== 'none' ? `<div class="hero-art">${blobArt(s.artwork, s.id)}</div>` : ''
      const visual_ = visualHtml
      const next = doc.page.sections[1]
      const second = next && (!s.link || s.link.targetId !== next.id) ? `<a class="textlink" href="#${safeId(next.id)}">${escapeHtml(shortLabel(next.eyebrow && next.eyebrow.length <= 24 ? next.eyebrow : next.heading))} →</a>` : ''
      return `<section id="${id}" class="sec hero ${layout}${visual_ ? ' has-art' : ''}" aria-labelledby="${id}-title"><div class="w"><div class="hero-copy">${s.eyebrow ? `<p class="eyebrow pill">${escapeHtml(s.eyebrow)}</p>` : ''}${heading}${paragraphs(s.body, 'lead')}<div class="actions">${linkHtml(s, 'btn')}${second}</div></div>${visual_}</div></section>`
    }
    case 'text': {
      const art = s.layout === 'split' ? (s.art ?? guessArt(`${s.heading} ${s.body ?? ''}`) ?? fallbackArt) : null
      const pv = s.layout === 'split' ? visual(s.id, s.photo ?? s.heading, art, s.id) : ''
      return `${open('text')}<div class="${pv ? 'showcase' : 'prose-wrap'}"><div><div class="t-head">${eb}${heading}</div><div class="prose">${body}</div>${linkHtml(s, 'textlink')}</div>${pv ? `<figure class="shot${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</figure>` : ''}</div>${close}`
    }
    case 'services': {
      const withArt = items.every(it => it.art ?? guessArt(`${it.title} ${it.body}`))
      return `${open('services')}<div class="sec-head">${eb}${heading}${body}</div>${s.layout === 'rows' ? `<ul class="rows" role="list">${items.map(it => `<li><h3>${escapeHtml(it.title)}</h3><div>${paragraphs(it.body)}${priceHtml(it)}</div></li>`).join('')}</ul>` : cardsHtml(items, s.id, withArt)}${linkHtml(s, 'textlink')}${close}`
    }
    case 'steps': {
      const pv = s.art || s.photo ? visual(s.id, s.photo ?? s.heading, s.art ?? null, s.id) : ''
      const list = `<ol class="step-list">${items.map((it, n) => `<li class="step"><b class="num" aria-hidden="true">${n + 1}</b><div><h3>${escapeHtml(it.title)}</h3>${paragraphs(it.body)}</div></li>`).join('')}</ol>`
      return `${open('steps')}<div class="${pv ? 'showcase flip' : 'steps-wrap'}">${pv ? `<figure class="shot${pv.startsWith('<img') ? ' is-photo' : ''}">${pv}</figure>` : ''}<div>${eb}${heading}${body}${list}${linkHtml(s, 'textlink')}</div></div>${close}`
    }
    case 'pricing': {
      if (s.layout === 'calculator') return `${open('pricing')}<div class="sec-head">${eb}${heading}${body}</div>${calculatorHtml(s)}${close}`
      const withArt = items.every(it => it.art ?? guessArt(`${it.title} ${it.body}`))
      return `${open('pricing')}<div class="sec-head">${eb}${heading}${body}</div>${cardsHtml(items, s.id, withArt)}${linkHtml(s, 'btn')}${close}`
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
      return `<section id="${id}" class="sec cta ${layout}" aria-labelledby="${id}-title"><div class="w"><div class="cta-box"><div>${eyebrow(s)}${heading}${body}</div>${linkHtml(s, 'btn light')}</div></div></section>`
    }
    case 'contact':
      return `${open('contact')}<div class="contact-card">${eb}${heading}<div class="prose">${body}</div></div>${close}`
  }
}

function css(t: Theme): string {
  const p = resolvePalette(t)
  const pad = t.density === 'airy' ? 'clamp(56px, 7vw, 96px)' : 'clamp(44px, 5.5vw, 68px)'
  const radius = t.corners === 'soft' ? '22px' : '4px'
  const font = t.display === 'serif'
    ? `ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, Cambria, "Times New Roman", serif`
    : `ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
  return `:root{--bg:${p.bg};--surface:${p.surface};--alt:${p.alt};--ink:${p.ink};--muted:${p.muted};--accent:${p.accent};--accent-ink:${p.accentInk};--fill:${p.fill};--fill-ink:${p.fillInk};--line:${p.line};--a1:${p.art1};--a2:${p.art2};--a3:${p.art3};--band:${p.band};--band-ink:${p.bandInk};--pad:${pad};--r:${radius};--rs:calc(var(--r)*.6);--display:${font};--ease:cubic-bezier(.2,.7,.2,1);--body:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 var(--body);-webkit-text-size-adjust:100%;overflow-x:hidden}
.w{max-width:1160px;margin:0 auto;padding:0 24px}
.skip{position:absolute;left:-999px;top:8px;background:var(--ink);color:var(--bg);padding:8px 12px;border-radius:8px;z-index:9}.skip:focus{left:8px}
h1,h2,h3{font-family:var(--display);line-height:1.08;margin:0 0 .45em;letter-spacing:-.02em}h1{font-size:clamp(40px,6.4vw,76px)}h2{font-size:clamp(30px,4vw,48px)}h3{font-size:21px;letter-spacing:-.01em}
p{margin:0 0 1em;max-width:62ch}.lead{font-size:clamp(18px,2vw,22px);color:var(--muted)}
a:focus-visible,summary:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:6px}
.eyebrow{font:600 13px/1.2 var(--body);letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin:0 0 14px}
.kicker{display:flex;align-items:center;gap:12px;font:600 13px/1 var(--body);letter-spacing:.12em;color:var(--accent);margin:0 0 18px}.kicker::after{content:"";width:40px;height:1px;background:currentColor;opacity:.6}.l-centered .kicker,.hero.l-centered .kicker{justify-content:center}.l-centered .kicker::before{content:"";width:40px;height:1px;background:currentColor;opacity:.6}
.eyebrow.pill{display:inline-block;text-transform:none;letter-spacing:0;font-size:15px;background:var(--surface);border:1px solid var(--line);color:var(--ink);padding:7px 14px;border-radius:999px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:12px 24px;border-radius:999px;background:var(--fill);color:var(--fill-ink);text-decoration:none;font-weight:650;border:0;transition:transform .18s var(--ease)}
.btn.light{background:var(--band-ink);color:var(--band)}.btn.full{width:100%}
.textlink{color:var(--ink);font-weight:650;text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:5px;display:inline-block;padding:12px 0}
header.top{position:sticky;top:0;z-index:6;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.bar{display:flex;gap:18px;align-items:center;justify-content:space-between;min-height:68px}
.brand{display:flex;align-items:center;gap:10px;font:700 19px/1.1 var(--display);color:var(--ink);text-decoration:none}.brand .mark{width:38px;height:38px;flex:none}
nav.main ul{display:flex;gap:4px 22px;list-style:none;margin:0;padding:0}nav.main a{color:var(--muted);text-decoration:none;font-size:15px;padding:10px 0;display:inline-block}
.bar .btn{min-height:42px;padding:9px 18px;font-size:15px}
.ticker{background:var(--band);color:var(--band-ink);overflow:hidden;white-space:nowrap;font:600 15px/1 var(--body);border-bottom:1px solid var(--line)}
.ticker-track{display:inline-flex;gap:0;padding:13px 0;animation:tick 32s linear infinite}.ticker span{display:inline-flex;align-items:center;gap:18px;padding:0 18px}.ticker span::after{content:"";width:7px;height:7px;border-radius:50%;background:var(--a1)}
@keyframes tick{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.sec{padding:var(--pad) 0;scroll-margin-top:72px}.sec.alt{background:var(--alt)}
.hero{padding-top:clamp(48px,7vw,96px)}.hero .w{display:grid;gap:48px;align-items:center}.hero.l-split.has-art .w{grid-template-columns:1.1fr .9fr}.hero.l-centered .w{text-align:center;justify-items:center}.hero.l-centered p{margin-left:auto;margin-right:auto}
.hero .actions{display:flex;flex-wrap:wrap;gap:12px 22px;align-items:center;margin-top:10px}.hero.l-centered .actions{justify-content:center}
.hero-art{width:100%;max-width:560px;justify-self:center}.hero.l-centered .hero-art{max-width:460px}
.illo{display:block;width:100%;height:auto}.i-bg{fill:var(--a3);opacity:.55}.i-1{fill:var(--a1)}.i-2{fill:var(--a2)}.i-3{fill:var(--a3)}.i-ink{fill:var(--ink)}.i-paper{fill:var(--surface)}.i-shadow{fill:var(--ink);opacity:.08}.i-line{fill:none;stroke:var(--ink);stroke-width:4;stroke-linecap:round;stroke-linejoin:round}.i-wline{fill:none;stroke:var(--surface);stroke-width:4;stroke-linecap:round;opacity:.85}
.photo{display:block;width:100%;height:100%;object-fit:cover}.hero-art.is-photo{aspect-ratio:4/3;border-radius:calc(var(--r)*1.3);overflow:hidden;box-shadow:0 30px 60px -30px color-mix(in srgb,var(--ink) 50%,transparent)}.shot.is-photo{padding:0;overflow:hidden;aspect-ratio:4/3}.pic.is-photo{padding:0;aspect-ratio:4/3;overflow:hidden}.tile .pic.is-photo{padding:0}
.hero-art .illo{filter:drop-shadow(0 18px 30px color-mix(in srgb,var(--ink) 14%,transparent))}
.sec-head{max-width:720px;margin-bottom:34px}
.showcase{display:grid;grid-template-columns:1fr 1fr;gap:clamp(28px,6vw,80px);align-items:center}.showcase.flip>:first-child{order:0}
.shot{margin:0;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(14px,3vw,30px);box-shadow:0 24px 50px -32px color-mix(in srgb,var(--ink) 40%,transparent);transform:rotate(-1.2deg);transition:transform .3s var(--ease)}.flip .shot{transform:rotate(1.2deg)}
.text.l-centered .prose-wrap{text-align:center}.text.l-centered p{margin-left:auto;margin-right:auto}.text.l-editorial .prose-wrap>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:44px}.text.l-editorial .t-head{grid-row:span 2;align-self:start;position:sticky;top:96px}.text.l-editorial .prose p:first-child,.text.l-centered .prose p:first-child{font:400 clamp(20px,2.2vw,27px)/1.45 var(--display);color:var(--ink);letter-spacing:-.01em}.prose p{color:var(--muted)}.text.l-centered .kicker{justify-content:center}
.cards{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:22px}
.cards.n-1{grid-template-columns:minmax(0,560px)}.cards.n-2,.cards.n-4{grid-template-columns:repeat(2,minmax(0,1fr))}.cards.n-3,.cards.n-5,.cards.n-6{grid-template-columns:repeat(3,minmax(0,1fr))}.cards.n-7,.cards.n-8{grid-template-columns:repeat(4,minmax(0,1fr))}
@media (min-width:1180px){.cards.n-4{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:980px){.cards.n-3,.cards.n-5,.cards.n-6,.cards.n-7,.cards.n-8{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.cards[class]{grid-template-columns:1fr}}
.cards+.btn,.cards+.textlink{margin-top:26px}
.card-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.card-top .tag.inline{margin:0}.card-ico{width:52px;height:52px;flex:none;border-radius:14px;overflow:hidden;background:color-mix(in srgb,var(--a3) 45%,var(--surface));display:grid;place-items:center}.card-ico .illo{width:130%;max-width:none;filter:none}
.hero-art.is-panel{max-width:440px;width:100%}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:calc(var(--r)*1.3);padding:22px 24px 24px;box-shadow:0 30px 60px -34px color-mix(in srgb,var(--ink) 45%,transparent);transform:rotate(-1.2deg)}
.panel-top{display:flex;align-items:center;gap:12px;margin-bottom:14px}.panel-top p{margin:0;font:600 13px/1.2 var(--body);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.panel-ico{width:56px;flex:none;border-radius:14px;overflow:hidden;background:color-mix(in srgb,var(--a3) 45%,var(--surface))}.panel-ico .illo{filter:none}
.panel ul{list-style:none;margin:0;padding:0}.panel li{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:13px 0;border-top:1px solid var(--line);font:600 17px/1.3 var(--display);color:var(--ink)}
.panel li b{font:700 20px/1 var(--display);color:var(--accent);white-space:nowrap}
.panel-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.panel-chips span{font:600 12.5px/1 var(--body);padding:8px 11px;border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,var(--surface));color:var(--ink)}
@media (prefers-reduced-motion:reduce){.panel{transform:none}}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);overflow:hidden;display:flex;flex-direction:column;transition:transform .22s var(--ease)}
.card:not(.has-pic){border-top:5px solid var(--accent)}
.pic{position:relative;background:color-mix(in srgb,var(--a3) 45%,var(--surface));padding:18px 26px 6px}.tag{position:absolute;left:14px;top:14px;background:var(--surface);color:var(--ink);font:600 13px/1 var(--body);padding:8px 12px;border-radius:999px;border:1px solid var(--line)}.tag.inline{position:static;display:inline-block;align-self:flex-start;margin-bottom:12px}
.card-b{padding:22px 24px 24px;display:flex;flex-direction:column;flex:1}.card-b p{color:var(--muted)}
.price{margin-top:auto;padding-top:10px;color:var(--ink)!important}.price b{font:700 30px/1 var(--display)}.price small{color:var(--muted);font-size:15px}
.rows{list-style:none;margin:0;padding:0}.rows li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:28px;padding:24px 0;border-top:1px solid var(--line)}.rows p{color:var(--muted)}
.steps-wrap{max-width:820px}.step-list{list-style:none;margin:26px 0 0;padding:0;display:grid;gap:14px}.step{display:grid;grid-template-columns:52px 1fr;gap:18px;align-items:start;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:20px 22px}.step p{color:var(--muted);margin:0}.num{width:44px;height:44px;border-radius:50%;background:var(--fill);color:var(--fill-ink);display:grid;place-items:center;font:700 19px/1 var(--display)}
.calc{display:grid;grid-template-columns:1.4fr 1fr;gap:22px;align-items:start}.calc-panel,.calc-sum{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:26px}.calc h3{font-size:17px;margin:0 0 12px}.calc h3:not(:first-child){margin-top:24px}
.calc-pick{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.calc-opt{font:inherit;text-align:left;display:flex;flex-direction:column;gap:4px;min-height:64px;padding:14px 16px;border-radius:var(--rs);border:1.5px solid var(--line);background:var(--bg);color:var(--ink);cursor:pointer;font-weight:650;transition:border-color .15s ease,background .15s ease}.calc-opt small{font-weight:500;color:var(--muted)}.calc-opt[aria-pressed=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--surface))}
.stepper{display:inline-flex;align-items:center;gap:6px;border:1.5px solid var(--line);border-radius:999px;padding:4px}.stepper button{font:inherit;width:44px;height:44px;border-radius:50%;border:0;background:var(--alt);color:var(--ink);font-size:22px;cursor:pointer}.stepper output{min-width:40px;text-align:center;font:700 20px/1 var(--display)}
.calc-sum ul{list-style:none;margin:0 0 16px;padding:0}.calc-sum li{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed var(--line);color:var(--muted)}.tot{display:flex;justify-content:space-between;align-items:baseline;margin:6px 0 18px}.tot b{font:700 40px/1 var(--display)}.fine{font-size:13px;color:var(--muted);margin:12px 0 0}
.faq-grid{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:44px}.qa details{border-bottom:1px solid var(--line);padding:4px 0}.qa summary{cursor:pointer;font-weight:650;font-size:18px;min-height:56px;display:flex;align-items:center;justify-content:space-between;gap:16px;list-style:none}.qa summary::-webkit-details-marker{display:none}.qa summary::after{content:"+";font-size:24px;color:var(--accent);transition:transform .2s ease}.qa details[open] summary::after{transform:rotate(45deg)}.qa details p{color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:20px}.gallery.l-editorial .tiles{grid-template-columns:1.35fr 1fr}.gallery.l-editorial .tile:first-child{grid-row:span 2;display:flex;flex-direction:column}.gallery.l-editorial .tile:first-child>.pic,.gallery.l-editorial .tile:first-child>.blob{flex:1;aspect-ratio:auto;min-height:320px}.tile .pic{display:grid;place-items:center}.tile{margin:0}.tile .pic{border-radius:var(--r);padding:20px}.tile figcaption{margin-top:12px;color:var(--muted);font-size:15px}
.blob{position:relative;aspect-ratio:4/3;border-radius:var(--r);overflow:hidden;background:var(--surface);border:1px solid var(--line)}.blob span{position:absolute;display:block}
.blob-abstract span:nth-child(1){width:70%;height:70%;left:-10%;top:-12%;border-radius:50%;background:radial-gradient(circle at 30% 30%,var(--a1),transparent 70%)}.blob-abstract span:nth-child(2){width:65%;height:65%;right:-12%;bottom:-15%;border-radius:50%;background:radial-gradient(circle at 60% 60%,var(--a2),transparent 70%)}.blob-abstract span:nth-child(3){width:40%;height:40%;left:35%;top:30%;border-radius:50%;background:radial-gradient(circle,var(--a3),transparent 70%)}
.blob-geometry span:nth-child(1){width:46%;height:62%;left:8%;top:18%;background:var(--a1);border-radius:var(--rs)}.blob-geometry span:nth-child(2){width:38%;aspect-ratio:1;right:10%;top:12%;background:var(--a2);border-radius:50%}.blob-geometry span:nth-child(3){width:54%;height:16%;right:6%;bottom:12%;background:var(--a3);border-radius:var(--rs)}
.cta{padding:var(--pad) 0}.cta-box{background:var(--band);color:var(--band-ink);border-radius:calc(var(--r)*1.4);padding:clamp(36px,6vw,72px);display:grid;gap:22px;justify-items:center;text-align:center;position:relative;overflow:hidden;isolation:isolate}.cta-box::before,.cta-box::after{content:"";position:absolute;z-index:-1;border-radius:50%;border:1px solid color-mix(in srgb,var(--band-ink) 18%,transparent);pointer-events:none}.cta-box::before{width:420px;height:420px;right:-140px;top:-200px}.cta-box::after{width:260px;height:260px;right:-60px;top:-120px}.cta-box p{color:color-mix(in srgb,var(--band-ink) 88%,var(--band));margin-left:auto;margin-right:auto}.cta.l-split .cta-box{grid-template-columns:auto 1fr auto;text-align:left;justify-items:start;align-items:center}.cta-art{width:150px}.cta .i-ink{fill:var(--band-ink)}.cta .i-line{stroke:var(--band-ink)}
.contact-card{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(28px,5vw,56px);max-width:760px}.contact.l-centered .contact-card{margin:0 auto;text-align:center}.contact.l-centered p{margin-left:auto;margin-right:auto}
footer.foot{background:var(--band);color:var(--band-ink);padding:56px 0 40px;margin-top:0}.foot-grid{display:grid;grid-template-columns:1.4fr 1fr;gap:40px}.foot p{color:color-mix(in srgb,var(--band-ink) 88%,var(--band));max-width:44ch}.foot h4{font:700 13px/1 var(--body);letter-spacing:.08em;text-transform:uppercase;margin:0 0 14px;color:color-mix(in srgb,var(--band-ink) 88%,var(--band))}.foot ul{list-style:none;margin:0;padding:0;columns:2;gap:24px}.foot a{color:var(--band-ink);text-decoration:none;display:inline-block;padding:6px 0;opacity:.9}.foot .brand{color:var(--band-ink);margin-bottom:12px}.foot small{display:block;margin-top:36px;color:color-mix(in srgb,var(--band-ink) 88%,var(--band));font-size:13px}
@media (max-width:860px){.gallery.l-editorial .tile:first-child{grid-row:auto}.gallery.l-editorial .tile:first-child>.pic,.gallery.l-editorial .tile:first-child>.blob{min-height:0;aspect-ratio:4/3}.text.l-editorial .t-head{position:static}.text.l-editorial .prose-wrap>div{gap:18px}nav.main{display:none}.hero.l-split.has-art .w,.showcase,.calc,.faq-grid,.foot-grid,.text.l-editorial .prose-wrap>div{grid-template-columns:1fr}.showcase .shot{order:-1}.rows li{grid-template-columns:1fr;gap:6px}.gallery.l-editorial .tiles{grid-template-columns:1fr}.cta.l-split .cta-box{grid-template-columns:1fr;justify-items:center;text-align:center}.hero-art{max-width:420px}}
@media (max-width:520px){body{font-size:16px}.w{padding:0 18px}.bar .btn{display:none}.step{grid-template-columns:44px 1fr;padding:16px}.num{width:36px;height:36px;font-size:16px}}
@media (hover:hover) and (pointer:fine){.btn:hover{transform:translateY(-2px)}nav.main a:hover{color:var(--ink)}.shot:hover{transform:rotate(0)}.card:hover{transform:translateY(-6px)}.foot a:hover{opacity:1;text-decoration:underline}}
@media (prefers-reduced-motion:no-preference){.hero-copy>*{animation:rise .7s var(--ease) both}.hero-copy>:nth-child(2){animation-delay:.08s}.hero-copy>:nth-child(3){animation-delay:.16s}.hero-copy>:nth-child(4){animation-delay:.24s}.hero-art{animation:rise .9s var(--ease) .2s both}@keyframes rise{from{opacity:0;transform:translateY(18px)}}@supports (animation-timeline:view()){.sec:not(.hero) .w>*{animation:reveal linear both;animation-timeline:view();animation-range:entry 0% entry 40%}@keyframes reveal{from{opacity:.001;transform:translateY(28px)}}}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.ticker-track{animation:none}.btn,.card,.shot{transition:none}.card:hover,.btn:hover{transform:none}}${styleCss(t.style)}`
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
.hero.l-editorial .w{grid-template-columns:minmax(0,1fr);align-items:start;gap:30px;max-width:1040px}
.hero.l-editorial .hero-copy{max-width:900px;border-bottom:1px solid var(--line);padding-bottom:28px}
.hero.l-editorial h1{font-size:clamp(40px,7vw,90px);max-width:18ch;letter-spacing:-.045em}
.hero.l-editorial .lead{max-width:54ch;font-size:clamp(17px,2vw,24px)}
.hero.l-editorial .hero-art{max-width:360px;justify-self:start}
.hero.l-image-led .w{grid-template-columns:minmax(0,1fr);gap:28px;align-items:start}
.hero.l-image-led .hero-copy{max-width:760px}
.hero.l-image-led.has-art .hero-art{grid-row:1;max-width:none;justify-self:stretch;max-height:520px;overflow:hidden;border-radius:var(--r)}
.hero.l-image-led.has-art .hero-art :is(img,svg){display:block;width:100%;max-height:520px;object-fit:contain}
.hero.l-image-led .hero-copy h1{max-width:20ch}
@media(max-width:600px){.hero.l-image-led.has-art .hero-art{max-height:250px}.hero.l-image-led.has-art .hero-art :is(img,svg){max-height:250px}.hero.l-editorial .hero-copy{padding-bottom:18px}}
`
export function renderSite(doc: SiteDocument, images: SiteImages = new Map()): string {
  IMAGES = images
  const sections = doc.page.sections
  LINK_TARGETS = new Map(sections.map((x, index) => [x.id, { index, kind: x.kind }]))
  const hero = sections[0]
  const fallbackArt = hero?.art ?? guessArt(`${doc.name} ${doc.purpose} ${doc.page.title}`)
  const short = (t: string) => escapeHtml(shortLabel(t))
  // A long FAQ heading ("Questions From Our Cyclists") would be cut off; "FAQ" says it plainly.
  const navLabel = (x: Section) => x.kind === 'faq' && !(x.eyebrow && x.eyebrow.length <= 24) && x.heading.length > 26 ? 'FAQ' : short(x.eyebrow && x.eyebrow.length <= 24 ? x.eyebrow : x.heading)
  const navItems = sections.slice(1).filter(s => s.kind !== 'cta').slice(0, 4).map(s => `<li><a href="#${safeId(s.id)}">${navLabel(s)}</a></li>`).join('')
  const footItems = sections.slice(1).filter(s => s.kind !== 'cta').map(s => `<li><a href="#${safeId(s.id)}">${navLabel(s)}</a></li>`).join('')
  const headBtn = hero?.link ? `<a class="btn" href="#${safeId(hero.link.targetId)}">${escapeHtml(hero.link.label)}</a>` : ''
  const highlights = doc.highlights ?? []
  const ticker = highlights.length
    ? `<div class="ticker" aria-hidden="true"><div class="ticker-track">${[...highlights, ...highlights, ...highlights, ...highlights].map(h => `<span>${escapeHtml(h)}</span>`).join('')}</div></div>`
    : ''
  const needsScript = sections.some(s => s.kind === 'pricing' && s.layout === 'calculator')
  const mark = brandMark(doc, false)
  // The simple style has a plain footer, not the dark band.
  const footMark = brandMark(doc, doc.theme.style !== 'simple')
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
<meta name="generator" content="${RENDERER_VERSION}">
<style>${css(doc.theme)}${hero?.layout==='editorial'||hero?.layout==='image-led'?CUSTOM_HERO_CSS:''}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="w bar"><a class="brand" href="#${safeId(hero?.id ?? 'main')}">${mark}${escapeHtml(doc.name)}</a>${navItems ? `<nav class="main" aria-label="Sections"><ul>${navItems}</ul></nav>` : ''}${headBtn}</div></header>
${ticker}
<main id="main">
${(() => { let k = 0; return sections.map((s, n) => sectionHtml(s, n, doc, fallbackArt, n > 0 && s.kind !== 'cta' ? ++k : 0)).join('\n') })()}
</main>
<footer class="foot"><div class="w"><div class="foot-grid"><div><a class="brand" href="#${safeId(hero?.id ?? 'main')}">${footMark}${escapeHtml(doc.name)}</a><p>${escapeHtml(doc.page.description)}</p></div><div><h4>On this page</h4><ul>${footItems}</ul></div></div><small>${escapeHtml(doc.name)} · Draft made with Drift. Not published.</small></div></footer>
${needsScript ? `<script>${CALC_SCRIPT}</script>` : ''}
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
  // Our own CSP and our one calculator script are the only allowed exceptions; strip them first.
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}">`
  let scanned = html.split(cspTag).join('')
  if (scanned.length !== html.length - cspTag.length) issues.push('CSP declaration missing or repeated')
  scanned = scanned.split(`<script>${CALC_SCRIPT}</script>`).join('')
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
