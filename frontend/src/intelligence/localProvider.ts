/**
 * Local WebLLM provider: one dedicated worker, one model, one active run per tab, with a cross-tab
 * lease where the browser supports Web Locks. Real streaming, real interrupt, measurable deadlines.
 *
 * WebLLM is injected (see `defaultLocalDeps`) so lifecycle logic can be tested with a mock engine
 * without pretending the mock is inference. Provenance is always stamped here, never by the model.
 */
import {
  DEADLINES,
  IntelligenceError,
  type FailureCode,
  type IntelligenceProvider,
  type PrepareOptions,
  type RunEvent,
  type RunRequest,
} from './contracts.ts'
import { upperBoundPromptTokens } from './context.ts'
import { buildAppConfig, downloadBytes, getModel, isOfferable, type ReviewedModel } from './modelRegistry.ts'

export interface ChunkLike {
  choices: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>
}
export interface EngineLike {
  chat: { completions: { create(req: Record<string, unknown>): Promise<AsyncIterable<ChunkLike>> } }
  interruptGenerate(): void | Promise<void>
  unload(): Promise<void>
}
export interface WorkerLike {
  postMessage(msg: unknown): void
  addEventListener(type: 'message' | 'error', fn: (ev: { data?: unknown; message?: string }) => void): void
  removeEventListener(type: 'message' | 'error', fn: (ev: { data?: unknown; message?: string }) => void): void
  terminate(): void
}
export interface ProbeResult {
  secureContext: boolean
  webgpu: boolean
  adapter: boolean
  features: string[]
  maxBufferSize: number | null
  maxStorageBufferBindingSize: number | null
  isFallbackAdapter?: boolean
  vendor?: string
  architecture?: string
  reason?: string
}
export type Lease = { release(): void }

export interface LocalProviderDeps {
  createWorker(): WorkerLike
  createEngine(worker: WorkerLike, webllmId: string, init: { appConfig: unknown; onProgress: (text: string, fraction: number) => void }): Promise<EngineLike>
  /** Cross-tab lease. Resolves null when another tab holds it. */
  acquireLease(name: string): Promise<Lease | null>
  storageEstimate?(): Promise<{ quota?: number; usage?: number } | undefined>
  isOnline?(): boolean
  probeTimeoutMs?: number
}

export type ProviderStatus =
  | { state: 'idle' }
  | { state: 'probing' }
  | { state: 'downloading'; text: string; fraction: number }
  | { state: 'ready'; modelId: string }
  | { state: 'generating'; modelId: string; runId: string }
  | { state: 'error'; code: FailureCode; message: string }

const utf8 = new TextEncoder()

/** Remove any <think>…</think> block a reasoning model emits despite thinking being off. */
export function stripThinking(text: string): string {
  return text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '').replace(/^\s*<think>[\s\S]*$/i, '')
}

/** The engine's own words, without file addresses or the model's name: people read these. */
const plain = (msg: string) => msg.replace(/https?:\/\/([^/\s]+)\S*/g, '$1').replace(/\S*(?:qwen|-MLC\b)\S*/gi, 'the model')

export function mapEngineError(e: unknown, online = true): IntelligenceError {
  if (e instanceof IntelligenceError) return e
  const name = e instanceof Error ? e.name : ''
  const msg = e instanceof Error ? e.message : String(e)
  const text = `${name} ${msg}`
  if (!online) return new IntelligenceError('offline', 'You appear to be offline.', true)
  if (/DeviceLost|device (was )?lost|GPUDevice.*lost/i.test(text)) return new IntelligenceError('gpu_lost', 'The GPU device was lost. Reload the model to continue.', true)
  if (/ShaderF16|FeatureSupport|WebGPUNot(Available|Found)|requestAdapter|No adapter/i.test(text)) return new IntelligenceError('unsupported_device', `This device cannot run the model: ${plain(msg)}`)
  if (/Integrity/i.test(text)) return new IntelligenceError('download_failed', 'A downloaded model file failed its integrity check, so it was not used.', true)
  if (/QuotaExceeded|quota|storage/i.test(text)) return new IntelligenceError('storage_full', 'Browser storage is full. Free space or clear cached models.', false)
  if (/out of memory|OOM|allocation failed|exceeds the limit|buffer size/i.test(text)) return new IntelligenceError('capacity', 'The model does not fit in this device\'s GPU memory.', false)
  if (/context window|ContextWindow|exceed(s|ed)? .*context|prompt tokens/i.test(text)) return new IntelligenceError('capacity', 'The request is too long for the model\'s context window. Narrow it down.', false)
  if (/Failed to fetch|NetworkError|Network response|fetch|ERR_/i.test(text)) return new IntelligenceError('download_failed', 'The download stopped before it finished. Check your connection and try again.', true)
  if (/blocked a request/i.test(text)) return new IntelligenceError('blocked', plain(msg))
  return new IntelligenceError('invalid_output', `Model error: ${plain(msg).slice(0, 200)}`, true)
}

