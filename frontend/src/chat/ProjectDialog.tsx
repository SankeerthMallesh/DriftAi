import { FileText, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MAX_ABOUT, MAX_FILES, saveProject, type FileWords, type Project, type ProjectFile } from './history.ts'
import './chat.css'

export default function ProjectDialog({ scope, project, onSaved, onClose }: { scope: string; project: Project | null; onSaved: (p: Project) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), picker = useRef<HTMLInputElement>(null), alive = useRef(true)
  const [name, setName] = useState(project?.name ?? ''), [about, setAbout] = useState(project?.about ?? ''), [problems, setProblems] = useState<string[]>([])
  const [files, setFiles] = useState<ProjectFile[]>(project?.files ?? [])
  const [opening, setOpening] = useState('')
  const [saving, setSaving] = useState(false)
  const added = useRef<FileWords[]>([]), now = useRef(files)
  const put = (list: ProjectFile[]) => { now.current = list; setFiles(list) }
  useEffect(() => { alive.current = true; if (!dialog.current?.open) dialog.current?.showModal(); return () => { alive.current = false } }, [])

  const changed = name !== (project?.name ?? '') || about !== (project?.about ?? '') || files.map(f => f.id).join() !== (project?.files ?? []).map(f => f.id).join()
  const leave = () => { if (!(changed || opening) || window.confirm('Close without saving your changes?')) onClose() }

  async function add(list: File[]) {
    if (!list.length || opening || saving) return
    setProblems([])
    const wrong: string[] = []
    setOpening(list[0].name)
    const reader = await import('./files/read.ts').catch(() => null)
    if (!alive.current) return
    if (!reader) { setOpening(''); setProblems(['Files couldn’t be opened. Check your connection and try again.']); return }
    const { openFile } = reader
    for (const f of list) {
      if (!alive.current) return
      if (now.current.length >= MAX_FILES) { wrong.push(`A project holds up to ${MAX_FILES} files, so some weren’t added.`); break }
      setOpening(f.name)
      try {
        const got = await openFile(f, { photos: true, voiceSeconds: 0, wordsOnly: true })
        if (!alive.current) return
        if (!got.text) throw new Error(`“${got.name}” is a scan or picture, so there are no words to keep. Add it in a chat instead.`)
        const id = crypto.randomUUID()
        added.current.push({ id, text: got.text })
        // A newer copy takes the place of the old one.
        put([...now.current.filter(x => x.name !== got.name), { id, name: got.name, about: got.about, cut: got.cut }])
      } catch (e) { wrong.push((e as Error).message) }
    }
    if (!alive.current) return
    setOpening(''); setProblems(wrong)
  }
  const save = async () => {
    const p: Project = { id: project?.id ?? crypto.randomUUID(), scope, name: name.trim(), about: about.trim(), at: project?.at ?? Date.now(), files }
    if (!p.name || opening || saving) return
    setSaving(true)
    try { await saveProject(p, added.current); onSaved(p) } catch { setSaving(false); setProblems(['That couldn’t be saved on this device. Your browser may be out of space or in a private window.']) }
  }
  return (
    <dialog ref={dialog} className="dplug" aria-labelledby="dproj-title" onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }} onCancel={e => { e.preventDefault(); leave() }} onClick={e => { if (e.target === e.currentTarget) leave() }}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void add([...e.dataTransfer.files]) }}>
      <div className="dplug-in">
        <header><h2 id="dproj-title">{project ? 'Edit project' : 'New project'}</h2><button type="button" aria-label="Close" onClick={leave}><X size={20} aria-hidden /></button></header>
        <p>Keep chats about one thing together, such as a launch or a new shop.</p>
        <form onSubmit={e => { e.preventDefault(); void save() }}>
          <label>Name<input autoFocus={!project} maxLength={60} required autoComplete="off" value={name} onChange={e => setName(e.target.value)} /></label>
          <label>What should your advisors know? (optional)<textarea rows={4} maxLength={MAX_ABOUT} value={about} placeholder="We’re opening a second bakery in June. Budget is $20,000." onChange={e => setAbout(e.target.value)} /></label>
          <section className="dproj-files" aria-label="Files">
            <h3>Files your advisors can use (optional)</h3>
            <ul>{files.map(f => <li key={f.id}><FileText size={16} aria-hidden /><span>{f.name}</span>{f.about && <small className="dchat-small">{f.about}</small>}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => put(files.filter(x => x.id !== f.id))}><X size={16} aria-hidden /></button></li>)}</ul>
            <button type="button" className="dproj-add" disabled={!!opening || saving || files.length >= MAX_FILES} onClick={() => picker.current?.click()}><Plus size={17} aria-hidden />{opening ? `Opening ${opening.slice(-40)}…` : 'Add files'}</button>
            <input ref={picker} type="file" multiple hidden onChange={e => { void add([...e.target.files ?? []]); e.target.value = '' }} />
          </section>
          {problems.map(x => <p key={x} role="alert">{x}</p>)}
          <p>The words in your files are saved in this browser. With each message, your note and the parts of the files that match go to Cloudflare’s AI.</p>
          <button type="submit" className="dchat-main" disabled={!name.trim() || !!opening || saving}>{project ? 'Save' : 'Create project'}</button>
        </form>
      </div>
    </dialog>
  )
}
