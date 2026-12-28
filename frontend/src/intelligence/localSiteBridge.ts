/** Landing-page website conversations use the studio's checked builder, in memory only.
 * A fresh request starts with no draft. Follow-ups edit the exact revision on screen. */
import { onWorkersAiChange, workersAiEngine, workersAiLine, workersAiOn, workersTurn, type WorkersTurn } from './workersAiTurn.ts'
import { ConstraintLedger } from './context.ts'
import { ORIGIN_LABEL } from './contracts.ts'
import { hasBadChars } from './json.ts'
import { colors, type ColorChoice } from './site/blankPage.ts'
import { cloudAliasOn, cloudsOff, cloudTurnProvider, localProvider, onCloudChange, picturesOn, setPicturesOn } from './shared.ts'
import { makePictures, cachedPictures, picturesReply } from './images.ts'
import { renderSite } from './site/renderer.ts'
import { allText, parseDocument, semanticIssues, type Edit, type Question, type SiteDocument } from './site/document.ts'
import { commitDocument, designEdit, runBuilderTurn } from './site/builder.ts'
import { MemoryStore, randomId } from './storage.ts'

// Accounting stays outside the generated copy, prompt history and exported HTML.
export type AiTurn = { receipt?: string } & (
  | { kind: 'site'; html: string; name: string; reply: string; engine: string; doc: SiteDocument }
  | { kind: 'message'; reply: string }
  | { kind: 'questions'; reply: string; questions: Question[] }
  | { kind: 'failed'; reply: string; pickAgain?: true }
)

export type HeroPalette = ColorChoice
interface Context {
  ledger: ConstraintLedger
  history: Array<{ role: 'user' | 'assistant'; text: string }>
  palette: HeroPalette
  asked: boolean
}

const scope = 'landing-chat'
const empty = (palette: HeroPalette = ''): Context => ({ ledger: new ConstraintLedger(), history: [], palette, asked: false })
// Each revision carries its own history and rules, even across undo and redo of different sites.
// Once the UI drops a revision, the bridge need not retain it.
const snapshots = new WeakMap<SiteDocument, Context>()
let pending = empty()
let lastDoc: SiteDocument | null = null
let active = new AbortController()
let cloudExhausted = false

function begin() {
  active.abort()
  active = new AbortController()
  lastDoc = null
  return active
}

function checked(doc: SiteDocument, palette: HeroPalette = '') {
  const issues: string[] = []
  const { display, density, corners, style } = doc.theme
  if (!Object.hasOwn(colors, palette)) throw new Error('Invalid website palette')
  const theme = palette === '' ? doc.theme : { display, density, corners, style, ...colors[palette] }
  const parsed = parseDocument({ ...doc, theme }, issues)
  if (!parsed || issues.length || semanticIssues(parsed).length || allText(parsed).some(hasBadChars)) throw new Error('Invalid website draft')
  return parsed
}

// Stage each request independently. A canceled, invalid or superseded edit cannot advance
// the visible revision or change its rules. An imported manual draft is a valid baseline too.
async function stage(doc: SiteDocument | null, text: string) {
  const base = doc && checked(doc)
  const source = doc ? snapshots.get(doc) ?? empty() : pending
  const context = { ...source, ledger: new ConstraintLedger(source.ledger.all()) }
  const store = new MemoryStore()
  const projectId = (await store.createProject(scope, base?.name ?? text.slice(0, 60))).id
  if (base) {
    await commitDocument(store, scope, projectId, base, context.ledger, 'Opened the visible draft.')
    // The builder verifies contact details and prices against supplied text on every edit.
    if (!context.history.length) context.history = [{ role: 'user', text: 'Existing draft: ' + allText(base).join('\n') }]
  }
  return { store, projectId, context }
}

function remember(context: Context, doc: SiteDocument | null, text: string, reply: string) {
  // The builder sends only the last four messages to the model, but needs earlier owner
  // facts locally so that prices and contact details remain valid after several edits.
  context.history = [...context.history, { role: 'user', text }, { role: 'assistant', text: reply }]
  if (doc) {
    snapshots.set(doc, context)
    pending = empty()
  } else pending = context
}

