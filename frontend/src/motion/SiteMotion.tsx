import { useEffect, useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from '../HomeMotion'
import type { AppView } from '../types'
import { accordion, pointing, reveal, scrolling } from './effects.ts'
import './motion.css'
import './polish.css'

/** Mount once next to the public pages. The progress bar stays with reduced motion, because it only follows your own scrolling. */
export default function SiteMotion({ view }: { view: AppView }) {
  const still = useReducedMotion(), bar = useRef<HTMLElement>(null), cursor = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => (still ? undefined : reveal()), [view, still])
  useEffect(() => scrolling(bar.current!, still), [view, still])
  useEffect(() => (still ? undefined : accordion()), [still])
  // The sign-in page keeps the computer's own cursor.
  useEffect(() => (still || view === 'signin' ? undefined : pointing(cursor.current!)), [view, still])
  return <>
    <div className="m-progress" aria-hidden="true"><i ref={bar} /></div>
    <div className="m-cursor" data-over="native" aria-hidden="true" ref={cursor}><b /></div>
  </>
}
