import { useEffect, useId, useRef, useState } from 'react'
import type { CloudStatus } from '../cloudProvider.ts'
import { cloudStatus, imageStatus, setCloudOn, setPicturesOn, turnOnWorkersAi, workersAiStatus } from '../shared.ts'
import { type AiStatus, creditText, pickCheck, sitePriceRange } from '../workersAi.ts'
import ModelPanel from './ModelPanel.tsx'
import { useLocalAi } from './useLocalAi.ts'

const credits = (r: { min: number; max: number }) => (r.min === r.max ? `${r.max} credit${r.max === 1 ? '' : 's'}` : `${r.min} to ${r.max} credits`)
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** Pick one of Drift's AI models. Signed-in people pay with free trial credits; nothing is for sale. */
function ModelPicker({ pics, hasDraft, aiDraft, onSignIn, onTurnOn }: { pics: boolean; hasDraft: boolean; aiDraft: boolean; onSignIn?: () => void; onTurnOn?: () => void }) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [model, setModel] = useState('auto')
  const [checking, setChecking] = useState(false)
  const [stillDown, setStillDown] = useState(false)
  const name = useId()
  const live = useRef(true)
  const last = useRef<AiStatus | null>(null)
  const load = () => {
    setChecking(true)
    void workersAiStatus(true).then(s => {
      if (!live.current) return
      // A check that fails after one that worked keeps what was on screen, so the person can try again.
      const keep = !s.ready && !!last.current?.ready
      if (!keep) {
        last.current = s
        setStatus(s)
      }
      setStillDown(keep)
      setChecking(false)
    })
  }
  useEffect(() => {
    live.current = true
    load()
    return () => {
      live.current = false
    }
  }, [])
  if (!status?.ready) return null
  // Some models are only for the business chat.
  const models = status.models.filter(m => !m.tasks || m.tasks.includes('site'))
  const options = [
    { id: 'auto', label: 'Auto', note: 'Recommended. A lighter model for small edits, a stronger one for whole sites.' },
    ...models.map(m => ({ id: m.id, label: m.label, note: m.note })),
  ].map(o => ({ ...o, range: sitePriceRange(status, o.id) }))
  const picked = options.find(o => o.id === model && o.range) ?? options.find(o => o.range)
  const left = status.credits
  // A first website is never priced as a small edit, so the balance has to cover that.
  const { need, short, tooFew, sharedOut, blocked } = pickCheck(status, picked?.id ?? '', aiDraft)
  return (
    <div className="drift-ai-cloud drift-ai-models">
      <p><strong>Pick your AI model</strong>: {models.length === 1 ? 'one model' : `${models.length} models`} on Cloudflare, paid with free trial credits.</p>
      {!status.signedIn ? (
        <>
          {status.signInCheckFailed ? (
            <p className="drift-ai-note" role="status">{stillDown && !checking ? 'Still can’t check. Try again in a moment. ' : 'Your sign-in can’t be checked right now. '}<button type="button" className="drift-ai-link" aria-disabled={checking} onClick={() => { if (!checking) load() }}>{checking ? 'Checking…' : 'Check again'}</button></p>
          ) : (
            <>
              <p className="drift-ai-note">Sign in with Google to use them.{status.trial ? ` You get ${status.trial.grant} free trial credits.` : ''} There is nothing to buy.</p>
              {hasDraft && <p className="drift-ai-note"><strong>The button below leaves this chat, and your draft is not kept.</strong> Export it first if you want it.</p>}
              {onSignIn
                ? <button type="button" className="drift-ai-cloud-on" onClick={onSignIn}>{hasDraft ? 'Leave this chat and sign in' : 'Sign in to use them'}</button>
                : <a className="drift-ai-link" href="/signin">{hasDraft ? 'Leave this chat and sign in' : 'Sign in to use them'}</a>}
            </>
          )}
        </>
      ) : (
        <>
          <fieldset className="drift-ai-list">
            <legend className="sr-only">AI model</legend>
            {options.map(o => (
              <label key={o.id} data-off={!o.range || undefined}>
                <input type="radio" name={name} value={o.id} checked={picked?.id === o.id} disabled={!o.range} onChange={() => setModel(o.id)} />
                <span><strong>{o.label}</strong> <em>{o.range ? `${credits(o.range)} a website` : 'Unavailable today'}</em><br />{o.note}</span>
              </label>
            ))}
          </fieldset>
          {left && <p className="drift-ai-note" role="status">{creditText(left)}</p>}
          {sharedOut && <p className="drift-ai-note" role="status">Today’s free AI allowance for everyone on Drift is used up. It starts again at {clock(status.shared!.resetsAt)}.</p>}
          {!sharedOut && left && !left.expired && left.remaining > 0 && picked && (short
            ? <p className="drift-ai-note" role="status">A message to {picked.label} costs at least {picked.range!.min} credits.</p>
            : tooFew && need !== null && <p className="drift-ai-note" role="status">{aiDraft
              ? `A new website with ${picked.label} costs ${need} credits or more, and you have ${left.remaining}. Small edits to this draft cost less.`
              : `A first website with ${picked.label} can take ${need} credits or more, because Drift may ask a few questions first, and you have ${left.remaining}. Pick a model that costs less, or use one of Drift’s other free options below.`}</p>)}
          <p className="drift-ai-note">Each message you send in this chat goes to Cloudflare’s AI to write the site{pics ? ', and short picture descriptions go to Cloudflare’s free image AI to make real pictures' : ''}. Don’t include private details.{picked?.range ? ` A website message costs ${credits(picked.range)}, a question or short answer ${status.shortReply}. Each reply says what it used.` : ''}</p>
          <button type="button" className="drift-ai-cloud-on" disabled={blocked} onClick={() => { if (!picked?.range) return; setPicturesOn(pics); turnOnWorkersAi({ model: picked.id, label: picked.label, maxCredits: picked.range.max }, left); onTurnOn?.() }}>
            {picked ? `Turn on ${picked.label}` : 'Unavailable today'}
          </button>
        </>
      )}
      <p className="drift-ai-or">Or use Drift’s other free options:</p>
    </div>
  )
}

