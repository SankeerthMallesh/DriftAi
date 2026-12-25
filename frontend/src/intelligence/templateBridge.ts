/**
 * Bridge between the landing-page website chat (TemplateStudio) and Drift Intelligence.
 * Loaded only in builds with VITE_DRIFT_INTELLIGENCE_ENABLED=true. Uses the same validated builder
 * turn as the studio; drafts live in memory for this tab only.
 * Three engines. Drift AI with a model the person picked (Cloudflare, trial credits, signed in):
 * a failed answer is reported as it is and never retried or swapped for another engine. Drift
 * Cloud AI (free plan, only after the user turns it on) and the on-device model: if the cloud's
 * free allowance is used up or it fails, the same turn is retried once on the on-device model when
 * that's loaded; otherwise the user is told plainly.
 */
import { ConstraintLedger } from './context.ts'
import { cloudAliasOn, cloudsOff, cloudTurnProvider, localProvider, onCloudChange, picturesOn } from './shared.ts'
import { onWorkersAiChange, workersAiEngine, workersAiLine, workersAiName, workersAiOn, workersTurn, type WorkersTurn } from './workersAiTurn.ts'
import { makePictures, cachedPictures, picturesReply } from './images.ts'
import { renderSite } from './site/renderer.ts'
import type { Question, SiteDocument } from './site/document.ts'
import { runBuilderTurn } from './site/builder.ts'
import { MemoryStore, randomId } from './storage.ts'

export type AiTurn =
  | { kind: 'site'; html: string; name: string; reply: string; engine: string }
  | { kind: 'message'; reply: string }
  | { kind: 'questions'; reply: string; questions: Question[] }
  /** `pickAgain`: the picked AI switched itself off (no credits, signed out), so show the choices. */
  | { kind: 'failed'; reply: string; pickAgain?: true }

const store = new MemoryStore()
const scope = 'landing-chat'
let projectId: string | null = null
let ledger = new ConstraintLedger()
let history: Array<{ role: 'user' | 'assistant'; text: string }> = []

let cloudExhausted = false
let lastDoc: SiteDocument | null = null
// Drift asked questions before the first draft: the next message answers them, in the same project.
let awaitingAnswers = false

export function aiReady(): boolean {
  return workersAiOn() !== null || (cloudAliasOn() !== null && !cloudExhausted) || localProvider().readyModelId !== null
}

/** Which engine the next message will use, for honest labels in the chat. */
export function aiEngine(): 'workers' | 'cloud' | 'local' | null {
  if (workersAiOn() !== null) return 'workers'
  if (cloudAliasOn() !== null && !cloudExhausted) return 'cloud'
  return localProvider().readyModelId ? 'local' : null
}

/** For the picked-model AI: who answers, where it runs and the credits left. Empty otherwise. */
export function aiLine(): string {
  return workersAiLine()
}

/** The engine the next message uses, by name, for the label by the send button. */
export function aiName(): string {
  const kind = aiEngine()
  return kind === 'workers' ? workersAiName() : kind === 'cloud' ? 'Drift Cloud AI' : kind === 'local' ? 'On-device AI' : ''
}

/** Switch the cloud AIs off. The on-device model, if loaded, then answers; otherwise no AI is on. */
export function aiCloudsOff() {
  cloudsOff()
}

export function onAiChange(fn: () => void): () => void {
  const a = localProvider().subscribe(() => fn())
  const b = onCloudChange(fn)
  const c = onWorkersAiChange(fn)
  return () => {
    a()
    b()
    c()
  }
}

/** `fresh`: a new site request never inherits the previous draft or its rules. */
export async function aiTurn(text: string, signal: AbortSignal, fresh: boolean): Promise<AiTurn> {
  const picked = workersTurn()
  const out = await turn(text, signal, fresh, picked)
  // Say what this message used, after the reply. It is not part of what the model is shown later.
  const note = picked?.note()
  return note ? { ...out, reply: `${out.reply} ${note}` } : out
}