export class LocalProvider implements IntelligenceProvider {
  readonly origin = 'local_ai' as const
  private deps: LocalProviderDeps
  private worker: WorkerLike | null = null
  private engine: EngineLike | null = null
  private readyModel: ReviewedModel | null = null
  /** Set after the grammar engine fails once: its WebAssembly module aborts and stays unusable
   *  for this engine, so later JSON requests run without a grammar until the model is reloaded. */
  private grammarBroken = false
  private generation = 0
  private running = false
  private prepareChain: Promise<void> = Promise.resolve()
  private listeners = new Set<(s: ProviderStatus) => void>()
  private _status: ProviderStatus = { state: 'idle' }
  lastProbe: ProbeResult | null = null

  constructor(deps: LocalProviderDeps) {
    this.deps = deps
  }

  get status(): ProviderStatus {
    return this._status
  }
  get readyModelId(): string | null {
    return this.readyModel?.id ?? null
  }
  subscribe(fn: (s: ProviderStatus) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private set(s: ProviderStatus) {
    this._status = s
    for (const fn of this.listeners) fn(s)
  }

  /** Probe WebGPU inside a fresh worker without loading any model. */
  async probe(): Promise<ProbeResult> {
    this.set({ state: 'probing' })
    const w = this.worker ?? this.deps.createWorker()
    this.worker = w
    try {
      const result = await probeWorker(w, this.deps.probeTimeoutMs ?? 10_000)
      this.lastProbe = result
      this.set(this.readyModel ? { state: 'ready', modelId: this.readyModel.id } : { state: 'idle' })
      return result
    } catch (e) {
      const err = new IntelligenceError('unsupported_device', e instanceof Error ? e.message : 'Probe failed')
      this.set({ state: 'error', code: err.code, message: err.message })
      throw err
    }
  }

  prepare(modelId: string, signal: AbortSignal, options: PrepareOptions = {}): Promise<void> {
    // Serialise model swaps: never load two large models at once.
    const run = this.prepareChain.then(() => this.doPrepare(modelId, signal, options))
    this.prepareChain = run.catch(() => undefined)
    return run
  }

  private async doPrepare(modelId: string, signal: AbortSignal, options: PrepareOptions): Promise<void> {
    const model = getModel(modelId)
    if (!model || !isOfferable(model)) throw new IntelligenceError('blocked', `Model ${modelId} is not in the reviewed registry.`)
    if (this.readyModel?.id === modelId && this.engine) return
    if (signal.aborted) throw new IntelligenceError('canceled', 'Canceled before download started.')
    if (this.engine) await this.unloadEngine()

    const probe = this.lastProbe ?? (await this.probe())
    if (!probe.adapter) {
      const err = new IntelligenceError('unsupported_device', probe.reason ?? 'No WebGPU adapter is available.')
      this.set({ state: 'error', code: err.code, message: err.message })
      throw err
    }
    const missing = model.requiredFeatures.filter(f => !probe.features.includes(f))
    if (missing.length) {
      const err = new IntelligenceError('unsupported_device', `This GPU lacks ${missing.join(', ')}; choose the model built for GPUs without it.`)
      this.set({ state: 'error', code: err.code, message: err.message })
      throw err
    }
    const need = downloadBytes(model)
    const est = await this.deps.storageEstimate?.().catch(() => undefined)
    if (need !== null && est?.quota !== undefined && est.usage !== undefined && est.quota - est.usage < need) {
      const err = new IntelligenceError('storage_full', 'Not enough browser storage for this model. Free space or choose a smaller model.')
      this.set({ state: 'error', code: err.code, message: err.message })
      throw err
    }

    const worker = this.worker ?? this.deps.createWorker()
    this.worker = worker
    this.set({ state: 'downloading', text: 'Starting download', fraction: 0 })
    let stop: (reason: 'cancel' | 'deadline') => void = () => undefined
    const stopped = new Promise<'cancel' | 'deadline'>(resolve => (stop = resolve))
    const onAbort = () => stop('cancel')
    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => stop('deadline'), options.downloadTimeoutMs ?? DEADLINES.downloadMs)
    try {
      const enginePromise = this.deps.createEngine(worker, model.webllmId, {
        appConfig: buildAppConfig([model]),
        onProgress: (text, fraction) => {
          this.set({ state: 'downloading', text, fraction })
          options.onProgress?.(text, fraction)
        },
      })
      const winner = await Promise.race([enginePromise.then(e => ({ engine: e })), stopped.then(reason => ({ reason }))])
      if ('reason' in winner) {
        // There is no partial-download cancel API; terminating the worker stops every fetch.
        enginePromise.catch(() => undefined)
        this.terminateWorker()
        const err = winner.reason === 'cancel'
          ? new IntelligenceError('canceled', 'Download canceled. Files already finished stay cached.', true)
          : new IntelligenceError('deadline', 'The download or start-up took too long.', true)
        this.set({ state: 'error', code: err.code, message: err.message })
        throw err
      }
      this.engine = winner.engine
      this.grammarBroken = false
      this.readyModel = model
      this.set({ state: 'ready', modelId: model.id })
    } catch (e) {
      const err = mapEngineError(e, this.deps.isOnline?.() ?? true)
      if (this._status.state !== 'error') this.set({ state: 'error', code: err.code, message: err.message })
      if (err.code === 'gpu_lost' || err.code === 'download_failed') this.terminateWorker()
      throw err
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
  }

  async *generate(request: RunRequest, signal: AbortSignal): AsyncGenerator<RunEvent> {
    const model = this.readyModel
    const engine = this.engine
    if (!model || !engine || model.id !== request.modelId) {
      yield { kind: 'error', code: 'not_configured', retryable: true, detail: 'The selected local model is not loaded.' }
      return
    }
    if (request.maxOutputTokens <= 0 || request.maxOutputTokens > model.contextWindow / 2) {
      yield { kind: 'error', code: 'capacity', retryable: false, detail: 'Output budget out of range.' }
      return
    }
    const promptBound = upperBoundPromptTokens(request.messages)
    if (promptBound + request.maxOutputTokens > model.contextWindow) {
      yield { kind: 'error', code: 'capacity', retryable: false, detail: 'This request is too long for the local model. Narrow it to one section or a shorter brief.' }
      return
    }
    if (signal.aborted) {
      yield { kind: 'error', code: 'canceled', retryable: true }
      return
    }
    if (this.running) {
      yield { kind: 'error', code: 'capacity', retryable: true, detail: 'Another request is still running in this tab.' }
      return
    }
    const lease = await this.deps.acquireLease('drift-intelligence-inference')
    if (!lease) {
      yield { kind: 'error', code: 'capacity', retryable: true, detail: 'Drift AI is busy in another tab. Finish or stop it there first.' }
      return
    }
    this.running = true
    const gen = ++this.generation
    this.set({ state: 'generating', modelId: model.id, runId: request.runId })
    let stop: (reason: 'cancel' | 'deadline') => void = () => undefined
    const stopped = new Promise<'cancel' | 'deadline'>(resolve => (stop = resolve))
    const onAbort = () => stop('cancel')
    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => stop('deadline'), request.deadlineMs)
    let iterator: AsyncIterator<ChunkLike> | null = null
    try {
      const body = (schema: boolean) => ({
        messages: request.messages.map(m => ({ role: m.role, content: m.content })),
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: request.maxOutputTokens,
        temperature: request.temperature ?? 0.4,
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
        // Grammar-constrained decoding only with a schema string: WebLLM 0.2.89 compiles every
        // json_object request as a JSON Schema and fails without one ("Cannot pass non-string to
        // std::string", seen on a real GPU). Without a grammar the prompt still asks for JSON only,
        // and the reply goes through the same intake and validation.
        ...(schema && request.jsonMode && request.jsonSchema ? { response_format: { type: 'json_object', schema: grammarSchema(request.jsonSchema) } } : {}),
        // Qwen3-family models "think" first by default; that burns the 4k context and time.
        ...(model.thinking ? { extra_body: { enable_thinking: false } } : {}),
      })
      // If the grammar engine fails, retry once without a grammar (same local model). The failure can
      // come when the request is created or, with streaming, on the first chunk (xgrammar builds its
      // matcher during prefill), so both places fall back, once. After a failure xgrammar's module
      // has aborted, so even a tiny schema would fail: the retry sends no response_format at all.
      let schemaOn = !!(request.jsonMode && request.jsonSchema) && !this.grammarBroken
      const grammarFailed = (err: unknown) => schemaOn && /grammar|schema|xgrammar|json_schema|std::string/i.test(String(err instanceof Error ? `${err.name} ${err.message}` : err))
      const create = () => engine.chat.completions.create(body(schemaOn)).catch(err => {
        if (grammarFailed(err)) {
          schemaOn = false
          this.grammarBroken = true
          return engine.chat.completions.create(body(false))
        }
        throw err
      })
      const stream = await Promise.race([create(), stopped])
      if (stream === 'cancel' || stream === 'deadline') {
        await this.interruptOrReset(null)
        yield { kind: 'error', code: stream === 'cancel' ? 'canceled' : 'deadline', retryable: true }
        return
      }
      iterator = stream[Symbol.asyncIterator]()
      let text = ''
      let bytes = 0
      let finish = ''
      for (;;) {
        let next: IteratorResult<ChunkLike> | 'cancel' | 'deadline'
        try {
          next = await Promise.race([iterator.next(), stopped])
        } catch (err) {
          if (!text && grammarFailed(err)) {
            schemaOn = false
            this.grammarBroken = true
            const plain = await Promise.race([engine.chat.completions.create(body(false)), stopped])
            if (plain === 'cancel' || plain === 'deadline') {
              await this.interruptOrReset(null)
              yield { kind: 'error', code: plain === 'cancel' ? 'canceled' : 'deadline', retryable: true }
              return
            }
            iterator = plain[Symbol.asyncIterator]()
            continue
          }
          throw err
        }
        if (next === 'cancel' || next === 'deadline') {
          await this.interruptOrReset(iterator)
          yield { kind: 'error', code: next === 'cancel' ? 'canceled' : 'deadline', retryable: true }
          return
        }
        if (gen !== this.generation) return // superseded: suppress late output
        if (next.done) break
        for (const choice of next.value.choices ?? []) {
          const piece = choice.delta?.content ?? ''
          if (piece) {
            text += piece
            bytes += utf8.encode(piece).length
            if (bytes > 64 * 1024) {
              await this.interruptOrReset(iterator)
              yield { kind: 'error', code: 'invalid_output', retryable: false, detail: 'Output exceeded 64 KiB.' }
              return
            }
            yield { kind: 'delta', text: piece }
          }
          if (choice.finish_reason) finish = choice.finish_reason
        }
      }
      yield { kind: 'complete', text: stripThinking(text), finishReason: finish || 'unknown', modelId: model.id, origin: 'local_ai' }
    } catch (e) {
      const err = mapEngineError(e, this.deps.isOnline?.() ?? true)
      if (err.code === 'gpu_lost') this.hardReset()
      yield { kind: 'error', code: err.code, retryable: err.retryable, detail: err.message }
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      this.running = false
      lease.release()
      if (this.engine && this.readyModel) this.set({ state: 'ready', modelId: this.readyModel.id })
    }
  }

