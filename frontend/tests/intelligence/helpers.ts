/**
 * Test-only helpers. FixtureProvider replays scripted outputs and stamps origin "fixture" so a
 * fixture can never be mistaken for real inference. It is not importable from src/.
 */
import type { IntelligenceProvider, RunEvent, RunRequest } from '../../src/intelligence/contracts.ts'
import type { SiteDocument } from '../../src/intelligence/site/document.ts'

export class FixtureProvider implements IntelligenceProvider {
  readonly origin = 'fixture' as const
  calls: RunRequest[] = []
  private outputs: Array<string | { error: RunEvent & { kind: 'error' } } | { text: string; finish: string; formatRejected?: boolean }>
  constructor(outputs: FixtureProvider['outputs']) {
    this.outputs = [...outputs]
  }
  async prepare() {}
  async dispose() {}
  async *generate(req: RunRequest, signal: AbortSignal): AsyncGenerator<RunEvent> {
    this.calls.push(req)
    const next = this.outputs.shift()
    if (signal.aborted) {
      yield { kind: 'error', code: 'canceled', retryable: true }
      return
    }
    if (next === undefined) throw new Error('fixture exhausted')
    if (typeof next === 'object' && 'error' in next) {
      yield next.error
      return
    }
    const text = typeof next === 'string' ? next : next.text
    const finish = typeof next === 'string' ? 'stop' : next.finish
    for (const piece of text.match(/.{1,40}/gs) ?? []) yield { kind: 'delta', text: piece }
    yield { kind: 'complete', text, finishReason: finish, modelId: req.modelId, origin: 'fixture', ...(typeof next === 'object' && next.formatRejected ? { formatRejected: true } : {}) }
  }
}

export function bikeDoc(): SiteDocument {
  return {
    schemaVersion: 1,
    name: 'Spoke & Spanner',
    purpose: 'Mobile bicycle repair',
    theme: { palette: 'paper', display: 'sans', density: 'airy', corners: 'soft' },
    page: {
      id: 'home',
      title: 'Spoke & Spanner',
      description: 'Mobile bicycle repair',
      sections: [
        { id: 'intro', kind: 'hero', heading: 'A better ride starts here', body: 'Tell us what feels different on your ride.', layout: 'split', link: { label: 'Explore repairs', targetId: 'repairs' }, artwork: 'geometry' },
        { id: 'repairs', kind: 'services', heading: 'Make every ride smoother', layout: 'rows', items: [{ title: 'Repair planning', body: 'Describe the issue so the right repair can be discussed.' }] },
        { id: 'questions', kind: 'faq', heading: 'Questions', layout: 'rows', items: [{ title: 'Do you come to me?', body: 'Yes, repairs happen where your bike is.' }] },
      ],
    },
  }
}

export const create = (doc: SiteDocument, assumptions: string[] = []) => JSON.stringify({ kind: 'create', document: doc, assumptions })
