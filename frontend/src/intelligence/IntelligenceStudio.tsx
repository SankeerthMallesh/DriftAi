import { ChevronLeft, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth.tsx'
import { localProvider, useLocalAi } from './ui/useLocalAi.ts'
import BuilderPane from './ui/BuilderPane.tsx'
import { secondary, StatusChip } from './ui/ModelPanel.tsx'
import { deleteAllLocalProjects, IdbStore, MemoryStore, randomId, scopeForUser, type ProjectStore } from './storage.ts'

const KEEP_KEY = 'drift-intel-keep-on-device'
const GUEST_KEY = 'drift-intel-guest-id'

function pref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function setPref(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(key)
    else localStorage.setItem(key, v)
  } catch {
    /* ignore */
  }
}

/** The session-only store survives tab switches but never the page. */
const memory = new MemoryStore()

export default function IntelligenceStudio({ onBack, onTeam }: { onBack: () => void; onTeam: () => void }) {
  const { user } = useAuth()
  const ai = useLocalAi()
  const [keep, setKeep] = useState(pref(KEEP_KEY) === 'yes')
  const [store, setStore] = useState<ProjectStore | null>(null)
  const [scope, setScope] = useState<string | null>(null)
  const [storeError, setStoreError] = useState<string | null>(null)

  // Scope: signed-in users by hashed identity; guests by a random local id. Local only, not server auth.
  useEffect(() => {
    let live = true
    void (async () => {
      let s: string
      if (user && user.provider !== 'guest') s = await scopeForUser(user.provider, user.sub)
      else {
        let id = pref(GUEST_KEY)
        if (!id) {
          id = randomId('')
          setPref(GUEST_KEY, id)
        }
        s = `guest:${id}`
      }
      if (live) setScope(s)
    })()
    return () => {
      live = false
    }
  }, [user])

  // When the identity changes (sign-out included), stop inference and drop live context.
  useEffect(() => {
    return () => {
      void localProvider().cancelActive()
    }
  }, [scope])

  useEffect(() => {
    let live = true
    if (!keep) {
      setStore(memory)
      return
    }
    IdbStore.open()
      .then(s => live && setStore(s))
      .catch(() => {
        if (!live) return
        setStoreError('This browser blocked on-device storage, so drafts are kept for this session only.')
        setStore(memory)
      })
    return () => {
      live = false
    }
  }, [keep])

  const storageLabel = useMemo(() => (keep && store?.persistent ? 'Drafts are kept in this browser on this device.' : 'Drafts last until you close this tab.'), [keep, store])

  return (
    <div className="flex min-h-dvh flex-col bg-bg pb-[env(safe-area-inset-bottom)] text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2 px-3 py-2 sm:px-5">
          <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2 text-soft hover:text-ink"><ChevronLeft size={18} aria-hidden /> Back</button>
          <h1 className="mr-auto text-base font-semibold">Drift Intelligence <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-[12px] font-normal text-faint">development preview</span></h1>
          <StatusChip ai={ai} />
        </div>
        <nav aria-label="Drift Intelligence" className="mx-auto flex max-w-[1400px] items-center gap-2 px-3 pb-2 sm:px-5">
          <span aria-current="page" className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink">Website</span>
          <button type="button" className={secondary} onClick={onTeam}>Business chat</button>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-[1400px] min-h-0 flex-1 flex-col gap-4 px-3 py-4 sm:px-5">
        {store && scope && <BuilderPane key={`${scope}:${keep}`} ai={ai} store={store} scope={scope} />}

        <details className="rounded-2xl border border-line bg-surface-1 p-3 text-sm">
          <summary className="min-h-11 cursor-pointer content-center font-medium">Privacy and storage</summary>
          <div className="mt-2 space-y-3 text-soft">
            <p>{storageLabel} Anyone using this browser profile, and scripts on this site, can read on-device drafts. Nothing is uploaded or synced. Drafts are not encrypted.</p>
            {storeError && <p className="text-warn">{storeError}</p>}
            <label className="flex min-h-11 items-center gap-2 text-ink">
              <input type="checkbox" className="size-4" checked={keep} onChange={e => { setKeep(e.target.checked); setPref(KEEP_KEY, e.target.checked ? 'yes' : null) }} />
              Keep drafts on this device (switching does not move existing drafts)
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary} onClick={() => void deleteAllLocalProjects().then(() => { setKeep(false); setPref(KEEP_KEY, null) })}><Trash2 size={14} aria-hidden /> Delete all saved drafts</button>
              {ai.consented && <button type="button" className={secondary} onClick={() => ai.forgetConsent()}>Forget my local-AI choice</button>}
            </div>
            <p>The AI model runs in your browser. It is downloaded from public model pages pinned to exact versions, checked, and cached. Your prompts and drafts are never sent to an AI service. The optional free cloud mode is switched off in this build.</p>
          </div>
        </details>
      </main>
    </div>
  )
}
