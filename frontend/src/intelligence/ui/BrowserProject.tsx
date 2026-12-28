import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HardDrive, RotateCcw } from 'lucide-react'
import { noteSave } from '../../dashboard/days.ts'
import { browserSlot, ManualProject, projectScope, type ProjectState } from '../site/manualProject.ts'

export function useBrowserProject(subject: string | null, paused: boolean) {
  const [project] = useState(() => new ManualProject())
  const state = useSyncExternalStore(project.subscribe, project.get, project.get)
  useEffect(() => {
    if (paused) return
    let active = true
    let before = project.get().phase, stop = () => {}
    void projectScope(subject).then(scope => {
      if (!active) return
      // The dashboard marks the days a page was saved. Only a finished save counts.
      stop = project.subscribe(() => { const { phase } = project.get(); if (before === 'saving' && phase === 'saved') noteSave(scope); before = phase })
      return project.load(browserSlot(scope))
    }).catch(() => { if (active) project.unavailable() })
    const check = () => { void project.check() }
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      active = false
      stop()
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [subject, paused, project])
  return { project, state }
}

export function browserMessage(state: ProjectState, current?: number) {
  switch (state.phase) {
    case 'checking': return 'Checking browser storage…'
    case 'unavailable': return 'Browser storage unavailable. Export before leaving.'
    case 'invalid': return 'Damaged browser save. Kept intact. Saving paused.'
    case 'unsupported': return 'Incompatible save. Kept intact. Open it in the matching version.'
    case 'saving': return 'Saving in this browser…'
    case 'clearing': return 'Clearing browser save…'
    case 'conflict': return 'Browser save changed. Saving stopped. Export your work, then reopen Drift in a new tab.'
    case 'failed': return (state.message || 'Save failed.') + ' Current edits are in this tab only. Export before leaving.'
    case 'empty': return state.message || 'This tab only'
    default:
      return current === state.attached && current ? 'Saved in this browser' :
        'A browser save already exists. This page is in this tab only.'
  }
}

type Props = {
  state: ProjectState
  guest: boolean
  busy: boolean
  clear: () => void
  restore?: () => void
  save?: () => void
  current?: number
}

export function BrowserProjectControls({state, guest, busy, clear, restore, save, current}: Props) {
  const { phase, draft, attached, message } = state
  const status = useRef<HTMLParagraphElement>(null)
  const focusAfterClear = useRef(false)
  useEffect(() => {
    if (focusAfterClear.current && phase !== 'clearing') {
      focusAfterClear.current = false
      status.current?.focus()
    }
  }, [phase])
  const summary = draft && draft.pages[draft.index]
  const offer = current && (phase === 'empty' || (phase === 'failed' && current === attached))
  const block = busy || phase === 'saving' || phase === 'clearing'
  const disabled = block || phase === 'checking'
  const label = !current && summary ? summary.doc.name + ' · v' + summary.id + ' · ' + draft.pages.length + (draft.pages.length === 1 ? ' revision' : ' revisions') : browserMessage(state, current)
  const hint = guest ? 'Anyone using this browser profile can reopen a guest save.' : 'Available here when signed in with this account.'
  const details = <span>One manual site, up to 16 previews. Saving enables autosave for later manual edits. Form inputs and chat are excluded. No sync or publishing.</span>
  if (!current && !summary && (phase === 'checking' || (phase === 'empty' && !message))) return null
  return <div className="browser-project" role="group" aria-label="Browser draft">
    <p role="status" aria-live="polite" aria-atomic="true" tabIndex={-1} ref={status}>
      <HardDrive aria-hidden size={15}/>{label}
      {message && phase !== 'failed' && phase !== 'empty' && ' · ' + message}
    </p>
    {offer && save && <button type="button" className="project-action" aria-describedby="manual-save-info" disabled={disabled} onClick={save}>
      {phase === 'failed' ? 'Retry save' : 'Save in this browser'}
    </button>}
    {restore && phase === 'available' && <button type="button" className="project-action" disabled={disabled} onClick={restore}>
      <RotateCcw size={15} aria-hidden/>Restore browser draft
    </button>}
    {state.clearable && <button type="button" className="project-clear" disabled={disabled} onClick={() => {
      if (!block && window.confirm('Clear the saved manual site and all its revisions from this browser? This cannot be undone. Any open page stays in this tab.')) {
        focusAfterClear.current = true
        clear()
      }
    }}>Clear browser save</button>}
    {offer && <span id="manual-save-info">{hint} Later manual edits autosave.</span>}
    {current && <details><summary>How browser saves work</summary>{details}</details>}
    {!current && summary && <span>{hint} No sync or publishing.</span>}
  </div>
}