const htmlWithPictures = (doc: SiteDocument, plain: string) => {
  if (!picturesOn()) return plain
  const kept = cachedPictures(doc)
  return kept.size ? renderSite(doc, kept) : plain
}

/** A choice from the design panel runs on this device, independently of model availability. */
export async function aiDesign(operations: Edit[], doc: SiteDocument): Promise<{ html: string; name: string; reply: string; doc: SiteDocument } | null> {
  const run = begin()
  const { store, projectId, context } = await stage(doc, '')
  const rev = await designEdit(store, scope, projectId, operations, context.ledger)
  if (!rev || run.signal.aborted) return null
  const next = checked(rev.document)
  const html = htmlWithPictures(next, rev.html)
  remember(context, next, 'Changed the design in the design panel.', rev.summary)
  return { html, name: next.name, reply: rev.summary, doc: next }
}

export function aiReady(): boolean {
  return aiEngine() !== null
}

/** Which engine the next message will use, for honest labels in the chat. */
export function aiEngine(): 'workers' | 'cloud' | 'local' | null {
  if (workersAiOn()) return 'workers'
  if (cloudAliasOn() !== null && !cloudExhausted) return 'cloud'
  return localProvider().readyModelId ? 'local' : null
}

export function pickedModelLine() {
  const choice = workersAiOn()
  return choice ? `${workersAiLine()} · Up to ${choice.maxCredits} credits per message` : ''
}

/** Turns off every cloud AI, pictures included. The on-device model stays loaded. */
export function resetCloudAvailability() { cloudExhausted = false }
export function turnOffPickedModel() {
  setPicturesOn(false)
  cloudsOff()
}

export function onAiChange(fn: () => void): () => void {
  const a = localProvider().subscribe(() => fn())
  const b = onCloudChange(fn)
  const c = onWorkersAiChange(fn)
  return () => { a(); b(); c() }
}

const stopped: AiTurn = { kind: 'failed', reply: 'Stopped. No changes applied.' }

/** Use fresh for the hero, null for answers before the draft, and the visible document for edits. */
export async function aiTurn(text: string, signal: AbortSignal, fresh: boolean, doc: SiteDocument | null, palette: HeroPalette = '', skills = '', firstIntent?: 'draft' | 'questions'): Promise<AiTurn> {
  const picked = workersTurn()
  const result = await turn(text, signal, fresh, doc, palette, picked, skills, firstIntent)
  const receipt = picked?.note()
  return receipt ? { ...result, receipt } : result
}

