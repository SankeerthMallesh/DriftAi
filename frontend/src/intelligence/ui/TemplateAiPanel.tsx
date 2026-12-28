import { useEffect, useId, useRef, useState } from 'react'
import type { CloudStatus } from '../cloudProvider.ts'
import { cloudStatus, imageStatus, setCloudOn, setPicturesOn, turnOnWorkersAi, workersAiStatus } from '../shared.ts'
import { SITE_TIERS } from '../site/websiteTiers.ts'
import { type AiStatus, creditText, licenceCredit, pickCheck, sitePriceRange } from '../workersAi.ts'
import ModelPanel from './ModelPanel.tsx'
import { readClientFlags } from '../router.ts'
import { useLocalAi } from './useLocalAi.ts'

const credits = (r: { min: number; max: number }) => (r.min === r.max ? `${r.max} credit${r.max === 1 ? '' : 's'}` : `${r.min} to ${r.max} credits`)
// Strongest first, like the level menu by the message box. Anything else comes last.
const rank = (label: string) => (SITE_TIERS as readonly string[]).indexOf(label) + 1 || 9
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** Pick one of Drift's AI models. Signed-in people pay with free trial credits; nothing is for sale. */
interface PickerProps {
  // The manual editor never asks for or enables image generation.
  pics?: boolean
  hasDraft: boolean
  aiDraft: boolean
  onSignIn?: () => void
  onTurnOn?: () => void
}

export function ModelPicker(props: PickerProps) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [model, setModel] = useState('auto')
  const [checking, setChecking] = useState(false)
  const [stillDown, setStillDown] = useState(false)
  const request = useRef(0)
  const live = useRef(true)
  const last = useRef<AiStatus | null>(null)
  const load = () => {
    const id = ++request.current
    setChecking(true)
    void workersAiStatus(true).then(s => {
      if (!live.current || id !== request.current) return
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
  if (!status) return <p role="status">Checking model availability…</p>
  if (!status.ready) return <p role="status">Cloud models are unavailable. You can still edit by hand.</p>
  return <ModelChoices {...props} status={status} model={model} setModel={setModel} checking={checking} stillDown={stillDown} load={load}/>
}

/** Rendering and confirmation use the same status snapshot and credit ceiling. */
export function ModelChoices({ status, model, setModel, checking, stillDown, load, pics, hasDraft, aiDraft, onSignIn, onTurnOn }: PickerProps & {
  status: AiStatus; model: string; setModel: (model: string) => void
  checking: boolean; stillDown: boolean; load: () => void
}) {
  const name = useId()
  if (!status.ready) return null
  // Some models are only for the business chat.
  const models = status.models.filter(m => !m.tasks || m.tasks.includes('site'))
  const options = [
    { id: 'auto', label: 'Auto', note: 'Recommended. A lighter model for small edits, a stronger one for whole sites.' },
    ...models.map(m => ({ id: m.id, label: m.label, note: m.note })).sort((a, b) => rank(a.label) - rank(b.label)),
  ].map(o => ({ ...o, range: sitePriceRange(status, o.id) }))
  const picked = options.find(o => o.id === model && o.range)
  const left = status.credits
  // A first website is never priced as a small edit, so the balance has to cover that.
  const { need, short, tooFew, sharedOut, blocked } = pickCheck(status, picked?.id ?? '', aiDraft)
  const disabled = blocked || checking || stillDown || !status.signedIn || status.signInCheckFailed
  function confirm() {
    if (disabled || !picked?.range) return
    if (pics !== undefined) setPicturesOn(pics)
    turnOnWorkersAi({ model: picked.id, label: picked.label, maxCredits: picked.range.max }, left)
    onTurnOn?.()
  }
  return (
    <div className="drift-ai-cloud drift-ai-models">
      <p><strong>Cloudflare models</strong> · Uses trial credits</p>
      {!status.signedIn || status.signInCheckFailed ? (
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
          <p className="drift-ai-note">When you send a request, Cloudflare’s AI receives your message, current site and recent website conversation{pics ? ', and short picture descriptions go to Cloudflare’s free image AI to make real pictures' : ''}. Don’t include private details.{picked?.range ? ` A website message costs ${credits(picked.range)}, a question or short answer ${status.shortReply}. Each reply says what it used.` : ''}</p>
          {/* The one listed model whose licence asks for a visible credit. See MODEL-LICENCES.md. */}
          {status.models.some(m => licenceCredit(m.id)) && <p className="drift-ai-note">Built with Llama</p>}
          <button type="button" className="drift-ai-cloud-on" disabled={disabled} onClick={confirm}>
            {picked ? `Turn on ${picked.label}` : 'Choose an available model'}
          </button>
        </>
      )}
      {pics !== undefined && <p className="drift-ai-or">Other options</p>}
    </div>
  )
}

/** Engine choice for the landing-page website chat: a model the person picks (Cloudflare, trial
 *  credits, signed in), Drift Cloud AI (free plan, only after the user turns it on) or the
 *  on-device model (private, slower). */
export default function TemplateAiPanel({ hasDraft = false, aiDraft = false, cloudOn = '', onSignIn, onTurnOn }: { hasDraft?: boolean; aiDraft?: boolean; /** The cloud AI that answers now, by name. Empty when none is on. */ cloudOn?: string; onSignIn?: () => void; onTurnOn?: () => void }) {
  const localEnabled = readClientFlags(import.meta.env ?? {}).localAi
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
          <p className="drift-ai-note">Each message you send in this chat goes to Drift’s free cloud AI (run by {cloud.provider === 'groq' ? 'Groq' : cloud.provider === 'google' ? 'Google' : 'Cloudflare'}) to write the site{cloud.provider === 'groq' && cloud.fallback === 'google' ? ', or to Google’s free AI when Groq is busy' : ''}{pics ? ', and short picture descriptions go to Cloudflare’s free image AI to make real pictures' : ''}.{cloud.provider === 'google' || cloud.fallback === 'google' ? ' Google may use free-tier messages to improve its products.' : ''} Don’t include private details. There’s a daily free limit; after that you can continue editing by hand.</p>
          {licenceCredit(cloud.modelAlias) && <p className="drift-ai-note">{licenceCredit(cloud.modelAlias)}</p>}
          <button type="button" className="drift-ai-cloud-on" onClick={() => { setPicturesOn(pics); setCloudOn(cloud.modelAlias); onTurnOn?.() }}>Turn on Drift Cloud AI</button>
          {localEnabled && <p className="drift-ai-or">Or keep everything on this device:</p>}
        </div>
      )}
      {localEnabled && <LocalOptions cloudOn={cloudOn} />}
      {!cloud?.ready && pics && (
        <p className="drift-ai-note drift-ai-pics">
          <label><input type="checkbox" onChange={e => setPicturesOn(e.currentTarget.checked)} /> Also make real pictures with Cloudflare’s free image AI (short picture descriptions leave this device)</label>
        </p>
      )}
    </div>
  )
}


function LocalOptions({cloudOn}: {cloudOn: string}) {
  const ai = useLocalAi()
  return <>
    <ModelPanel ai={ai} compact={ai.ready} />
      {ai.ready && <p className="drift-ai-ready">{cloudOn ? `The on-device model is loaded. ${cloudOn} answers your messages until you turn it off.` : 'On-device AI is on. Describe any business; your words stay on this device.'}</p>}
  </>
}
