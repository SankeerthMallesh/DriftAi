/**
 * What the first screen looks like for each kind of business. A cafe opens on what it makes, a
 * repair shop on its prices, a studio on a wall of work.
 *
 * All of them share one clean look, the one Drift's own site uses: a plain page, one strong heading
 * font, a lot of space, and one rounded panel of colour at the top and one at the end. Everything
 * between stays quiet. Add emphasis by making something bigger, not by adding a box or a colour.
 *
 * Drift works this out from the draft, so every AI (and every saved draft) gets it, the prompt
 * stays short, and nothing new is stored. The hero layout still decides the arrangement: "split"
 * puts the picture beside the words, the others run it across the page. A named style (casual,
 * professional, simple, bold) is the person's own choice of look, so it wins over this.
 */
import type { Item, SiteDocument } from './document.ts'
import { FOOT_WORD, THICK_ART, THICK_TEXT } from './finish.ts'

export const COMPOSITIONS = ['shelf', 'board', 'window', 'ledger', 'wall', 'poster'] as const
export type Composition = (typeof COMPOSITIONS)[number]

const TRADES: ReadonlyArray<[Exclude<Composition, 'poster'>, RegExp]> = [
  ['shelf', /\b(?:sourdough|bread|baker|baking|pastr|caf[eé]|coffee|tea\s?(?:room|house|shop)|restaurant|food|cater|pizz|taco|kitchen|ramen|noodle|cake|cupcake|dessert|ice cream|gelato|deli\b|diner|bistro|chocolat|grocer|juice)/i],
  ['board', /\b(?:repair|mechanic|bicycle|bike|plumb|electrician|locksmith|garage|handy(?:man|person)|clean(?:ing|er)|moving|movers|barber|hair|salon|nail|roof|landscap|lawn|detailing|tailor|laundr|car wash)/i],
  ['window', /\b(?:yoga|pilates|wellness|spa\b|massage|meditat|florist|flower|garden|plant|nursery|therap|wedding|skincare|candle|retreat|acupunct)/i],
  ['ledger', /\b(?:account|bookkeep|law\b|lawyer|legal|attorney|consult|financ|tax\b|insur|agency|software|real estate|architect|recruit|marketing|advis|coach)/i],
  ['wall', /\b(?:photograph|artist|portfolio|gallery|design(?:er)?\b|illustrat|tattoo|ceramic|pottery|jewel|boutique|clothing|fashion|vintage|print shop|framing|craft|knit)/i],
]

/** The kind of page that fits. The word that comes first says most: "wedding photographer" is a
 *  photographer only if nothing earlier claims it, so a studio named first stays a studio. */
export function compositionFor(doc: SiteDocument): Composition | null {
  if (doc.theme.style) return null
  for (const text of [doc.purpose, doc.name, doc.page.description]) {
    let best: { at: number; kind: Composition } | null = null
    for (const [kind, re] of TRADES) {
      const at = text.search(re)
      if (at >= 0 && (!best || at < best.at)) best = { at, kind }
    }
    if (best) return best.kind
  }
  return 'poster'
}

/** The section that says what is for sale, and up to `max` of its items. */
export function offerOf(doc: SiteDocument, max: number): { heading: string; items: Item[] } | null {
  const s = doc.page.sections.find(x => (x.kind === 'pricing' || x.kind === 'services') && (x.items ?? []).some(it => it.price)) ?? doc.page.sections.find(x => x.kind === 'services' && (x.items ?? []).length >= 2)
  const items = (s?.items ?? []).slice(0, max)
  return s && items.length >= 2 ? { heading: s.heading, items } : null
}

