import { useId, useState } from 'react'
import { Check, Download, RefreshCw, RotateCcw, X } from 'lucide-react'
import { PALETTES, type Edit, type SiteDocument, type Theme } from '../site/document.ts'
import { LOGO_SHAPES, logoIdeas, logoSvg, type Logo } from '../site/logo.ts'
import { logoColors, safeFileName, siteLogo } from '../site/renderer.ts'
import { PALETTE, STYLE_NAMES, STYLE_PRESETS, STYLES, resolvePalette, type SiteStyle } from '../site/theme.ts'
import './design-panel.css'

const STYLE_HINTS: Record<SiteStyle, string> = {
  casual: 'Friendly and rounded',
  professional: 'Calm and precise',
  simple: 'Lots of space, few extras',
  bold: 'Big type, hard to miss',
}
const same = (a: Logo, b: Logo) => a.mark === b.mark && a.shape === b.shape && a.tone === b.tone

/** The site's logo as markup made only by logoSvg (fixed shapes, checked hex, letters from the name). */
const markup = (doc: SiteDocument, logo: Logo, standalone = false) =>
  logoSvg(logo, doc.name, logoColors(doc.theme, logo.shape === 'none' ? 'outline' : logo.tone), { serif: doc.theme.display === 'serif', standalone })

/** Style, colors and logo for the site on screen. Every choice is its own version, so undo works. */
export default function DesignPanel({ doc, busy, change, close }: { doc: SiteDocument; busy: boolean; change: (ops: Edit[]) => void; close: () => void }) {
  const title = useId()
  const [round, setRound] = useState(0)
  const [draft, setDraft] = useState<string | null>(null)
  const { theme } = doc
  const logo = siteLogo(doc)
  const colors = resolvePalette(theme)
  const setTheme = (next: Partial<Theme>) => change([{ op: 'setTheme', theme: { ...theme, ...next } }])
  const ideas = logoIdeas({ name: doc.name, about: `${doc.purpose} ${doc.page.title}`, art: doc.page.sections[0]?.art }, round)
  const picked = draft ?? theme.accent ?? colors.fill
  const download = () => {
    const url = URL.createObjectURL(new Blob([markup(doc, logo, true)], { type: 'image/svg+xml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = safeFileName(`${doc.name} logo`, 1).replace(/-v1\.html$/, '.svg')
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  return (
    <section className="design-panel" aria-labelledby={title}>
      <div className="design-head">
        <h2 id={title}>Design</h2>
        <button type="button" className="design-close" aria-label="Close design" onClick={close}><X size={18} /></button>
      </div>
      <fieldset disabled={busy}>
        <legend>Style</legend>
        <div className="design-styles">
          {STYLES.map(s => (
            <button key={s} type="button" data-style={s} aria-pressed={theme.style === s} onClick={() => setTheme({ ...STYLE_PRESETS[s], style: s })}>
              <span className="design-sample" aria-hidden="true" style={{ background: s === 'bold' ? colors.fill : colors.bg, color: s === 'bold' ? colors.fillInk : colors.ink }}>
                <b>Aa</b><i style={{ background: s === 'bold' ? colors.fillInk : colors.fill }} />
              </span>
              <strong>{STYLE_NAMES[s]}</strong><small>{STYLE_HINTS[s]}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Colors</legend>
        <div className="design-palettes">
          {PALETTES.map(p => (
            <button key={p} type="button" aria-label={`${p} colors`} title={p} aria-pressed={theme.palette === p && !theme.accent} onClick={() => { setDraft(null); change([{ op: 'setTheme', theme: { palette: p, display: theme.display, density: theme.density, corners: theme.corners } }]) }}>
              <span style={{ background: `linear-gradient(90deg,${PALETTE[p].bg} 50%,${PALETTE[p].accent} 50%)` }}>{theme.palette === p && !theme.accent && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span>
            </button>
          ))}
        </div>
        <div className="design-own">
          <label><input type="color" value={picked} onChange={e => setDraft(e.currentTarget.value)} /><span>Your own color<small>{picked}</small></span></label>
          <button type="button" disabled={!draft || draft === theme.accent} onClick={() => { if (draft) setTheme({ accent: draft }); setDraft(null) }}>Use it</button>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Logo</legend>
        <div className="design-logos">
          {ideas.map((l, n) => (
            <button key={`${round}-${n}`} type="button" aria-pressed={same(l, logo)} aria-label={`Logo idea ${n + 1}: ${l.mark}, ${l.shape === 'none' ? 'no frame' : l.shape}, ${l.tone}`} style={{ background: colors.bg }}
              onClick={() => change([{ op: 'setLogo', logo: l }])} dangerouslySetInnerHTML={{ __html: markup(doc, l) }} />
          ))}
        </div>
        <div className="design-row">
          <button type="button" onClick={() => setRound(r => r + 1)}><RefreshCw size={15} aria-hidden="true" />More ideas</button>
          <button type="button" onClick={() => change([{ op: 'setLogo', logo: { ...logo, shape: LOGO_SHAPES[(LOGO_SHAPES.indexOf(logo.shape) + 1) % LOGO_SHAPES.length] } }])}><RotateCcw size={15} aria-hidden="true" />Next shape</button>
          <button type="button" onClick={download}><Download size={15} aria-hidden="true" />Save logo</button>
        </div>
      </fieldset>
      <p className="design-note">Or say it in the chat: “make it more professional”, “use #1f7a5c”, “try another logo”.</p>
    </section>
  )
}