/** Engine choice for the landing-page website chat: a model the person picks (Cloudflare, trial
 *  credits, signed in), Drift Cloud AI (free plan, only after the user turns it on) or the
 *  on-device model (private, slower). */
export default function TemplateAiPanel({ hasDraft = false, aiDraft = false, cloudOn = '', onSignIn, onTurnOn }: { hasDraft?: boolean; aiDraft?: boolean; /** The cloud AI that answers now, by name. Empty when none is on. */ cloudOn?: string; onSignIn?: () => void; onTurnOn?: () => void }) {
  const ai = useLocalAi()
  const [cloud, setCloud] = useState<CloudStatus | null>(null)
  const [pics, setPics] = useState(false)
  useEffect(() => {
    let live = true
    void cloudStatus().then(c => live && setCloud(c))
    void imageStatus().then(i => live && setPics(i.ready))
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="drift-ai-panel">
      <ModelPicker pics={pics} hasDraft={hasDraft} aiDraft={aiDraft} onSignIn={onSignIn} onTurnOn={onTurnOn} />
      {cloud?.ready && (
        <div className="drift-ai-cloud">
          <p><strong>Drift Cloud AI</strong>: best quality, free, usually ready in seconds.</p>
          <p className="drift-ai-note">Each message you send in this chat goes to Drift’s free cloud AI ({cloud.provider === 'groq' ? `${cloud.modelAlias}, run by Groq` : cloud.provider === 'google' ? 'run by Google' : `${cloud.modelAlias}, run by Cloudflare`}) to write the site{cloud.provider === 'groq' && cloud.fallback === 'google' ? ', or to Google’s free AI when Groq is busy' : ''}{pics ? ', and short picture descriptions go to Cloudflare’s free image AI to make real pictures' : ''}.{cloud.provider === 'google' || cloud.fallback === 'google' ? ' Google may use free-tier messages to improve its products.' : ''} Don’t include private details. There’s a daily free limit; after that Drift uses the on-device AI and illustrations.</p>
          <button type="button" className="drift-ai-cloud-on" onClick={() => { setPicturesOn(pics); setCloudOn(cloud.modelAlias); onTurnOn?.() }}>Turn on Drift Cloud AI</button>
          <p className="drift-ai-or">Or keep everything on this device:</p>
        </div>
      )}
      <ModelPanel ai={ai} compact={ai.ready} />
      {!cloud?.ready && pics && (
        <p className="drift-ai-note drift-ai-pics">
          <label><input type="checkbox" onChange={e => setPicturesOn(e.currentTarget.checked)} /> Also make real pictures with Cloudflare’s free image AI (short picture descriptions leave this device)</label>
        </p>
      )}
      {ai.ready && <p className="drift-ai-ready">{cloudOn ? `The on-device model is loaded. ${cloudOn} answers your messages until you turn it off.` : 'On-device AI is on. Describe any business; your words stay on this device.'}</p>}
    </div>
  )
}