async function turn(text: string, signal: AbortSignal, fresh: boolean, doc: SiteDocument | null, palette: HeroPalette, picked: WorkersTurn | null, skills: string, firstIntent?: 'draft' | 'questions'): Promise<AiTurn> {
  const run = begin()
  if (fresh) {
    doc = null
    pending = empty(palette)
  }
  const stop = AbortSignal.any([signal, run.signal])
  if (stop.aborted) return stopped
  const local = localProvider()
  const choice = workersAiOn()
  const alias = picked || cloudExhausted ? null : cloudAliasOn()
  if (!picked && !alias && !local.readyModelId) return { kind: 'failed', reply: cloudExhausted ? 'Today’s free Drift Cloud AI is used up. Try again when the allowance resets, or edit by hand.' : 'Turn on Drift AI first.' }
  const off = picked
    ? onWorkersAiChange(() => { if (workersAiOn() !== choice) run.abort() })
    : alias ? onCloudChange(() => { if (cloudAliasOn() !== alias) run.abort() }) : null
  const canceled: AiTurn = picked
    ? { kind: 'failed', reply: 'Stopped. If the model already started, this message may still use trial credits. No changes applied.' }
    : stopped
  try {
    const { store, projectId, context } = await stage(doc, text)
    if (stop.aborted) return stopped
    // A single provider owns this send and its one possible validation repair.
    const generate = (cloud: boolean) => runBuilderTurn({
      provider: picked ? picked.provider : cloud ? cloudTurnProvider() : local,
      modelId: picked ? picked.modelId : cloud ? alias! : local.readyModelId!,
      store, scope, projectId, userText: text, turnId: randomId('t_'), signal: stop,
      ledger: context.ledger, history: context.history, asked: context.asked, skills, firstIntent,
    })
    let out = await generate(!!alias)
    if (stop.aborted) return canceled
    if (picked && out.kind === 'failed') {
      // Quota, sign-out and stale prices require a new selection. Never resend elsewhere.
      off?.()
      picked.failed(out.code)
      if (!workersAiOn()) {
        return { kind: 'failed', pickAgain: true, reply: out.message + ' Your draft is unchanged. Choose a model again to continue.' }
      }
    }
    if (alias && out.kind === 'failed' && out.code !== 'canceled' && out.code !== 'rejected') {
      if (out.code === 'quota') cloudExhausted = true
      if (out.code === 'quota') return { kind: 'failed', reply: 'Today’s free Drift Cloud AI is used up. Turn on the on-device AI to keep going.' }
    }
    if (stop.aborted) return stopped
    switch (out.kind) {
      case 'committed': {
        const firstPalette = doc ? '' : context.palette
        const next = checked(out.revision.document, firstPalette)
        const html = htmlWithPictures(next, firstPalette ? renderSite(next) : out.revision.html)
        const extra = out.assumptions.length ? ` Please check: ${out.assumptions.join(' · ')}` : ''
        const reply = out.reply + extra
        const engine = picked ? workersAiEngine() : out.origin === 'free_cloud_ai' ? 'Drift Cloud AI' : out.origin === 'local_ai' ? 'On-device AI' : ORIGIN_LABEL[out.origin]
        context.palette = ''
        remember(context, next, text, reply)
        lastDoc = next
        return { kind: 'site', html, name: next.name, reply, doc: next, engine }
      }
      case 'answer':
        remember(context, doc, text, out.reply)
        return { kind: 'message', reply: out.reply }
      case 'clarify':
        context.asked = true
        if (out.questions?.length) {
          remember(context, doc, text, `${out.question}\n${out.questions.map(q => `- ${q.ask}`).join('\n')}`)
          return { kind: 'questions', reply: out.question, questions: out.questions }
        }
        remember(context, doc, text, out.question)
        return { kind: 'message', reply: out.question }
      case 'unsupported':
        remember(context, doc, text, out.reason)
        return { kind: 'message', reply: `That’s outside what a static draft can do: ${out.reason}` }
      case 'failed':
        if (out.code === 'canceled') return canceled
        if (out.code === 'rejected' && out.issues?.some(i => i.startsWith('invented') || i.includes('price the user never supplied'))) {
          return { kind: 'failed', reply: 'The draft included a price or contact detail you didn’t provide. Nothing was changed.' }
        }
        return { kind: 'failed', reply: /nothing was changed/i.test(out.message) ? out.message : `${out.message} Nothing was changed.` }
      default: throw new Error('Unknown website builder response')
    }
  } catch {
    return stop.aborted ? canceled : { kind: 'failed', reply: 'Drift could not prepare a valid website draft. Nothing was changed.' }
  } finally { off?.() }
}

/** Pictures are separately opt-in, and only belong to the latest successful turn. */
export async function aiPictures(signal: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<{ html: string; name: string; reply: string; doc: SiteDocument } | null> {
  if (signal.aborted || !picturesOn() || !lastDoc) return null
  const doc = lastDoc
  const run = active
  const stop = AbortSignal.any([signal, run.signal])
  const off = onCloudChange(() => { if (!picturesOn()) run.abort() })
  try {
    const had = new Set(cachedPictures(doc).keys())
    const r = await makePictures(doc, stop, onProgress)
    if (stop.aborted || !picturesOn() || lastDoc !== doc) return null
    if (r.images.size === 0 || r.images.size === had.size) return r.note ? { html: '', name: doc.name, reply: r.note, doc } : null
    const reply = picturesReply(doc, had, r.images, r.note)
    return { html: renderSite(doc, r.images), name: doc.name, reply, doc }
  } finally { off() }
}
