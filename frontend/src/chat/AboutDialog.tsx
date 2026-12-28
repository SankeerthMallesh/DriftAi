import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MAX_ME, readMe, saveMe } from './about.ts'
import './chat.css'

export default function AboutDialog({ scope, onClose }: { scope: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState(() => readMe(scope)), [problem, setProblem] = useState('')
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  const leave = () => { if (text.trim() === readMe(scope) || window.confirm('Close without saving your changes?')) onClose() }
  return (
    <dialog ref={dialog} className="dplug" aria-labelledby="dme-title" onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }} onCancel={e => { e.preventDefault(); leave() }} onClick={e => { if (e.target === e.currentTarget) leave() }}>
      <div className="dplug-in">
        <header><h2 id="dme-title">What Drift should remember</h2><button type="button" aria-label="Close" onClick={leave}><X size={20} aria-hidden /></button></header>
        <p>Your advisors get this in every chat, so you don’t have to repeat yourself.</p>
        <form onSubmit={e => { e.preventDefault(); if (saveMe(scope, text)) onClose(); else setProblem('That couldn’t be saved on this device.') }}>
          <label>About you and how you like answers<textarea autoFocus rows={6} maxLength={MAX_ME} value={text} placeholder="I run a small bakery in Leeds with two staff. We’re closed on Mondays. Keep answers short." onChange={e => setText(e.target.value)} /></label>
          {problem && <p role="alert">{problem}</p>}
          <p>Saved in this browser only, and sent to Cloudflare’s AI with your messages. Leave out passwords and private details. To forget it, clear the box and save.</p>
          <button type="submit" className="dchat-main">Save</button>
        </form>
      </div>
    </dialog>
  )
}
