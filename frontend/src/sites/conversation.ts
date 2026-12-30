// The server-backed website conversation, without React. The server owns every version; this only mirrors it.
// It never falls back to the local templates: if the builder is unavailable it says so and stays unavailable.

import { createSiteClient, randomKey, SiteError, validateMessage, type JobStatus, type PhotoPlace, type PhotoView, type SiteClient } from './client.ts'

export type Phase = 'checking' | 'unavailable' | 'signed_out' | 'idle' | 'working'

export interface Line {
  key: string
  role: 'user' | 'drift' | 'notice'
  text: string
  versionId?: string | null
  number?: number | null
}

export interface Preview {
  versionId: string
  number: number
  sha256: string
  filename: string
  bytes: ArrayBuffer
  origin: string
}

export interface SiteState {
  phase: Phase
  mode: 'fixture' | 'ai' | null
  statusLabel: string
  reasons: string[]
  retention: string | null
  projectId: string | null
  head: string | null
  headNumber: number | null
  revision: number
  lines: Line[]
  jobId: string | null
  stage: string | null
  preview: Preview | null
  pending: { messageId: string, question: string } | null
  /** True until the user has agreed to the notice shown before a first project is created. */
  needsConsent: boolean
  outline: { id: string, kind: string, heading: string }[]
  /** False when the server has no photo storage. The builder then works as before and shows no photo controls. */
  photosAvailable: boolean
  photos: PhotoView[]
  photoLimit: number
  photoDescriptionLimit: number
  /** The largest picture, in bytes, the browser should send. Below the server's own limit. */
  photoBytesLimit: number
  photoBusy: 'adding' | 'removing' | null
  /** The last thing that went wrong with a photo, shown beside the photo controls. */
  photoNote: string | null
  /** Parts of the latest version that can show a photo. */
  places: PhotoPlace[]
}

export const CONSENT_VERSION = '2026-12'
const STAGES: Record<string, string> = {
  queued: 'Waiting to start…', planning: 'Planning the change…', retry_wait: 'The model is busy. Trying again…',
  rendering: 'Building the page…', validating: 'Checking the page…', cancel_requested: 'Stopping…',
}

/** What the preview pane shows while a turn runs: nothing, a thin "thinking" strip over the current page, or the full build screen. */
export interface BuildView {
  mode: 'none' | 'thinking' | 'building'
  title: string
  /** Index of the step in progress, 0 to 3. */
  at: number
  steps: { label: string, state: 'done' | 'now' | 'next' }[]
}
const BUILD_STEPS = ['Reading your message', 'Writing the page', 'Building the page', 'Checking the page']
const BUILD_AT: Record<string, number> = { queued: 0, planning: 1, retry_wait: 1, rendering: 2, validating: 3 }

/**
 * A page that already exists stays on screen while the model is still deciding what the message needs, because a
 * question changes nothing. The build screen covers it only once a new page is really being made.
 */
export function buildView(stage: string | null, hasPreview: boolean): BuildView {
  const none: BuildView = { mode: 'none', title: '', at: 0, steps: [] }
  if (!stage) return none
  const at = BUILD_AT[stage]
  if (at === undefined || (hasPreview && at < 2)) return { ...none, mode: 'thinking', title: stageLabel(stage) }
  return {
    mode: 'building', at, title: hasPreview ? 'Rebuilding your page' : 'Building your website',
    steps: BUILD_STEPS.map((label, i) => ({ label, state: i < at ? 'done' : i === at ? 'now' : 'next' })),
  }
}

/** How a version came to be, in words for the preview bar. */
export function originLabel(origin: string): string {
  return origin === 'fixture' ? 'Test response' : origin === 'provider' ? 'AI draft' : origin === 'direct_edit' ? 'Direct edit' : origin === 'restore' ? 'Restored' : 'Draft'
}

/** The notice a user agrees to before a first project is created. It says where their words go in this mode. */
export function consentNotice(mode: 'fixture' | 'ai' | null, retention: string | null): string {
  const where = mode === 'ai'
    ? 'I agree that my messages and this draft are sent to Drift’s server and to its AI provider to build the site. Photos I add are stored on Drift’s server; the AI provider gets my description of each photo, never the photo.'
    : 'I agree that my messages and any photos I add are stored on Drift’s server to build this test draft. No AI is used.'
  return retention ? `${where} ${retention}` : where
}

