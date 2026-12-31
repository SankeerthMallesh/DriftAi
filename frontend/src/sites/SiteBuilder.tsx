import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUp, Download, Image as ImageIcon, RotateCcw, Square, X} from 'lucide-react'
import DriftLogo from '../DriftLogo'
import {MESSAGE_LIMIT, validateMessage} from './client.ts'
import {buildView, consentNotice, originLabel, stageLabel} from './conversation.ts'
import PhotoTray from './PhotoTray.tsx'
import {useSiteConversation} from './useSiteConversation.ts'
import './site-builder.css'

/**
 * The server-backed builder. Shown only when VITE_SITE_BUILDER_ENABLED is 'true' and the server reports itself ready.
 * It never substitutes a local template: when the server cannot answer, it says so and the local examples stay separate.
 */
/** The outline drawn on the build screen: each piece lights up at the step that makes it. */
const WIRE: [string, number][] = [['w-nav', 0], ['w-title', 1], ['w-text', 1], ['w-btn', 1], ['w-art', 2], ['w-card1', 2], ['w-card2', 2], ['w-card3', 2]]

export default function SiteBuilder() {
  const {state, conversation} = useSiteConversation(true)
  const dialog = useRef<HTMLDialogElement>(null)
  const feed = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<{node: string, value: string} | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [photosOpen, setPhotosOpen] = useState(false)
  const [urls, setUrls] = useState<{view: string, file: string} | null>(null)
  const busy = state.phase === 'working'
  const problem = text ? validateMessage(text) : null
  const preview = state.preview
  const build = buildView(busy ? state.stage ?? 'queued' : null, !!preview)

  // The preview and the download are the same verified bytes. The preview is shown in an iframe with every sandbox
  // restriction; the download is typed as a plain file so a browser saves it instead of opening it on this origin.
  useEffect(() => {
    if (!preview) { setUrls(null); return }
    const view = URL.createObjectURL(new Blob([preview.bytes], {type: 'text/html;charset=utf-8'}))
    const file = URL.createObjectURL(new Blob([preview.bytes], {type: 'application/octet-stream'}))
    setUrls({view, file})
    return () => { URL.revokeObjectURL(view); URL.revokeObjectURL(file) }
  }, [preview])
  useEffect(() => { if (state.needsConsent) { setAgreed(false); conversation.agree(false) } }, [state.needsConsent, conversation])
  useLayoutEffect(() => { if (feed.current) feed.current.scrollTop = feed.current.scrollHeight }, [state.lines, state.stage])

  if (state.phase === 'checking' || state.phase === 'unavailable') return null
  if (state.phase === 'signed_out' && !dialog.current?.open) {
    return <p className="sb-note">AI website builder · Sign in to use it</p>
  }

  async function submit() {
    if (busy || !text.trim() || problem) return
    const sent = text
    const clear = () => setText(now => now === sent ? '' : now) // keep anything typed while the request was in flight
    if (editing) {
      if (await conversation.edit(editing.node, 'heading', sent)) { clear(); setEditing(null) }
      return
    }
    if (await conversation.send(sent)) clear()
  }

  const modeBadge = state.mode === 'ai' ? 'AI draft · Private · Not published' : 'Test response · No live AI · Not published'
  return <>
    <button type="button" className="sb-open" onClick={() => dialog.current?.showModal()}>
      Build with the website builder <span>{modeBadge}</span>
    </button>
    <dialog ref={dialog} className="sb" aria-label="Website builder" aria-describedby="sb-mode">
      <header>
        <DriftLogo size={22}/>
        <strong id="sb-mode" className={'sb-mode sb-mode-' + (state.mode ?? 'none')}>{modeBadge}</strong>
        {preview && <span className="sb-version">v{preview.number}</span>}
        <button type="button" className="sb-close" aria-label="Close website builder" onClick={() => dialog.current?.close()}><X size={20}/></button>
      </header>
      <div className="sb-body">
        <section className="sb-chat" aria-label="Conversation">
          <div ref={feed} className="sb-feed" role="log" aria-live="polite" tabIndex={0}>
            {!state.lines.length && <p className="sb-empty">Describe the business and who the site is for.</p>}
            {state.lines.map(l => <div key={l.key} className={'sb-line sb-' + l.role}>
              <span className="sr-only">{l.role === 'user' ? 'You' : 'Drift'} · </span>{l.text}
              {l.versionId && l.versionId !== state.head && !busy &&
                <button type="button" className="sb-restore" onClick={() => void conversation.restore(l.versionId!)}><RotateCcw size={13}/> Restore this version</button>}
              {l.versionId && l.versionId !== preview?.versionId &&
                <button type="button" className="sb-restore" onClick={() => void conversation.show(l.versionId!)}>View</button>}
            </div>)}
            {busy && <p role="status" className="sb-stage">{stageLabel(state.stage)}</p>}
            {state.pending && !busy && <p className="sb-pending">Drift asked: {state.pending.question} Your next message answers it.</p>}
          </div>
          <div className="sb-composer">
            {state.needsConsent && <label className="sb-consent">
              <input type="checkbox" checked={agreed} onChange={e => { setAgreed(e.currentTarget.checked); conversation.agree(e.currentTarget.checked) }}/>
              <span>{consentNotice(state.mode, state.retention)}</span>
            </label>}
            {photosOpen && state.photosAvailable && <PhotoTray id="sb-photos" state={state} conversation={conversation} agreed={agreed}/>}
            {editing && <button type="button" className="sb-target" onClick={() => { setEditing(null); setText('') }}>Exact heading text · {editing.node} <X size={13}/></button>}
            <textarea aria-label={editing ? 'Exact replacement heading' : 'Message the website builder'} value={text} rows={2}
              aria-invalid={!!problem} disabled={state.phase === 'signed_out'}
              placeholder={preview ? 'Ask for a change or a question about this draft…' : 'Design a website for…'}
              onChange={e => setText(e.currentTarget.value)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) void submit() }
              }}/>
            <div className="sb-row">
              {state.outline.length > 0 && !busy && <select aria-label="Replace a heading exactly" value="" onChange={e => {
                const node = state.outline.find(o => o.id === e.currentTarget.value)
                if (node) { setEditing({node: node.id, value: node.heading}); setText(node.heading) }
              }}>
                <option value="">Replace a heading exactly…</option>
                {state.outline.map(o => <option key={o.id} value={o.id}>{o.heading}</option>)}
              </select>}
              {state.photosAvailable && <button type="button" className="sb-ph-toggle" aria-expanded={photosOpen} aria-controls="sb-photos"
                disabled={state.phase === 'signed_out'} onClick={() => setPhotosOpen(open => !open)}>
                <ImageIcon size={15} aria-hidden="true"/> Photos{state.photos.length > 0 && ` · ${state.photos.length}`}
              </button>}
              <span className="sb-count" role="status">{text.length > MESSAGE_LIMIT - 50 ? `${MESSAGE_LIMIT - text.length} left` : problem && text ? problem : ''}</span>
              {busy
                ? <button type="button" className="sb-send" aria-label="Stop" onClick={() => void conversation.stop()}><Square size={15}/></button>
                : <button type="button" className="sb-send" aria-label="Send" disabled={!text.trim() || !!problem || state.phase !== 'idle' || (state.needsConsent && !agreed)} onClick={() => void submit()}><ArrowUp size={18}/></button>}
            </div>
          </div>
        </section>
        <section className="sb-preview" aria-label="Website preview" aria-busy={busy}>
          {build.mode === 'thinking' && <p className="sb-thinking" aria-hidden="true">{build.title}</p>}
          {urls && preview
            ? <>
                <div className="sb-bar">
                  <span>Version {preview.number} · {originLabel(preview.origin)}{preview.versionId !== state.head && ' · Earlier version'}</span>
                  <a href={urls.file} download={preview.filename}><Download size={15}/> Export HTML</a>
                </div>
                {/* Keyed by version, so each new page fades in as it replaces the build screen. */}
                <iframe key={preview.versionId} className="sb-fresh" sandbox="allow-scripts" title="Website draft" src={urls.view}/>
              </>
            : build.mode !== 'building' && <p className="sb-empty">The preview appears here once a version is saved.</p>}
          {/* The words are already announced from the conversation log, so this screen is for the eye only. */}
          {build.mode === 'building' && <div className="sb-build" aria-hidden="true">
            <div className="sb-wire">
              {WIRE.map(([name, from]) => <i key={name} className={name.replace(/\d$/, '') + (build.at >= from ? ' on' : '')}/>)}
            </div>
            <strong>{build.title}</strong>
            <ol>{build.steps.map(step => <li key={step.label} className={'is-' + step.state}>{step.label}</li>)}</ol>
          </div>}
        </section>
      </div>
      <footer>
        Drafts are private to your account and are never published from here.
        {state.projectId && !busy && (deleting
          ? <> Delete this draft and all its versions? <button type="button" className="sb-link" onClick={() => { setDeleting(false); void conversation.remove() }}>Delete</button> <button type="button" className="sb-link" onClick={() => setDeleting(false)}>Keep</button></>
          : <> <button type="button" className="sb-link" onClick={() => setDeleting(true)}>Delete this draft</button></>)}
      </footer>
    </dialog>
  </>
}
