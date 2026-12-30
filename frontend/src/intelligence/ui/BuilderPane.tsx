import { ArrowUp, Download, History, Monitor, PencilLine, Plus, Smartphone, Square, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { LIMITS, ORIGIN_LABEL, type Origin } from '../contracts.ts'
import { ConstraintLedger } from '../context.ts'
import { approvedForTurn, CloudProvider, fetchCloudStatus, type CloudStatus } from '../cloudProvider.ts'
import { decide, deterministicSiteIntent, readClientFlags } from '../router.ts'
import { manualEdit, restoreRevision, runBuilderTurn } from '../site/builder.ts'
import { RENDERER_VERSION, safeFileName, sha256Hex } from '../site/renderer.ts'
import { randomId, StoreConflict, type MessageRecord, type ProjectRecord, type ProjectStore, type RevisionRecord } from '../storage.ts'
import BlankSiteForm from './BlankSiteForm.tsx'
import { licenceCredit } from '../workersAi.ts'
import ModelPanel, { primary, secondary } from './ModelPanel.tsx'
import SitePreview, { downloadHtml } from './SitePreview.tsx'
import type { LocalAi } from './useLocalAi.ts'

const FLAGS = readClientFlags(import.meta.env as Record<string, unknown>)
const STAGES: Record<string, string> = { generating: 'Writing the draft…', validating: 'Checking the draft…', repairing: 'Fixing the draft’s format (one retry)…', rendering: 'Building the page…', saving: 'Saving…' }

function OriginTag({ origin }: { origin: Origin | null }) {
  if (!origin) return null
  return <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-[12px] text-faint">{ORIGIN_LABEL[origin]}</span>
}

export default function BuilderPane({ ai, store, scope }: { ai: LocalAi; store: ProjectStore; scope: string }) {
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [projectId, setProjectId] = useState<string | null>(null)
  const [head, setHead] = useState<RevisionRecord | null>(null)
  const [revisions, setRevisions] = useState<RevisionRecord[]>([])
  const [messages, setMessages] = useState<MessageRecord[]>([])
  const [ledger, setLedger] = useState(() => new ConstraintLedger())
  const [, bump] = useState(0)
  const [stage, setStage] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [view, setView] = useState<'chat' | 'preview'>('chat')
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop')
  const [panel, setPanel] = useState<'none' | 'versions' | 'edit' | 'blank'>('none')
  const [notice, setNotice] = useState<string | null>(null)
  const run = useRef<AbortController | null>(null)
  const [cloud, setCloud] = useState<CloudStatus>({ ready: false, modelAlias: null })
  const [cloudChoice, setCloudChoice] = useState(false)
  const cloudProvider = useMemo(() => new CloudProvider(FLAGS), [])
  // Provider availability alone never authorizes sending the draft off-device.
  const useCloud = cloud.ready && cloudChoice

  useEffect(() => {
    if (!FLAGS.freeCloudDisplay) return
    let live = true
    void fetchCloudStatus().then(s => { if (live) setCloud(s) })
    return () => { live = false }
  }, [])
  const log = useRef<HTMLDivElement>(null)

  const refresh = useCallback(async (pid: string | null) => {
    setProjects(await store.listProjects(scope))
    if (!pid) {
      setLedger(new ConstraintLedger())
      setHead(null)
      setRevisions([])
      setMessages([])
      return
    }
    const p = await store.getProject(scope, pid)
    setLedger(new ConstraintLedger(p?.constraints ?? []))
    setHead(await store.head(scope, pid))
    setRevisions(await store.listRevisions(scope, pid))
    setMessages(await store.listMessages(scope, pid))
  }, [store, scope])

  useEffect(() => {
    let live = true
    void (async () => {
      const interrupted = await store.recoverInterrupted(scope)
      const list = await store.listProjects(scope)
      if (!live) return
      const first = list[0]?.id ?? null
      setProjectId(first)
      await refresh(first)
      if (interrupted.length) setNotice('A request was interrupted when the page closed. Your last saved version is shown; send it again to retry.')
    })()
    return () => {
      live = false
      run.current?.abort()
    }
  }, [store, scope, refresh])

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [messages, stage])

  const say = async (pid: string, role: 'user' | 'assistant', body: string, origin: Origin | null, status: MessageRecord['status'] = 'ok') => {
    await store.addMessage(scope, { id: randomId('m_'), projectId: pid, role, text: body.slice(0, 4000), origin, status, createdAt: Date.now() })
  }

  const ensureProject = async (name: string) => {
    if (projectId) return projectId
    const p = await store.createProject(scope, name.split(/\s+/).slice(0, 6).join(' ') || 'New site')
    setProjectId(p.id)
    return p.id
  }

  const undo = async (pid: string) => {
    if (!head?.parentId) return say(pid, 'assistant', 'There is no earlier version to go back to.', 'deterministic')
    await restoreRevision(store, scope, pid, head.parentId)
    await say(pid, 'assistant', 'Went back to the previous version (saved as a new version, so you can redo by restoring).', 'deterministic')
  }

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    const userText = text.trim().slice(0, LIMITS.maxUserMessage)
    if (!userText || stage || panel === 'blank') return
    setText('')
    setNotice(null)
    const det = deterministicSiteIntent(userText)
    if (det === 'stop') {
      run.current?.abort()
      return
    }
    const pid = await ensureProject(userText)
    await say(pid, 'user', userText, null)
    if (det === 'undo') {
      await undo(pid)
      return refresh(pid)
    }
    if (det === 'export') {
      if (head) downloadHtml(head.html, safeFileName(head.document.name, head.version))
      await say(pid, 'assistant', head ? `Downloaded version ${head.version}.` : 'There is nothing to download yet.', 'deterministic')
      return refresh(pid)
    }
    if (det === 'status') {
      await say(pid, 'assistant', ai.ready ? `On-device AI is loaded (${ai.model?.label}).` : 'No model is loaded.', 'deterministic')
      return refresh(pid)
    }
    // Sending with the cloud option on is the approval for this turn's cloud calls.
    const route = decide({ flags: FLAGS, localSupported: ai.supported, localReady: ai.ready, localConsent: ai.consented || ai.ready, userChoseCloud: useCloud, cloudReady: cloud.ready, cloudConsentForTurn: useCloud }, null)
    const onCloud = route.kind === 'cloud' && !!cloud.modelAlias
    if (!onCloud && (route.kind !== 'local' || !ai.ready || !ai.model)) {
      await say(pid, 'assistant', `${route.kind === 'unavailable' ? route.reason : 'Start local AI first.'} ${head ? 'Choose Edit text in Preview to change your draft by hand.' : 'Choose Start with a blank page to write your own sections.'}`, 'deterministic', 'error')
      return refresh(pid)
    }
    const ctrl = new AbortController()
    run.current = ctrl
    setStage('generating')
    setView('chat')
    try {
      const history = messages.slice(-6).map(m => ({ role: m.role, text: m.text }))
      const provider = onCloud ? approvedForTurn(cloudProvider) : ai.provider
      const modelId = onCloud ? cloud.modelAlias! : ai.model!.id
      const out = await runBuilderTurn({ provider, modelId, store, scope, projectId: pid, userText, turnId: randomId('t_'), ledger, history, signal: ctrl.signal, onStatus: s => setStage(s) })
      if (out.kind === 'committed') {
        const extra = out.assumptions.length ? `\nAssumptions to check: ${out.assumptions.join(' · ')}` : ''
        await say(pid, 'assistant', `${out.reply}${out.repaired ? ' (format fixed on one retry)' : ''}${extra}`, out.origin)
      } else if (out.kind === 'answer') await say(pid, 'assistant', out.reply, out.origin)
      else if (out.kind === 'clarify') await say(pid, 'assistant', out.questions?.length ? `${out.question}\n${out.questions.map(q => `• ${q.ask}${q.options.length ? ` (${q.options.join(' / ')})` : ''}`).join('\n')}` : out.question, out.origin)
      else if (out.kind === 'unsupported') await say(pid, 'assistant', `That’s outside what a static draft can do: ${out.reason}`, out.origin)
      else await say(pid, 'assistant', `${out.message}${out.issues?.length ? ` (${out.issues.slice(0, 3).join('; ')})` : ''}`, 'deterministic', out.code === 'canceled' ? 'interrupted' : 'error')
    } catch (err) {
      await say(pid, 'assistant', err instanceof Error ? err.message : 'This change stopped before it finished. Your last version is unchanged, so you can send it again.', 'deterministic', 'error')
    } finally {
      run.current = null
      setStage(null)
      await refresh(pid)
    }
  }

  const removeConstraint = async (id: string) => {
    if (!projectId) return
    ledger.remove(id)
    await store.saveConstraints(scope, projectId, ledger.all())
    bump(n => n + 1)
  }

  const constraints = ledger.active('site')
  const canDownload = !!head
  const busy = !!stage
  const writing = panel === 'blank'
  const lastBrief = [...messages].reverse().find(m => m.role === 'user')?.text

  function startBlank() {
    setCloudChoice(false)
    setPanel('blank')
    setView('preview')
  }

  function switchProject(id: string | null) {
    setPanel('none')
    setCloudChoice(false)
    setProjectId(id)
    void refresh(id)
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
      {/* Mobile switch between chat and preview */}
      <div className="flex gap-1 rounded-xl border border-line bg-surface-1 p-1 lg:hidden" role="tablist" aria-label="Builder view">
        {(['chat', 'preview'] as const).map(v => (
          <button key={v} role="tab" aria-selected={view === v} type="button" onClick={() => setView(v)} className={`min-h-11 flex-1 rounded-lg text-sm ${view === v ? 'bg-surface-2 text-ink' : 'text-soft'}`}>{v === 'chat' ? 'Chat' : 'Preview'}</button>
        ))}
      </div>

      <section aria-label="Website chat" className={`flex min-h-0 flex-col gap-3 ${view === 'preview' ? 'max-lg:hidden' : ''}`}>
        {cloud.ready && (
          <div role="radiogroup" aria-label="Where the AI runs" className="flex flex-col gap-2 rounded-2xl border border-line bg-surface-1 p-3 text-sm">
            <div className="flex gap-2">
              {([[false, 'This device'], [true, 'Drift cloud (free)']] as const).map(([value, label]) => (
                <button key={label} type="button" role="radio" aria-checked={useCloud === value} disabled={busy || writing}
                  onClick={() => setCloudChoice(value)}
                  className={`min-h-11 flex-1 rounded-xl border px-3 ${useCloud === value ? 'border-rail bg-surface-2 text-ink' : 'border-line text-soft'}`}>{label}</button>
              ))}
            </div>
            <p className="text-[13px] text-soft">
              {useCloud
                ? cloud.provider === 'groq' && cloud.fallback === 'google'
                  ? 'Your messages and the current draft are sent to Groq’s free AI when you press Send, or to Google’s free AI when Groq is busy (Google may use free-tier messages to improve its products). Free, with a daily limit.'
                  : cloud.provider === 'google'
                  ? 'Your messages and the current draft are sent to Google’s free AI when you press Send. Google may use free-tier messages to improve its products. Free, with a daily limit.'
                  : cloud.provider === 'groq'
                  ? 'Your messages and the current draft are sent to Groq’s free AI when you press Send. Free, with a daily limit.'
                  : 'Your messages and the current draft are sent to Cloudflare’s free AI when you press Send. Needs sign-in, with a daily limit.' + (licenceCredit(cloud.modelAlias) && ` ${licenceCredit(cloud.modelAlias)}.`)
                : 'Local AI requires a compatible device and a model download. Cloud AI only receives your draft and messages if you select it and send a request.'}
            </p>
          </div>
        )}
        {!useCloud && <ModelPanel ai={ai} compact={ai.ready} />}
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="intel-project">Project</label>
          <select id="intel-project" disabled={busy || writing} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface-1 px-3 text-sm" value={projectId ?? ''} onChange={e => switchProject(e.target.value || null)}>
            <option value="">New site</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" className={secondary} disabled={busy || writing} onClick={() => switchProject(null)} aria-label="Start a new site"><Plus size={15} aria-hidden /></button>
        </div>
        {!head && <button type="button" className={`${secondary} lg:hidden`} disabled={busy} onClick={startBlank}>
          <PencilLine size={15} aria-hidden />{writing ? 'Continue writing' : 'Start with a blank page'}
        </button>}
        {constraints.length > 0 && (
          <ul aria-label="Rules for this site" className="flex flex-wrap gap-1.5">
            {constraints.map(c => (
              <li key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-1 py-0.5 pl-2.5 pr-1 text-xs">
                {c.text}
                <button type="button" onClick={() => void removeConstraint(c.id)} aria-label={`Remove rule: ${c.text}`} className="grid size-7 place-items-center rounded-full text-faint hover:text-ink"><X size={12} aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        <div ref={log} className="scroll-thin min-h-[160px] flex-1 space-y-3 overflow-y-auto rounded-2xl border border-line bg-surface-1 p-3" aria-live="polite" aria-relevant="additions">
          {!messages.length && <p className="text-sm text-soft">Describe the business and the site you want, e.g. “A site for my neighborhood bookkeeping practice. Calm, trustworthy. No prices.” Then ask for changes, or ask questions about the draft.</p>}
          {notice && <p className="rounded-xl bg-warn-bg p-2 text-sm text-warn">{notice}</p>}
          {messages.map(m => (
            <div key={m.id} className={m.role === 'user' ? 'ml-8 rounded-2xl bg-surface-2 px-3 py-2' : 'mr-4'}>
              <p className="whitespace-pre-wrap text-sm">{m.text}</p>
              {m.role === 'assistant' && <p className="mt-1"><OriginTag origin={m.origin} />{m.status === 'error' && <span className="ml-2 text-[12px] text-bad">not applied</span>}</p>}
            </div>
          ))}
          {stage && <p className="text-sm text-soft">{stage === 'generating' ? (useCloud ? 'Writing the draft with the free cloud AI…' : 'Writing the draft on this device…') : (STAGES[stage] ?? stage)}</p>}
        </div>
        <form onSubmit={e => void send(e)} className="flex items-end gap-2">
          <label className="sr-only" htmlFor="intel-site-input">Message for the website builder</label>
          <textarea id="intel-site-input" rows={2} value={text} readOnly={writing} maxLength={LIMITS.maxUserMessage} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
            placeholder={head ? 'Ask for a change or a question about the draft' : 'Describe your business and site'}
            className="min-h-12 flex-1 resize-none rounded-2xl border border-line bg-panel px-3 py-2.5 text-base focus:border-rail focus:outline-none" />
          {writing ? (
            <span className="text-xs text-soft">{busy ? 'Saving…' : 'Finish or cancel in Preview'}</span>
          ) : busy ? (
            <button type="button" onClick={() => run.current?.abort()} className={secondary} aria-label="Stop"><Square size={15} aria-hidden /></button>
          ) : (
            <button type="submit" disabled={!text.trim()} className={primary} aria-label="Send"><ArrowUp size={16} aria-hidden /></button>
          )}
        </form>
      </section>

      <section aria-label="Draft preview" className={`flex min-h-0 flex-col gap-3 ${view === 'chat' ? 'max-lg:hidden' : ''}`}>
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-soft">{head ? `Version ${head.version} · private draft · not published` : 'No draft yet'}</p>
          <button type="button" className={secondary} onClick={() => setWidth(w => (w === 'desktop' ? 'mobile' : 'desktop'))} aria-label={width === 'desktop' ? 'Preview phone width' : 'Preview full width'}>
            {width === 'desktop' ? <Smartphone size={15} aria-hidden /> : <Monitor size={15} aria-hidden />}
          </button>
          <button type="button" className={secondary} disabled={!head?.parentId || busy} onClick={() => projectId && void undo(projectId).then(() => refresh(projectId))}><Undo2 size={15} aria-hidden /> Undo</button>
          <button type="button" className={secondary} disabled={!revisions.length} onClick={() => setPanel(p => (p === 'versions' ? 'none' : 'versions'))} aria-expanded={panel === 'versions'}><History size={15} aria-hidden /> Versions</button>
          <button type="button" className={secondary} disabled={!head || busy} onClick={() => setPanel(p => (p === 'edit' ? 'none' : 'edit'))} aria-expanded={panel === 'edit'}><PencilLine size={15} aria-hidden /> Edit text</button>
          <button type="button" className={secondary} disabled={!canDownload} onClick={() => head && downloadHtml(head.html, safeFileName(head.document.name, head.version))}><Download size={15} aria-hidden /> Download HTML</button>
        </div>

        {panel === 'versions' && projectId && (
          <ol className="max-h-56 space-y-1 overflow-y-auto rounded-2xl border border-line bg-surface-1 p-2 text-sm" aria-label="Versions">
            <li className="px-2 pb-1 text-xs text-faint">Keeps the last {LIMITS.maxRevisions} versions on this device. Download any you want to keep longer.</li>
            {revisions.map(r => (
              <li key={r.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-surface-2">
                <span className="num w-10 text-faint">v{r.version}</span>
                <span className="min-w-0 flex-1 truncate">{r.summary}</span>
                <OriginTag origin={r.provenance.origin} />
                {r.id !== head?.id && <button type="button" className="min-h-9 rounded-lg px-2 text-soft hover:text-ink" onClick={() => void restoreRevision(store, scope, projectId, r.id).then(() => refresh(projectId)).catch(err => setNotice(err instanceof StoreConflict ? err.message : 'Restore failed.'))}>Restore</button>}
              </li>
            ))}
          </ol>
        )}

        {panel === 'edit' && head && projectId && <ManualEditor key={head.id} rev={head} onSave={async (sectionId, field, value) => {
          try {
            await manualEdit(store, scope, projectId, sectionId, field, value, ledger)
            setPanel('none')
            await refresh(projectId)
          } catch (err) {
            setNotice(err instanceof Error ? err.message : 'That edit was not valid.')
          }
        }} />}

        {head ? (
          <div className="min-h-[420px] flex-1"><SitePreview html={head.html} title={head.document.name} width={width} /></div>
        ) : writing ? (
          <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto">
            <button type="button" className={secondary} disabled={busy} onClick={() => { setPanel('none'); setView('chat') }}>
              <X size={15} aria-hidden />Cancel
            </button>
            <BlankSiteForm brief={text.trim() || lastBrief} onCreate={async (doc, html) => {
              if (busy) return
              setStage('saving')
              try {
                const pid = projectId ?? (await store.createProject(scope, doc.name)).id
                setProjectId(pid)
                // A blank page may only become the first version. Preserve any concurrent edit.
                await store.commit(scope, pid, 0, {
                  kind: 'manual', document: doc, html, sha256: await sha256Hex(html),
                  bytes: new TextEncoder().encode(html).length, constraints: ledger.all(),
                  provenance: { origin: 'deterministic', rendererVersion: RENDERER_VERSION },
                  summary: 'Created by hand from your own sections.', assumptions: [],
                })
                await refresh(pid)
                setPanel('none')
              } finally {
                setStage(null)
              }
            }} />
          </div>
        ) : (
          <div className="grid flex-1 place-items-center rounded-2xl border border-dashed border-line p-6 text-center">
            <div className="max-w-sm space-y-3">
              <p className="text-soft">Write your own sections or set up AI in Chat. Your private preview blocks external connections and form submissions.</p>
              <button type="button" className={secondary} disabled={busy} onClick={startBlank}>Start with a blank page</button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

function ManualEditor({ rev, onSave }: { rev: RevisionRecord; onSave: (sectionId: string, field: 'heading' | 'body', value: string) => Promise<void> }) {
  const sections = rev.document.page.sections
  const [sectionId, setSectionId] = useState(sections[0].id)
  const [field, setField] = useState<'heading' | 'body'>('heading')
  const current = useMemo(() => sections.find(s => s.id === sectionId), [sections, sectionId])
  const [value, setValue] = useState(current?.heading ?? '')
  useEffect(() => {
    setValue((field === 'heading' ? current?.heading : current?.body) ?? '')
  }, [current, field])
  return (
    <form className="space-y-2 rounded-2xl border border-line bg-surface-1 p-3" onSubmit={e => { e.preventDefault(); void onSave(sectionId, field, value) }}>
      <p className="text-xs text-faint">Direct edit. No AI involved; the same safety checks apply.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Section" className="min-h-11 rounded-xl border border-line bg-surface-2 px-3 text-sm" value={sectionId} onChange={e => setSectionId(e.target.value)}>
          {sections.map(s => <option key={s.id} value={s.id}>{s.heading.slice(0, 40)}</option>)}
        </select>
        <select aria-label="Field" className="min-h-11 rounded-xl border border-line bg-surface-2 px-3 text-sm" value={field} onChange={e => setField(e.target.value as 'heading' | 'body')}>
          <option value="heading">Heading</option>
          <option value="body">Text</option>
        </select>
      </div>
      <label className="sr-only" htmlFor="intel-manual">New text</label>
      <textarea id="intel-manual" rows={field === 'heading' ? 2 : 5} maxLength={field === 'heading' ? LIMITS.maxHeading : LIMITS.maxBody} value={value} onChange={e => setValue(e.target.value)} className="w-full rounded-xl border border-line bg-panel p-2 text-base" />
      <button type="submit" className={primary}>Save as new version</button>
    </form>
  )
}
