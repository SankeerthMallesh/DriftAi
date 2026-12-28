import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/** A button that opens a small menu. The browser's own popover closes it on Escape or a tap outside. */
export default function Menu({ label, button, className, children }: { label: string; button: ReactNode; className?: string; children: (close: () => void) => ReactNode }) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), was = useRef(false)
  const close = () => { setAt(null); trigger.current?.focus({ preventScroll: true }) }
  useLayoutEffect(() => {
    const el = panel.current
    if (!at || !el) return
    el.setAttribute('popover', 'auto')
    try { el.showPopover?.() } catch { /* shown as an ordinary box */ }
    const { width, height } = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8))}px`
    el.style.top = `${at.bottom + 4 + height > innerHeight - 8 ? Math.max(8, at.top - height - 4) : at.bottom + 4}px`
    const toggled = (e: Event) => { if ((e as ToggleEvent).newState === 'closed') setAt(null) }
    el.addEventListener('toggle', toggled)
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    return () => el.removeEventListener('toggle', toggled)
  }, [at])
  useEffect(() => {
    if (!at) return
    const move = () => setAt(null)
    addEventListener('resize', move)
    return () => removeEventListener('resize', move)
  }, [at])
  return <>
    <button ref={trigger} type="button" aria-label={label} aria-haspopup="true" aria-expanded={!!at} className={className}
      onPointerDown={() => { was.current = !!at }}
      onClick={e => { const open = was.current || !!at; was.current = false; setAt(open ? null : e.currentTarget.getBoundingClientRect()) }}>{button}</button>
    {at && <div ref={panel} className="dmenu" role="group" aria-label={label}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button')], n = all.indexOf(document.activeElement as HTMLElement)
        all[(n + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
      }}>{children(close)}</div>}
  </>
}