  /** Real interrupt; if the engine does not stop within the grace period, recreate the worker. */
  private async interruptOrReset(iterator: AsyncIterator<ChunkLike> | null) {
    this.generation++
    const engine = this.engine
    if (!engine) return
    try {
      await engine.interruptGenerate()
    } catch {
      /* fall through to the drain check */
    }
    if (!iterator) return
    const drained = (async () => {
      for (;;) {
        const r = await iterator.next()
        if (r.done) return true
      }
    })().catch(() => true)
    const ok = await Promise.race([drained, new Promise<boolean>(r => setTimeout(() => r(false), DEADLINES.cancelGraceMs))])
    if (!ok) this.hardReset()
  }

  private hardReset() {
    this.terminateWorker()
    this.engine = null
    this.readyModel = null
    this.set({ state: 'idle' })
  }

  private terminateWorker() {
    this.worker?.terminate()
    this.worker = null
    this.lastProbe = null
  }

  private async unloadEngine() {
    try {
      await this.engine?.unload()
    } catch {
      /* worker is terminated below anyway */
    }
    this.engine = null
    this.readyModel = null
  }

  /** Cancel any active run (late chunks are suppressed by the generation counter). */
  async cancelActive(): Promise<void> {
    this.generation++
    try {
      await this.engine?.interruptGenerate()
    } catch {
      /* ignore */
    }
  }

