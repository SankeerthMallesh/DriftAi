import { ArrowLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PLUGINS, runPlugin, type Plugin } from './plugins.ts'

export default function PluginDialog({ onUse, onClose }: { onUse: (text: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [plugin, setPlugin] = useState<Plugin | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [tried, setTried] = useState(false)
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  const result = plugin ? runPlugin(plugin, values) : null
  return (
    <dialog ref={dialog} className="dplug" aria-labelledby="dplug-title" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dplug-in">
        <header>
          {plugin && <button type="button" aria-label="All plugins" onClick={() => setPlugin(null)}><ArrowLeft size={20} aria-hidden /></button>}
          <h2 id="dplug-title">{plugin?.name ?? 'Plugins'}</h2>
          <button type="button" aria-label="Close plugins" onClick={onClose}><X size={20} aria-hidden /></button>
        </header>
        {!plugin ? <>
          <p>Free calculators that run on your device. No credits, no AI.</p>
          {PLUGINS.map(p => <button key={p.id} type="button" className="dplug-item" onClick={() => { setPlugin(p); setValues({}); setTried(false) }}><span><strong>{p.name}</strong><small>{p.about}</small></span><ChevronRight size={18} aria-hidden /></button>)}
        </> : (
          <form onSubmit={e => { e.preventDefault(); setTried(true); if (result) onUse(result) }}>
            {plugin.fields.map((f, n) => <label key={f.key}>{f.label}{f.unit ? ` (${f.unit})` : ''}<input autoFocus={n === 0} inputMode="decimal" autoComplete="off" value={values[f.key] ?? ''} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} /></label>)}
            <p role="status" className="dplug-result">{result ?? (tried ? 'Fill in every box with a number of zero or more.' : 'Your result will show here.')}</p>
            <button className="dchat-main" type="submit">Add to my message</button>
          </form>
        )}
      </div>
    </dialog>
  )
}