async function turn(text: string, signal: AbortSignal, fresh: boolean, picked: WorkersTurn | null): Promise<AiTurn> {
  const local = localProvider()
  const alias = picked || cloudExhausted ? null : cloudAliasOn()
  const useCloud = alias !== null
  if (!picked && !useCloud && !local.readyModelId) return { kind: 'failed', reply: cloudExhausted ? 'Today’s free Drift Cloud AI is used up. Turn on the on-device AI to keep going.' : 'Turn on Drift AI first.' }
  if ((fresh && !awaitingAnswers) || !projectId) {
    projectId = (await store.createProject(scope, text.slice(0, 60))).id
    ledger = new ConstraintLedger()
    history = []
  }
  const run = (cloud: boolean) =>
    runBuilderTurn({ provider: picked ? picked.provider : cloud ? cloudTurnProvider() : local, modelId: picked ? picked.modelId : cloud ? alias! : local.readyModelId!, store, scope, projectId: projectId!, userText: text, turnId: randomId('t_'), ledger, history, signal })
  let out = await run(useCloud)
  // A model the person picked and pays credits for is never swapped for another engine.
  if (picked && out.kind === 'failed') {
    const wasOn = workersAiOn() !== null
    picked.failed(out.code)
    if (wasOn && workersAiOn() === null && out.code !== 'canceled') {
      return { kind: 'failed', pickAgain: true, reply: `${/nothing was (changed|sent)/i.test(out.message) ? out.message : `${out.message} Nothing was changed.`} You can pick an AI again below.` }
    }
  }
  if (useCloud && out.kind === 'failed' && out.code !== 'canceled' && out.code !== 'rejected') {
    if (out.code === 'quota') cloudExhausted = true
    if (local.readyModelId) out = await run(false)
    else if (out.code === 'quota') return { kind: 'failed', reply: 'Today’s free Drift Cloud AI is used up. Turn on the on-device AI to keep going.' }
  }
  const remember = (reply: string) => {
    history = [...history, { role: 'user' as const, text }, { role: 'assistant' as const, text: reply }].slice(-8)
  }
  switch (out.kind) {
    case 'committed': {
      awaitingAnswers = false
      const extra = out.assumptions.length ? ` Please check: ${out.assumptions.join(' · ')}` : ''
      const reply = `${out.reply}${extra}`
      remember(reply)
      lastDoc = out.revision.document
      // Keep pictures already made for sections that didn't change.
      const kept = picturesOn() ? cachedPictures(lastDoc) : new Map<string, string>()
      const html = kept.size ? renderSite(lastDoc, kept) : out.revision.html
      return { kind: 'site', html, name: out.revision.document.name, reply, engine: picked ? workersAiEngine() : out.origin === 'free_cloud_ai' ? 'Drift Cloud AI' : 'On-device AI' }
    }
    case 'answer':
      remember(out.reply)
      return { kind: 'message', reply: out.reply }
    case 'clarify':
      if (out.questions?.length) {
        awaitingAnswers = true
        remember(`${out.question}\n${out.questions.map(q => `- ${q.ask}`).join('\n')}`)
        return { kind: 'questions', reply: out.question, questions: out.questions }
      }
      remember(out.question)
      return { kind: 'message', reply: out.question }
    case 'unsupported':
      remember(out.reason)
      return { kind: 'message', reply: `That’s outside what a static draft can do: ${out.reason}` }
    case 'failed':
      // A stopped message to a credit-paid model may still be answered and charged: say so.
      if (out.code === 'canceled') return { kind: 'failed', reply: picked ? `${out.message} No changes applied.` : 'Stopped. No changes applied.' }
      // Say what tripped the check when it's a made-up detail, so the person knows what to add.
      if (out.code === 'rejected' && out.issues?.some(i => i.startsWith('invented'))) {
        return { kind: 'failed', reply: 'The draft added a price, phone number, email or address you didn’t give, so Drift kept it off your site. Type the real one if you want it shown, or send your message again.' }
      }
      return { kind: 'failed', reply: /nothing was (changed|sent)/i.test(out.message) ? out.message : `${out.message} Nothing was changed.` }
  }
}

/** After a site is shown: make AI pictures for it (if turned on). Returns a new version with the
 *  pictures, or null when there's nothing new to show. */
export async function aiPictures(signal: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<{ html: string; name: string; reply: string } | null> {
  if (!picturesOn() || !lastDoc) return null
  const doc = lastDoc
  const had = new Set(cachedPictures(doc).keys())
  const r = await makePictures(doc, signal, onProgress)
  if (signal.aborted || r.images.size === 0 || r.images.size === had.size) return r.note ? { html: '', name: doc.name, reply: r.note } : null
  const reply = picturesReply(doc, had, r.images, r.note)
  return { html: renderSite(doc, r.images), name: doc.name, reply }
}