  async dispose(): Promise<void> {
    await this.unloadEngine()
    this.terminateWorker()
    this.set({ state: 'idle' })
  }
}

export function probeWorker(worker: WorkerLike, timeoutMs: number): Promise<ProbeResult> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', onMessage)
      reject(new Error('The model worker did not answer the WebGPU probe.'))
    }, timeoutMs)
    const onMessage = (ev: { data?: unknown }) => {
      const data = ev.data as { driftProbeResult?: ProbeResult } | undefined
      if (data && data.driftProbeResult) {
        clearTimeout(timer)
        worker.removeEventListener('message', onMessage)
        resolve(data.driftProbeResult)
      }
    }
    worker.addEventListener('message', onMessage)
    worker.postMessage({ driftProbe: true })
  })
}

/** In-tab mutex plus Web Locks for cross-tab exclusivity where supported. */
export function createLeaseManager(): { acquire(name: string): Promise<Lease | null>; crossTab: boolean } {
  const held = new Set<string>()
  let locks: LockManager | undefined
  try { locks = globalThis.navigator?.locks }
  catch {
    // Do not start inference without cross-tab protection when access is denied.
    return { crossTab: false, acquire: async () => { throw new IntelligenceError('unsupported_device', 'This browser blocks model locks. You can keep editing by hand.') } }
  }
  return {
    crossTab: !!locks,
    async acquire(name: string): Promise<Lease | null> {
      if (held.has(name)) return null
      if (!locks) {
        held.add(name)
        return { release: () => held.delete(name) }
      }
      let release!: () => void
      const holding = new Promise<void>(r => (release = r))
      const granted = await new Promise<boolean>(resolve => {
        locks
          .request(name, { ifAvailable: true }, async lock => {
            if (!lock) {
              resolve(false)
              return
            }
            resolve(true)
            await holding
          })
          .catch(() => resolve(false))
      })
      if (!granted) return null
      held.add(name)
      return {
        release: () => {
          held.delete(name)
          release()
        },
      }
    },
  }
}

