import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MAX_ABOUT, saveProject, type Project } from './history.ts'
import './chat.css'

export default function ProjectDialog({ scope, project, onSaved, onClose }: { scope: string; project: Project | null; onSaved: (p: Project) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(project?.name ?? ''), [about, setAbout] = useState(project?.about ?? ''), [problem, setProblem] = useState('')
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  const save = async () => {
    const p: Project = { id: project?.id ?? crypto.randomUUID(), scope, name: name.trim(), about: about.trim(), at: project?.at ?? Date.now() }
    if (!p.name) return
    try { await saveProject(p); onSaved(p) } catch { setProblem('That couldn’t be saved on this device. Your browser may be out of space or in a private window.') }
  }
  return (
    <dialog ref={dialog} className="dplug" aria-labelledby="dproj-title" onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dplug-in">
        <header><h2 id="dproj-title">{project ? 'Edit project' : 'New project'}</h2><button type="button" aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button></header>
        <p>Keep chats about one thing together, such as a launch or a new shop.</p>
        <form onSubmit={e => { e.preventDefault(); void save() }}>
          <label>Name<input autoFocus maxLength={60} required autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></label>
          <label>What should your advisors know? (optional)<textarea rows={5} maxLength={MAX_ABOUT} value={about} placeholder="We’re opening a second bakery in June. Budget is $20,000." onChange={e => setAbout(e.target.value)} /></label>
          <p>This goes to Cloudflare’s AI with each message in the project, so you don’t have to repeat it.</p>
          {problem && <p role="alert">{problem}</p>}
          <button type="submit" className="dchat-main" disabled={!name.trim()}>{project ? 'Save' : 'Create project'}</button>
        </form>
      </div>
    </dialog>
  )
}
