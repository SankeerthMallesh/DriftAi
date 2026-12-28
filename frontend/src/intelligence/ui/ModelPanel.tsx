import { Cpu, Download, HardDrive, Loader2, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { downloadBytes, formatBytes } from '../modelRegistry.ts'
import type { LocalAi } from './useLocalAi.ts'

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 text-sm transition-colors disabled:opacity-50'
export const primary = `${btn} border-transparent bg-cta text-cta-ink hover:opacity-90`
export const secondary = `${btn} border-line bg-surface-1 text-ink hover:bg-surface-2`

/** Status chip shown in the studio header. */
export function StatusChip({ ai }: { ai: LocalAi }) {
  const s = ai.status
  const [label, tone] =
    s.state === 'ready' ? ['Local AI ready', 'border-good/30 bg-good-bg text-good']
    : s.state === 'generating' ? ['Generating on this device', 'border-good/30 bg-good-bg text-good']
    : s.state === 'downloading' ? [`Downloading ${Math.round(s.fraction * 100)}%`, 'border-warn/30 bg-warn-bg text-warn']
    : s.state === 'probing' ? ['Checking this device…', 'border-line bg-surface-1 text-soft']
    : s.state === 'error' ? ['Local AI unavailable', 'border-bad/30 bg-bad-bg text-bad']
    : ai.supported === false ? ['No local AI on this device', 'border-line bg-surface-1 text-soft']
    : ['Local AI off', 'border-line bg-surface-1 text-soft']
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium ${tone}`}><Cpu size={13} aria-hidden />{label}</span>
}

// One download per tab (the on-device provider is shared), and it keeps going when this panel is
// closed. The stop control lives here so a reopened panel can still cancel it.
const ctrl: { current: AbortController | null } = { current: null }

/** Opt-in, honest download card and controls. Nothing downloads until the user presses Start. */
export default function ModelPanel({ ai, compact = false }: { ai: LocalAi; compact?: boolean }) {
  const [estimate, setEstimate] = useState<{ quota?: number; usage?: number } | null>(null)
  const [announce, setAnnounce] = useState('')
  const lastAnnounced = useRef(-1)

  useEffect(() => {
    // In restricted frames even reading navigator.storage can throw synchronously.
    let active = true
    async function inspectStorage() {
      try {
        const info = await navigator.storage?.estimate?.()
        if (active) setEstimate(info ?? null)
      } catch {
        if (active) setEstimate(null)
      }
    }
    void inspectStorage()
    return () => { active = false }
  }, [ai.status.state])

  // Screen readers hear stage changes and every 10%, never every progress tick.
  useEffect(() => {
    const s = ai.status
    if (s.state === 'downloading') {
      const step = Math.floor(s.fraction * 10)
      if (step !== lastAnnounced.current) {
        lastAnnounced.current = step
        setAnnounce(`Model download ${step * 10} percent`)
      }
    } else if (s.state === 'ready') setAnnounce('Local AI is ready')
    else if (s.state === 'error') setAnnounce(`Local AI error: ${s.message}`)
  }, [ai.status])

  const start = async () => {
    ctrl.current = new AbortController()
    try {
      await ai.start(ctrl.current.signal)
    } catch {
      /* status already shows the typed error */
    }
  }

  const s = ai.status
  const free = estimate?.quota !== undefined && estimate.usage !== undefined ? estimate.quota - estimate.usage : null
  const size = ai.model ? downloadBytes(ai.model) : null

  return (
    <section aria-label="Local AI model" className={`rounded-2xl border border-line bg-surface-1 ${compact ? 'p-3' : 'p-4'}`}>
      <p className="sr-only" aria-live="polite">{announce}</p>
      {ai.supported === null && s.state !== 'probing' && (
        <div className="space-y-3">
          <p className="text-sm text-soft">Drift’s AI runs on this device. Nothing is downloaded until you choose to. First, check whether this browser can run it.</p>
          <button type="button" className={secondary} onClick={() => void ai.runProbe()} disabled={ai.probing}>
            {ai.probing ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Cpu size={15} aria-hidden />} Check this device
          </button>
        </div>
      )}
      {s.state === 'probing' && <p className="text-sm text-soft">Checking WebGPU in a background worker…</p>}

      {ai.supported === false && (
        <div className="space-y-2">
          <p className="font-medium">This device can’t run the local model.</p>
          <p className="text-sm text-soft">{ai.probe?.reason ?? 'WebGPU is not available here.'}</p>
          <p className="text-sm text-soft">You can keep using Drift without a model. To try local AI, use a browser and GPU with WebGPU support. This check does not send your messages to a cloud service.</p>
        </div>
      )}

      {ai.supported && ai.model && s.state !== 'ready' && s.state !== 'generating' && s.state !== 'downloading' && (
        <div className="space-y-3">
          <div>
            <p className="font-medium">{ai.model.label}</p>
            <p className="text-sm text-soft">
              {ai.cached ? 'Already downloaded on this device.' : `Download: about ${formatBytes(size)} once, then cached in this browser.`} Needs roughly {Math.round(ai.model.vramMB)} MB of GPU memory.
              {free !== null && size !== null && !ai.cached && ` Free browser storage: ${formatBytes(free)}.`}
            </p>
            <p className="mt-1 text-xs text-faint">Model files come from public Hugging Face and GitHub pages, pinned to exact versions. Your prompts never leave this device. Avoid mobile data for the first download.</p>
          </div>
          {ai.choices.length > 1 && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm text-soft">Choose how powerful</legend>
              {ai.choices.map(m => (
                <label key={m.id} className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${m.id === ai.model?.id ? 'border-rail bg-surface-2' : 'border-line'}`}>
                  <input type="radio" name="drift-model" className="mt-1 size-4" checked={m.id === ai.model?.id} onChange={() => ai.chooseModel(m.id)} />
                  <span className="min-w-0 text-sm">
                    <span className="font-medium">{m.label}</span>
                    {m.tier === ai.recommended && <span className="ml-1.5 rounded-full border border-good/40 px-1.5 py-px text-[11px] text-good">Recommended for this device</span>}
                    <span className="block text-soft">{m.blurb} {formatBytes(downloadBytes(m))} download · about {(m.vramMB / 1024).toFixed(1)} GB GPU memory.</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <button type="button" className={primary} onClick={() => void start()}>
            <Download size={15} aria-hidden /> {ai.cached ? 'Start local AI' : `Download and start (${formatBytes(size)})`}
          </button>
          {s.state === 'error' && <p role="alert" className="text-sm text-bad">{s.message}</p>}
          {ai.smaller && (
            <button type="button" className={secondary} onClick={() => ai.chooseModel(ai.smaller!.id)}>
              That model didn’t fit this device. Switch to {ai.smaller.label} ({formatBytes(downloadBytes(ai.smaller))})
            </button>
          )}
        </div>
      )}
      {ai.supported && !ai.model && <p className="text-sm text-soft">No reviewed model fits this GPU.</p>}

      {s.state === 'downloading' && (
        <div className="space-y-2">
          <p className="text-sm">{s.text.slice(0, 120)}</p>
          <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Model download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.fraction * 100)}>
            <div className="h-full bg-good transition-[width] motion-reduce:transition-none" style={{ width: `${Math.round(s.fraction * 100)}%` }} />
          </div>
          <button type="button" className={secondary} onClick={() => ctrl.current?.abort()}><Square size={14} aria-hidden /> Cancel download</button>
        </div>
      )}

      {(s.state === 'ready' || s.state === 'generating') && !compact && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm text-soft">On-device AI is loaded ({ai.model?.label}). Prompts stay on this device.</p>
          <button type="button" className={secondary} onClick={() => void ai.unload()} disabled={s.state === 'generating'}><HardDrive size={14} aria-hidden /> Unload</button>
        </div>
      )}
      {ai.cached && !compact && s.state !== 'downloading' && (
        <button type="button" className={`${secondary} mt-2`} onClick={() => void ai.clearCache()} disabled={s.state === 'generating'}><Trash2 size={14} aria-hidden /> Remove downloaded model</button>
      )}
    </section>
  )
}