/** The turning picture: a cafe's flavours, or a shop's different repairs. */
const SPIN = `
.tilt{position:absolute;inset:0}.tilt .y0{--by:-36px -20px}.tilt .y1{--by:-13px -7px}.tilt .y2{--by:11px 6px}.tilt .y3{--by:36px 20px}.tilt .illo{overflow:visible}.turn{position:absolute;inset:0;transform-style:preserve-3d}.turn .illo:not(.on){visibility:hidden}.look .has-sig .turn .f1{--a1:color-mix(in srgb,var(--ink) 42%,var(--art))}.look .has-sig .turn :is(.f2,.f3){--a2:color-mix(in srgb,var(--ink) 34%,var(--a1))}
.look :is(.sig-spin,.cta-box){transition:background-color .5s ease}
.look .plain .pick{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:baseline;gap:24px;width:100%;min-height:56px;padding:16px 0;border:0;border-top:1px solid color-mix(in srgb,var(--ink) 20%,var(--field));background:none;color:var(--ink);text-align:left;font:600 1.25rem/1.2 var(--display);letter-spacing:-.01em;cursor:pointer;transition:border-color .5s ease}.look .plain .pick:first-child{border-top:0}
.pick span{display:flex;align-items:center;gap:0;transition:translate .25s var(--ease)}.pick span::before{content:"";flex:none;width:10px;height:10px;margin-right:12px;border-radius:50%;border:2px solid var(--ink)}.pick[aria-pressed=true] span::before{background:var(--ink)}.pick:active span{translate:4px 0}
`
/** Shared by every composition: the plain page, the two colour panels and the quiet middle. */
const BASE = `
.look{--R:clamp(24px,3vw,32px);--quiet:color-mix(in srgb,var(--ink) 4%,var(--bg));--hair:color-mix(in srgb,var(--ink) 14%,var(--bg));--line:var(--hair)}.look.sq{--R:8px}
.look header.top{border-color:transparent}.look .ticker{background:var(--bg);color:var(--muted);border:0}.look .ticker span::after{background:var(--hair)}
.look :is(h1,h2,h3){font-weight:600;letter-spacing:-.03em}.look h3{letter-spacing:-.015em}.look h1{font-size:clamp(3rem,7.6vw,6rem);line-height:.96;letter-spacing:-.04em;max-width:13ch}.look h1.long{font-size:clamp(2.5rem,5.4vw,4rem);line-height:1;max-width:18ch}.look h2{font-size:clamp(2rem,4.6vw,3rem);line-height:1.02}
.look .sec>.w::before{display:none!important}.look .sec-head{margin-bottom:clamp(32px,4vw,48px)}
.look .hero{padding:24px 0 var(--pad);overflow:visible}.look .hero-art::before{display:none}
.look .hero .w{gap:24px 64px}.look .hero-copy{min-width:0;padding:clamp(48px,7vw,96px) 0 clamp(24px,3vw,48px)}.look .hero .lead{margin-top:24px}
.look .has-sig .hero-art{position:relative;width:100%;max-width:none;min-width:0;margin:0;padding:0;overflow:hidden;place-items:stretch;border-radius:var(--R);background:var(--field);height:clamp(320px,56svh,560px);color:var(--ink)}
.look .has-sig.l-split .w{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);align-items:stretch}.look .has-sig.l-split .hero-copy{align-self:center;padding:48px 0}.look .has-sig.l-split h1{font-size:clamp(3rem,6vw,4.5rem)}.look .has-sig.l-split h1.long{font-size:clamp(2.5rem,4.4vw,3rem)}.look .has-sig.l-split .hero-art{height:auto;min-height:clamp(420px,72svh,640px)}
.look .has-sig:not(.l-split) .w{grid-template-columns:minmax(0,1fr)}
.look .has-sig.l-centered .hero-copy{justify-self:center}.look .has-sig.l-centered h1{margin-inline:auto}
.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:24px 64px;align-items:end}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>*{grid-column:2;margin:0}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>.eyebrow{grid-column:1/-1;grid-row:1}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>h1{grid-column:1;grid-row:2/span 2}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>.lead{grid-row:2}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>.actions{grid-row:3}.look .has-sig.l-image-led .hero-art{grid-row:1}
.look .has-sig .i-bg,.look .has-sig .i-shadow,.look .shot .i-bg,.look .shot .i-shadow,.look .tile .i-bg,.look .tile .i-shadow{opacity:0}.look .has-sig .illo{max-width:none;--a3:var(--surface)}
.look.dk .i-ink{fill:var(--bg)}.look.dk .i-paper{fill:var(--ink)}.look.dk .i-wline{stroke:var(--ink)}.look.dk .has-sig .illo{--a3:var(--ink)}
.look .hero.has-sig[class] .hero-art.is-photo{width:100%;margin:0;border-radius:var(--R)}
.look .has-sig .photo{position:absolute;inset:0}
.sig-list{list-style:none;margin:0;padding:0}.sig-list li{min-width:0}
.look .in{display:grid;height:100%;min-width:0;grid-template-rows:minmax(0,1fr) auto}.look .in .pic{background:none;padding:0;position:relative;min-height:220px}.look .in .pic .illo{position:absolute;height:108%;width:auto;left:50%;top:50%;transform:translate(-50%,-46%)}
.look .plain{padding:0 32px 24px}.look .plain li{display:flex;justify-content:space-between;align-items:baseline;gap:24px;padding:16px 0;border-top:1px solid color-mix(in srgb,var(--ink) 20%,var(--field));font:600 1.25rem/1.2 var(--display);letter-spacing:-.01em}.look .plain b{font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.look .has-sig:not(.l-split) .in{grid-template-rows:none;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.look .has-sig:not(.l-split) .plain{align-self:center;padding:32px 48px 32px 0}.look .plain li:first-child{border-top:0}
.look .card{background:var(--quiet);box-shadow:none;border-radius:var(--R)}.look .card-b,.look .card.is-pick[class] .card-b{padding:32px}.look .card h3{font-size:1.5rem}.look .cards{gap:16px}.look .card .pic{background:none}.look .price b{font-weight:600;font-size:2.5rem}.look .rows .price b{font-size:1.5rem}.look .calc-panel,.look .calc-sum{background:var(--quiet);border:0;border-radius:var(--R);padding:32px}
.look .rows li{padding:32px 0}.look .rows h3{font-size:clamp(1.5rem,2.6vw,2rem)}.look .rows,.look .qa{border-bottom:0}.look .qa details:last-child{border-bottom:0}.look .rows li:first-child{border-color:var(--hair)}
.look .step{border-top:1px solid var(--hair);padding-top:24px;gap:48px}.look .num{font-size:1.25rem;letter-spacing:0;font-weight:600}.look .showcase .step{gap:24px}
.look .shot{background:var(--quiet);border-radius:var(--R);padding:0;display:grid;place-items:center;min-height:clamp(320px,56svh,480px)}.look .shot>.illo{width:88%;margin:0}
.look .tiles{gap:16px}.look .tile :is(.pic,.blob){border-radius:var(--R);border:0;background:var(--quiet)}
.look .cta{background:none;padding:0 0 var(--pad)}.look .cta-box{background:var(--field);border-radius:var(--R);padding:clamp(64px,10vw,96px) 24px}.look .cta-box h2{font-size:clamp(2.5rem,6.4vw,4.5rem);letter-spacing:-.04em;max-width:16ch}.look .cta-box>div{min-width:0}.look .cta.l-split .cta-box{padding-inline:clamp(24px,5vw,64px)}
.look .foot{--band:var(--bg);--band-ink:var(--ink);border-top:1px solid var(--hair);padding:48px 0}
`
/** What makes it feel made: thick drawings under one light, and a middle and an end worth reaching. */
const FINISH = `
.look,.look .tilt{--side:color-mix(in srgb,var(--art) 40%,#000)}.look{--floor:color-mix(in srgb,var(--side) 34%,transparent);--shine:42%;--glow:radial-gradient(120% 90% at 26% 0%,color-mix(in srgb,#fff var(--shine),transparent) 0%,color-mix(in srgb,#fff calc(var(--shine)*.72),transparent) 22%,color-mix(in srgb,#fff calc(var(--shine)*.34),transparent) 46%,color-mix(in srgb,#fff calc(var(--shine)*.1),transparent) 66%,transparent 84%)}.look.dk{--shine:9%;--floor:color-mix(in srgb,#000 46%,transparent)}
.look :is(.has-sig .hero-art:not(.sig-window,.sig-wall,.is-photo),.sig-window li,.sig-wall li:first-child,.shot:not(.is-photo),.cta-box,.contact.end .contact-card){background-image:var(--glow)}
.look :is(.has-sig,.shot,.tile,.obj,.thumb,.cta-obj) .illo{--a3:var(--surface);${THICK_ART}}.look.dk .illo{--a3:var(--ink)}.look :is(.obj,.thumb,.cta-obj) :is(.i-bg,.i-shadow){opacity:0}.look .tile .illo{--d:.8}.look .thumb .illo{--d:.3}.look .sig-list li+li .illo{--d:.6}
.look .shot{background-color:var(--f1)}.look .showcase .prose p,.look .sec-head p,.look .cta-box p{font-size:1.25rem;line-height:1.5}
.look .card.has-obj .obj{height:clamp(220px,24vw,300px);padding:0;overflow:clip}.look .obj .tilt .illo{position:absolute;height:84%;width:auto;max-width:none;left:50%;top:54%;transform:translate(-50%,-50%);--d:.7}.look .card.has-obj .card-b{padding-top:8px}.look .card:not(.has-obj,.has-pic) .card-b:has(.price){min-height:240px}.look .n-2 .card:not(.has-obj,.has-pic) h3{font-size:2rem}
.look .rows p{font-size:1.25rem;line-height:1.45}.look .rows .price b{font-size:2rem}.look .rows.has-obj li{grid-template-columns:96px minmax(0,1fr) minmax(0,1.4fr);align-items:center;padding:24px 0}.look .rows.has-obj li>h3{grid-column:2;grid-row:1}.look .rows.has-obj li>:is(div,.price){grid-column:3}.look .thumb{width:96px;height:96px;display:grid;place-items:center;border-radius:calc(var(--R)*.6);background:var(--quiet)}.look .thumb .illo{width:112px;max-width:none}
.look .text.l-editorial .prose p:first-child{font:400 clamp(1.5rem,2.7vw,2rem)/1.35 var(--body);letter-spacing:-.015em}
.look .num{font-size:clamp(4rem,7vw,4.5rem);line-height:1;letter-spacing:-.04em;color:var(--accent);--side:color-mix(in srgb,var(--accent) 56%,#000);${THICK_TEXT}}.look .step{border-top:0;padding-top:0;gap:24px}.look .step h3{font-size:1.5rem}
.look .cta-box{position:relative;isolation:isolate;overflow:hidden}.cta-obj{display:block;position:absolute;z-index:-1;bottom:-6%;left:-3%;width:clamp(240px,27vw,340px)}.cta-obj+.cta-obj{left:auto;right:-3%;bottom:auto;top:-4%}.look .cta-box.has-obj h2{max-width:12ch}.look .cta.l-split .cta-obj{display:none}
.look .contact.end{padding-bottom:var(--pad)}.look .contact.end .contact-card{--cp:clamp(24px,5vw,64px);grid-template-columns:calc((100% + 2*var(--cp) - 48px)/2.4 - var(--cp)) minmax(0,1fr);background-color:var(--field);border-radius:var(--R);padding:clamp(48px,8vw,96px) var(--cp);align-items:end}.look .contact.end h2{font-size:clamp(2.5rem,6.4vw,4.5rem);letter-spacing:-.04em}
.look .hero{padding-bottom:0}.look .foot{padding:64px 0 48px}.look .foot small{margin-top:48px}${FOOT_WORD}.look .foot-word{margin-top:48px;color:var(--fill);--side:color-mix(in srgb,var(--accent) 56%,#000)}
@media (max-width:860px){.look .contact.end .contact-card{grid-template-columns:minmax(0,1fr)}.look .hero{padding-bottom:24px}.look .has-sig .illo{--d:.7}.look .rows.has-obj li{grid-template-columns:72px minmax(0,1fr) auto;gap:4px 16px}.look .rows.has-obj li>.thumb{grid-row:1/span 2;width:72px;height:72px}.look .rows.has-obj .thumb .illo{width:84px}.look .rows.has-obj li>div{grid-column:2/-1;grid-row:2}.look .rows.has-obj li>.price{grid-column:3;grid-row:1}.look .card.has-obj .obj{height:240px}.look .card:not(.has-obj,.has-pic) .card-b:has(.price){min-height:0}.look .step{grid-template-columns:64px minmax(0,1fr)}.look .faq-grid{gap:0}.look .cta-box.has-obj{padding-bottom:160px}.look .cta-obj{width:176px;left:-12px;bottom:-4px;--d:.6}.look .cta-obj+.cta-obj{top:auto;left:auto;bottom:-4px;right:-12px}.look .cta.l-split .cta-box.has-obj{padding-bottom:64px}}
`
const PHONE = `
@media (max-width:860px){.look .has-sig[class] .w{grid-template-columns:minmax(0,1fr)}.look .hero{padding-top:0}.look .hero .hero-copy[class],.look .has-sig.l-split .hero-copy{padding:48px 0 24px}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy{grid-template-columns:minmax(0,1fr);grid-template-rows:none;gap:24px}.look .has-sig:is(.l-editorial,.l-image-led) .hero-copy>:is(.eyebrow,.lead,.actions,h1){grid-column:1;grid-row:auto}.look .has-sig[class] .hero-art{height:auto;min-height:320px}.look .has-sig[class] .hero-art.is-photo{aspect-ratio:4/5}.look .has-sig:not(.l-split) .in{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto}.look .plain,.look .has-sig:not(.l-split) .plain{padding:0 24px 16px}.look .shot{min-height:280px}.look .step{gap:16px;padding-top:24px}.look .rows li{padding:24px 0}}
`