/** The schema xgrammar compiles. String length caps are left out: each maxLength becomes a
 *  counted repetition rule, and with the designed-site schema (eyebrows, tags, units, photo
 *  descriptions) the grammar became so heavy that the light model produced no token in 120 s on a
 *  real GPU (2026-12-20). Without them it compiles about 40x faster. Lengths are still enforced:
 *  the reply goes through the same document checks, which reject anything too long. */
const grammarCache = new Map<string, string>()
export function grammarSchema(schema: string): string {
  let out = grammarCache.get(schema)
  if (out === undefined) {
    out = JSON.stringify(JSON.parse(schema), (k, v) => (k === 'maxLength' ? undefined : v))
    if (grammarCache.size > 8) grammarCache.clear()
    grammarCache.set(schema, out)
  }
  return out
}

/** Real WebLLM wiring. Loaded lazily so the main bundle never contains the runtime. */
export function defaultLocalDeps(): LocalProviderDeps {
  const leases = createLeaseManager()
  return {
    createWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
    async createEngine(worker, webllmId, init) {
      const webllm = await import('@mlc-ai/web-llm')
      const engine = await webllm.CreateWebWorkerMLCEngine(worker, webllmId, {
        appConfig: init.appConfig as never,
        initProgressCallback: (r: { text: string; progress: number }) => init.onProgress(r.text, r.progress),
      })
      return engine as unknown as EngineLike
    },
    acquireLease: name => leases.acquire(name),
    storageEstimate: async () => navigator.storage?.estimate?.(),
    isOnline: () => navigator.onLine,
  }
}

/** Cache controls use WebLLM's documented cache helpers with the same reviewed AppConfig. */
export async function modelCacheState(modelId: string): Promise<boolean> {
  const m = getModel(modelId)
  if (!m || !isOfferable(m)) return false
  const webllm = await import('@mlc-ai/web-llm')
  return webllm.hasModelInCache(m.webllmId, buildAppConfig([m]) as never)
}
export async function clearModelCache(modelId: string): Promise<void> {
  const m = getModel(modelId)
  if (!m || !isOfferable(m)) return
  const webllm = await import('@mlc-ai/web-llm')
  await webllm.deleteModelAllInfoInCache(m.webllmId, buildAppConfig([m]) as never)
}