export function stageLabel(stage: string | null): string {
  return (stage && STAGES[stage]) || 'Working…'
}

export interface ConversationOptions {
  client?: SiteClient
  sleep?: (ms: number) => Promise<void>
  newId?: () => string
  newKey?: () => string
}

export function createSiteConversation(options: ConversationOptions = {}) {
  const client = options.client ?? createSiteClient()
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const newId = options.newId ?? (() => 'c' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36))
  const newKey = options.newKey ?? randomKey
  const listeners = new Set<() => void>()
  let lineCount = 0
  let generation = 0 // bumps when a poll loop must stop caring about its job
  let startRun = 0 // bumps when a start() in flight must stop (unmount, or a second start)
  let resumed = false // the saved drafts have been read; until then no project may be created
  let agreed = false
  let unsettled: { signature: string, id: string, key: string } | null = null // a write whose outcome is unknown
  const thumbs = new Map<string, Promise<ArrayBuffer | null>>() // verified photo bytes by hash, for thumbnails
  let state: SiteState = {
    phase: 'checking', mode: null, statusLabel: 'Checking the website builder…', reasons: [], retention: null,
    projectId: null, head: null, headNumber: null, revision: 0, lines: [], jobId: null, stage: null, preview: null, pending: null, needsConsent: true, outline: [],
    photosAvailable: false, photos: [], photoLimit: 0, photoDescriptionLimit: 120, photoBytesLimit: 320 * 1024, photoBusy: null, photoNote: null, places: [],
  }

  function set(patch: Partial<SiteState>) {
    state = { ...state, ...patch }
    for (const l of listeners) l()
  }
  function line(role: Line['role'], text: string, extra: Partial<Line> = {}) {
    set({ lines: [...state.lines.slice(-79), { key: 'l' + ++lineCount, role, text, ...extra }] })
  }
  function failed(e: unknown) {
    const err = e instanceof SiteError ? e : new SiteError(0, 'unexpected', 'This change stopped before it finished. Your last saved version is unchanged, so you can send it again.')
    if (err.status === 401) {
      set({ phase: 'signed_out', jobId: null, stage: null })
      line('notice', err.message)
      return err
    }
    line('notice', err.message)
    return err
  }

  /** Safe to call again: a newer call, or dispose(), makes an older one stop at its next step. */
  async function start(): Promise<void> {
    const run = ++startRun
    const live = () => run === startRun
    generation++ // a poll loop left over from an earlier start stops here
    set({ phase: 'checking', jobId: null, stage: null })
    try {
      const caps = await client.capabilities()
      if (!live()) return
      if (!caps.enabled) {
        set({ phase: 'unavailable', reasons: caps.reasons, statusLabel: 'Website builder unavailable · Local examples still work' })
        return
      }
      const mode = caps.modes.includes('ai') ? 'ai' : caps.modes.includes('fixture') ? 'fixture' : null
      const ph = caps.photos
      set({ mode, statusLabel: caps.status, retention: caps.retention, photosAvailable: ph?.available === true, photoLimit: ph?.perProject ?? 0,
            photoDescriptionLimit: ph?.descriptionChars ?? 120, photoBytesLimit: Math.min(320 * 1024, Math.max(0, (ph?.maxBytes ?? 0) - 16 * 1024)) })
      await client.session()
      if (!live()) return
      try {
        await resume(live)
      } catch (e) {
        if (!live()) return
        if ((e as SiteError).status === 401) throw e
        // Sending stays possible, but the first write reads the drafts again before it creates anything.
        line('notice', 'Saved drafts could not be checked just now. Nothing is lost. They are checked again before your first message is sent.')
      }
      if (live() && state.phase === 'checking') set({ phase: 'idle' })
    } catch (e) {
      if (!live()) return
      const err = e as SiteError
      if (err.status === 401) set({ phase: 'signed_out', statusLabel: 'Sign in to use the website builder' })
      else set({ phase: 'unavailable', reasons: [err.code || 'unreachable'], statusLabel: 'Website builder unavailable · Local examples still work' })
    }
  }

  /**
   * After a reload: the most recently changed project of the signed-in user, its recent messages, its head and any
   * job that is still running. Nothing is kept in the browser; the server decides which projects this session may see.
   */
  async function resume(live: () => boolean = () => true): Promise<void> {
    const { projects } = await client.projects()
    if (!live()) return
    if (!projects.length) { resumed = true; return }
    const p = await client.project(projects[0].projectId)
    const numbers = new Map<string, number>()
    if (p.headVersion) {
      for (const v of (await client.versions(p.projectId)).versions) numbers.set(v.versionId, v.number)
    }
    if (!live()) return
    resumed = agreed = true
    const lines = (p.messages ?? []).map((m): Line => {
      const role: Line['role'] = m.actor === 'user' ? 'user' : m.actor === 'system' || m.kind === 'notice' || m.kind === 'failure' ? 'notice' : 'drift'
      const versionId = role === 'drift' ? m.versionId : null
      return { key: 'l' + ++lineCount, role, text: m.text, versionId, number: versionId ? numbers.get(versionId) ?? null : null }
    })
    set({ projectId: p.projectId, head: p.headVersion, headNumber: p.headNumber, revision: p.revision, pending: p.pendingClarification, lines, needsConsent: false })
    if (p.headVersion) await show(p.headVersion)
    await refreshPhotos()
    if (live() && p.activeJob) void follow(p.activeJob.jobId)
  }

  async function ensureProject(): Promise<string> {
    if (state.projectId) return state.projectId
    const p = await client.createProject(CONSENT_VERSION)
    set({ projectId: p.projectId, head: p.headVersion, revision: p.revision, needsConsent: false })
    return p.projectId
  }

  async function refreshHead(): Promise<void> {
    if (!state.projectId) return
    const p = await client.project(state.projectId)
    set({ head: p.headVersion, headNumber: p.headNumber, revision: p.revision, pending: p.pendingClarification })
    if (p.headVersion && p.headVersion !== state.preview?.versionId) await show(p.headVersion)
  }

  /** Load a version and its verified bytes. The current preview stays if anything fails. */
  async function show(versionId: string): Promise<boolean> {
    const projectId = state.projectId
    if (!projectId) return false
    try {
      const v = await client.version(projectId, versionId)
      const art = await client.artifact(projectId, versionId, v.artifact.sha256)
      // The heading list is for editing, and edits always apply to the latest version, so it only ever follows that one.
      set({ preview: { versionId, number: v.number, sha256: art.sha256, filename: v.artifact.filename, bytes: art.bytes, origin: v.origin },
            outline: versionId === state.head ? v.outline ?? state.outline : state.outline,
            places: versionId === state.head ? v.photoPlaces ?? [] : state.places })
      return true
    } catch (e) {
      failed(e)
      return false
    }
  }

  async function follow(jobId: string): Promise<void> {
    const mine = ++generation
    const projectId = state.projectId!
    let cursor = 0
    let misses = 0
    set({ phase: 'working', jobId, stage: 'queued' })
    while (mine === generation) {
      let s: JobStatus
      try {
        s = await client.job(projectId, jobId, cursor)
        misses = 0
      } catch (e) {
        const err = e as SiteError
        if (err.retryable && misses++ < 8) { await sleep(Math.min(8000, 750 * 2 ** misses)); continue }
        if (mine === generation) { set({ phase: 'idle', jobId: null, stage: null }); failed(err) }
        return
      }
      if (mine !== generation) return
      cursor = s.cursor
      const stage = s.events.at(-1)?.stage ?? state.stage
      set({ stage })
      if (s.terminal) {
        await settle(s)
        return
      }
      await sleep(s.retryAfterMs ?? 750)
    }
  }

  async function settle(s: JobStatus): Promise<void> {
    set({ head: s.headVersion, revision: s.revision })
    if (s.versionId) {
      const shown = await show(s.versionId)
      line('drift', s.reply || 'Done.', { versionId: shown ? s.versionId : null, number: state.preview?.versionId === s.versionId ? state.preview.number : null })
      if (s.verified === false) line('notice', 'The server could not confirm this version after saving it. If the preview is missing, reload before relying on it.')
    } else if (s.reply) {
      line(s.state === 'failed' || s.state === 'conflict' || s.state === 'cancelled' ? 'notice' : 'drift', s.reply)
    }
    if (state.projectId) {
      try {
        const p = await client.project(state.projectId)
        set({ pending: p.pendingClarification, headNumber: p.headNumber })
      } catch { /* the next action reports it */ }
    }
    await refreshPhotos() // which photos are on the page may have changed
    set({ phase: 'idle', jobId: null, stage: null })
  }

  /**
   * One message ID and one Idempotency-Key per logical write. If the outcome is unknown (no answer, or a server error) and the
   * user sends the same thing again, the same pair is reused, so a request that did arrive is answered again instead of run twice.
   */
  function identity(signature: string) {
    if (unsettled?.signature !== signature) unsettled = { signature, id: newId(), key: newKey() }
    return unsettled
  }
  function settled(err?: SiteError) {
    if (!err || !(err.status === 0 || err.status >= 500)) unsettled = null
  }

  /** The drafts could not be read at start. Read them before any write, so a new project never hides a saved one. */
  async function draftsChecked(): Promise<boolean> {
    if (resumed) return true
    set({ phase: 'working', stage: 'queued' })
    try {
      await resume()
    } catch (e) {
      set({ phase: 'idle', stage: null })
      failed(e)
      return false
    }
    if (state.phase === 'working' && !state.jobId) set({ phase: 'idle', stage: null })
    if (!state.projectId) return true
    line('notice', 'Your saved draft has loaded. Check it, then send your message again.')
    return false
  }

  /** Writes apply to the latest version. If an older one is on screen, show the latest and let the user decide again. */
  async function onLatest(): Promise<boolean> {
    if (!state.head || !state.preview || state.preview.versionId === state.head) return true
    const was = state.preview.number
    if (!(await show(state.head))) return false
    line('notice', `You were viewing version ${was}. Changes apply to the latest version, which is shown now. To continue from version ${was}, restore it first.`)
    return false
  }

  /** Returns true when the server accepted the message, so the composer may clear. */
  async function send(text: string, selectedNodeId: string | null = null): Promise<boolean> {
    if (state.phase !== 'idle') return false
    const problem = validateMessage(text)
    if (problem) { line('notice', problem); return false }
    if (!(await draftsChecked()) || !(await onLatest())) return false
    if (!state.projectId && !agreed) { line('notice', 'Agree to the notice above the message box before sending your first message.'); return false }
    const replyTo = state.pending?.messageId ?? null
    const message = text.trim()
    const turn = identity(JSON.stringify(['message', message, state.head, state.revision, replyTo, selectedNodeId]))
    set({ phase: 'working', stage: 'queued' })
    line('user', message)
    try {
      const projectId = await ensureProject()
      const accepted = await client.send(projectId, { clientMessageId: turn.id, message, baseVersion: state.head, expectedRevision: state.revision, replyTo, selectedNodeId }, turn.key)
      settled()
      void follow(accepted.jobId)
      return true
    } catch (e) {
      const err = e as SiteError
      settled(err)
      set({ phase: 'idle', stage: null })
      if (err.code === 'active_job' && typeof err.detail?.jobId === 'string') {
        line('notice', 'Drift is still working on an earlier request. Showing its progress.')
        void follow(err.detail.jobId)
        return false
      }
      failed(err)
      if (err.code === 'stale_base') await refreshHead().catch(failed)
      return false
    }
  }

  async function edit(node: string, field: string, text: string): Promise<boolean> {
    if (state.phase !== 'idle' || !state.projectId || !state.head) return false
    if (!(await onLatest())) return false
    const turn = identity(JSON.stringify(['edit', node, field, text, state.head, state.revision]))
    set({ phase: 'working', stage: 'queued' })
    line('user', `${field[0].toUpperCase()}${field.slice(1)}: ${text}`)
    try {
      const accepted = await client.literalEdit(state.projectId, { clientMessageId: turn.id, baseVersion: state.head, expectedRevision: state.revision, edit: { node, field, text } }, turn.key)
      settled()
      void follow(accepted.jobId)
      return true
    } catch (e) {
      settled(e as SiteError)
      set({ phase: 'idle', stage: null })
      const err = failed(e)
      if (err.code === 'stale_base') await refreshHead().catch(failed)
      return false
    }
  }

  async function stop(): Promise<void> {
    if (!state.projectId || !state.jobId) return
    try {
      const r = await client.cancel(state.projectId, state.jobId)
      if (r.result === 'already_committed') line('notice', 'That change had already been saved. Use Restore to go back.')
      // The poll loop sees the terminal state and reports it.
    } catch (e) {
      failed(e)
    }
  }

  async function restore(versionId: string): Promise<void> {
    if (state.phase !== 'idle' || !state.projectId || !state.head || versionId === state.head) return
    set({ phase: 'working', stage: 'rendering' })
    try {
      const r = await client.restore(state.projectId, versionId, state.head, state.revision)
      set({ head: r.headVersion, revision: r.revision })
      await show(r.headVersion)
      await refreshPhotos()
      line('drift', `Restored an earlier version as version ${state.preview?.number ?? r.revision}. Nothing was lost; the newer versions are still in history.`,
        { versionId: r.headVersion, number: state.preview?.number ?? null })
    } catch (e) {
      const err = failed(e)
      if (err.code === 'stale_base') await refreshHead().catch(failed)
    } finally {
      release()
    }
  }

  /** The draft's photos as the server lists them. A failure here never interrupts the conversation. */
  async function refreshPhotos(): Promise<void> {
    const projectId = state.projectId
    if (!projectId || !state.photosAvailable) return
    try {
      const listed = await client.photos(projectId)
      if (state.projectId === projectId) set({ photos: listed.photos, photoLimit: listed.limit })
    } catch (e) {
      if ((e as SiteError).code === 'photos_unavailable') set({ photosAvailable: false, photos: [] })
    }
  }

  /**
   * Add a picture the browser has already made into a small JPEG. Returns true when it is stored.
   * The first photo of a new draft creates the draft, so it needs the same agreement as a first message.
   */
  async function addPhoto(jpeg: Uint8Array, description: string): Promise<boolean> {
    if (state.phase !== 'idle' || state.photoBusy || !state.photosAvailable) return false
    const words = description.trim().replace(/\s+/g, ' ')
    const stop = (photoNote: string) => { set({ photoNote }); return false }
    if (!words) return stop('Say what the photo shows. People who cannot see it will hear these words.')
    if (words.length > state.photoDescriptionLimit) return stop(`Descriptions can be up to ${state.photoDescriptionLimit} characters.`)
    if (jpeg.length > state.photoBytesLimit) return stop('That picture is too large to add.')
    if (state.photos.length >= state.photoLimit && state.photoLimit > 0) return stop(`A draft can hold ${state.photoLimit} photos. Remove one first.`)
    if (!(await draftsChecked())) return false
    if (!state.projectId && !agreed) return stop('Agree to the notice above the message box before adding a photo.')
    set({ photoBusy: 'adding', photoNote: null })
    try {
      const projectId = await ensureProject()
      await client.addPhoto(projectId, words, jpeg)
      await refreshPhotos()
      return true
    } catch (e) {
      const err = e as SiteError
      if (err.status === 401) failed(err)
      if (err.code === 'photo_duplicate') await refreshPhotos()
      set({ photoNote: err instanceof SiteError ? err.message : 'That photo could not be added. Nothing changed.' })
      return false
    } finally {
      set({ photoBusy: null })
    }
  }

  /** Take a photo out of the draft. The server refuses while the latest version still shows it. */
  async function removePhoto(photo: string): Promise<boolean> {
    if (state.phase !== 'idle' || state.photoBusy || !state.projectId) return false
    set({ photoBusy: 'removing', photoNote: null })
    try {
      const gone = await client.removePhoto(state.projectId, photo)
      await refreshPhotos()
      if (gone.keptInEarlierVersions) set({ photoNote: 'Removed. Earlier versions that showed it still do, until this draft is deleted.' })
      return true
    } catch (e) {
      const err = e as SiteError
      if (err.status === 401) failed(err)
      await refreshPhotos()
      set({ photoNote: err instanceof SiteError ? err.message : 'That photo could not be removed. Nothing changed.' })
      return false
    } finally {
      set({ photoBusy: null })
    }
  }

  /** Put a photo on a part of the latest page, or take one off with 'none'. No model is involved. */
  async function placePhoto(node: string, photo: string): Promise<boolean> {
    if (state.phase !== 'idle' || !state.projectId || !state.head) return false
    if (!(await onLatest())) return false
    const place = state.places.find(p => p.node === node)
    const chosen = state.photos.find(p => p.photoId === photo)
    if (!place || (photo !== 'none' && !chosen)) return false
    const turn = identity(JSON.stringify(['place', node, photo, state.head, state.revision]))
    set({ phase: 'working', stage: 'queued', photoNote: null })
    line('user', chosen ? `Photo “${chosen.description}” for: ${place.label}` : `Take the photo off: ${place.label}`)
    try {
      const accepted = await client.placePhoto(state.projectId, { clientMessageId: turn.id, baseVersion: state.head, expectedRevision: state.revision, place: { node, photo } }, turn.key)
      settled()
      void follow(accepted.jobId)
      return true
    } catch (e) {
      settled(e as SiteError)
      set({ phase: 'idle', stage: null })
      const err = failed(e)
      if (err.code === 'stale_base') await refreshHead().catch(failed)
      return false
    }
  }

  /** Verified bytes of one of the draft's photos, for a thumbnail. Null when it cannot be read or verified. */
  function photoBytes(photo: string): Promise<ArrayBuffer | null> {
    const item = state.photos.find(p => p.photoId === photo)
    const projectId = state.projectId
    if (!item || !projectId) return Promise.resolve(null)
    let known = thumbs.get(item.sha256)
    if (!known) {
      known = client.photoBytes(projectId, photo, item.sha256).catch(() => { thumbs.delete(item.sha256); return null })
      thumbs.set(item.sha256, known)
    }
    return known
  }

  /** A write that did not hand over to a poll loop has finished: the composer is usable again. */
  function release(): void {
    if (state.phase === 'working') set({ phase: 'idle', stage: null })
  }

  /** Delete the draft on screen. Only ever called from the user's own confirmed action. Returns true when it is gone. */
  async function remove(): Promise<boolean> {
    if (state.phase !== 'idle' || !state.projectId) return false
    set({ phase: 'working', stage: 'queued' })
    try {
      const gone = await client.deleteProject(state.projectId, state.revision)
      reset()
      line('notice', `That draft was deleted and can no longer be opened. It is erased from the server by ${gone.purgeAfter.slice(0, 10)}.`)
      return true
    } catch (e) {
      const err = failed(e)
      if (err.code === 'stale_base') await refreshHead().catch(failed)
      return false
    } finally {
      release()
    }
  }

  function reset(): void {
    generation++
    unsettled = null
    agreed = false
    thumbs.clear()
    set({ photos: [], places: [], photoBusy: null, photoNote: null, projectId: null, head: null, headNumber: null, revision: 0, lines: [], jobId: null, stage: null, preview: null, pending: null, outline: [],
          needsConsent: true, phase: state.phase === 'working' ? 'idle' : state.phase })
  }

  /** The user's answer to the notice shown before a first project is created. */
  function agree(value = true): void {
    agreed = value
  }

  /** Stop polling and abandon any start() in flight. start() may be called again afterwards. */
  function dispose(): void {
    startRun++
    generation++
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    start, send, edit, stop, restore, show, remove, reset, agree, dispose,
    addPhoto, removePhoto, placePhoto, photoBytes, refreshPhotos, clearPhotoNote: () => { if (state.photoNote) set({ photoNote: null }) },
  }
}

export type SiteConversation = ReturnType<typeof createSiteConversation>