const LOOKS: Record<Composition, string> = {
  // One big picture of what they make. Choosing another turns it into that, and the panel changes colour.
  shelf: '',
  // One drawing over the price list.
  board: '',
  // Two quiet arches, the main one in colour.
  window: `
.look .has-sig .sig-window{background:none;border-radius:0}.sig-window .sig-list{display:grid;height:100%;align-items:end;gap:16px;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr)}.sig-window li{position:relative;overflow:hidden;height:100%;border-radius:999px 999px var(--R) var(--R);background:var(--field)}.sig-window li+li{background:var(--quiet);height:62%}.sig-window li>.illo{position:absolute;width:128%;height:70%;left:50%;bottom:4%;transform:translateX(-50%)}.look .has-sig .sig-window .sig-list.one[class]{grid-template-columns:minmax(0,480px);justify-content:center}.look .has-sig .sig-window .one li:first-child{background:var(--field);height:100%}.sig-window li:nth-child(n+3){display:none}
.look .has-sig:not(.l-split) .sig-window .sig-list{grid-template-columns:repeat(3,minmax(0,1fr))}.look .has-sig:not(.l-split) .sig-window li{display:block;height:100%}.look .has-sig:not(.l-split) .sig-window li:nth-child(odd){background:var(--quiet);height:72%}.look .has-sig:not(.l-split) .sig-window li:nth-child(2){background:var(--field)}.look .has-sig:not(.l-split) .sig-window .two{grid-template-columns:minmax(0,1fr) minmax(0,1.4fr)}
.look-window .shot{border-radius:999px 999px var(--R) var(--R);max-width:420px;justify-self:end;width:100%;min-height:clamp(420px,66svh,560px)}.look-window .shot>.illo{width:112%}
@media (max-width:860px){.look .has-sig[class] .hero-art.sig-window{height:420px}.look .has-sig:not(.l-split) .sig-window .sig-list[class]{grid-template-columns:minmax(0,1fr) minmax(0,1.4fr)}.look .has-sig:not(.l-split) .sig-window li:nth-child(3){display:none}.look-window .shot{justify-self:center;margin-inline:auto;min-height:380px}}`,
  // What the firm does, in type. No picture needed.
  ledger: `
.look .has-sig .sig-ledger .sig-list{height:100%;display:grid;grid-auto-rows:minmax(0,1fr);padding:8px 32px}.look .sig-ledger li{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:24px 0;font:600 clamp(1.5rem,2.8vw,2rem)/1.05 var(--display);letter-spacing:-.025em}.look .sig-ledger li+li{border-top:1px solid color-mix(in srgb,var(--ink) 20%,var(--field))}.look .sig-ledger b{font-size:1.25rem;font-weight:600;white-space:nowrap}
.look .has-sig .sig-ledger:has(.led-obj){grid-template-rows:auto minmax(0,1fr)}.look .has-sig .sig-ledger:has(.led-obj) .sig-list{height:auto}.look .has-sig .led-obj .illo{width:100%;height:auto}.look .sig-ledger:has(.led-obj) li{padding:12px 0;font-size:clamp(1.25rem,2.2vw,1.5rem)}.look .has-sig:not(.l-split) .sig-ledger{height:auto}
@media (max-width:860px){.look .has-sig[class] .sig-ledger[class]{min-height:0}.look .has-sig .sig-ledger .sig-list{padding:8px 24px}}`,
  // The work first, in clean frames.
  wall: `
.look .has-sig .sig-wall{background:none;border-radius:0}.sig-wall .sig-list{display:grid;height:100%;gap:16px;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr))}.sig-wall li{position:relative;overflow:hidden;background:var(--quiet);border-radius:var(--R)}.sig-wall li:first-child{background:var(--field);grid-row:span 2}.sig-wall li>.illo{position:absolute;width:104%;height:auto;left:50%;top:50%;transform:translate(-50%,-50%)}.sig-wall li:first-child>.illo{width:112%}.sig-wall li:nth-child(n+4){display:none}
.look .has-sig:not(.l-split) .sig-wall .sig-list{grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr)}.look .has-sig:not(.l-split) .sig-wall li{grid-row:auto}.look .has-sig:not(.l-split) .sig-wall li:first-child>.illo{width:auto;height:112%}
.look-wall .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.look-wall .gallery .tile:first-child{grid-row:auto;display:block}.look-wall .gallery .tile[class]>:is(.pic,.blob){aspect-ratio:4/3;min-height:0}.look-wall .tile .pic .illo{width:84%}
@media (max-width:860px){.look .has-sig[class] .hero-art.sig-wall{height:400px}.look .has-sig[class] .sig-wall li:first-child>.illo{width:118%;height:auto}.look .has-sig:not(.l-split) .sig-wall .sig-list{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr))}.look .has-sig:not(.l-split) .sig-wall li:first-child{grid-row:span 2}}
@media (max-width:640px){.look-wall .tiles{grid-template-columns:minmax(0,1fr)}}`,
  // One drawing on one panel.
  poster: `
.sig-poster .illo{position:absolute;height:88%;width:auto;left:50%;top:50%;transform:translate(-50%,-48%)}.l-split .sig-poster .illo{height:auto;width:112%}`,
}
export const compositionCss = (kind: Composition | null): string => (kind ? BASE + SPIN + LOOKS[kind] + PHONE + FINISH : '')
