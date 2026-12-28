import { left } from '../leaving.ts'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUp, CircleHelp, MessageCircle, X } from 'lucide-react'
import { calm } from './effects.ts'

/** A heading whose words rise one after the other. It stays real text: selectable, and one sentence to a screen reader. */
export function Words({ children }: { children: string }) {
  return <span className="m-words">{children.split(' ').flatMap((w, i) => [i ? ' ' : '', <span key={i} className="m-word"><span style={{ '--i': i } as CSSProperties}>{w}</span></span>])}</span>
}

/** Slow light behind the lower half of the page. */
export const Aurora = () => <div className="m-aurora" aria-hidden="true"><i /><i /><i /></div>

/** Floating buttons. They come in after the first screen, which has its own chat button. */
export function ContactDock({ onChat, onQuestions }: { onChat: () => void; onQuestions: () => void }) {
  const [shown, setShown] = useState(false), [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const check = () => { const on = scrollY > innerHeight * .6; setShown(on); if (!on) setOpen(false) }
    check()
    addEventListener('scroll', check, { passive: true })
    return () => removeEventListener('scroll', check)
  }, [])
  // React 18 does not know `inert` yet.
  useEffect(() => { box.current?.toggleAttribute('inert', !shown) }, [shown])
  const pick = (then: () => void) => () => { setOpen(false); then() }
  const top = () => { scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }); document.querySelector<HTMLElement>('.home-logo')?.focus({ preventScroll: true }) }
  return <div ref={box} className="m-contact" data-shown={shown} data-open={open}
    onBlur={e => { if (left(e.relatedTarget, e.currentTarget)) setOpen(false) }}
    onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); toggle.current?.focus() } }}>
    {open && <div id="contact-options" className="m-contact-list" role="group" aria-label="Contact options">
      <button type="button" onClick={pick(onChat)}><MessageCircle size={17} aria-hidden /> Business chat</button>
      <button type="button" onClick={pick(onQuestions)}><CircleHelp size={17} aria-hidden /> Common questions</button>
      <button type="button" onClick={pick(top)}><ArrowUp size={17} aria-hidden /> Back to top</button>
    </div>}
    <button type="button" ref={toggle} className="m-contact-main" aria-expanded={open} aria-controls="contact-options" aria-label={open ? 'Close contact options' : 'Contact options'} onClick={() => setOpen(v => !v)}>
      <MessageCircle size={22} aria-hidden /><X size={22} aria-hidden />
    </button>
  </div>
}
