/**
 * Where the dashboard gets its website, in this order: the page open in this tab, the page saved in this
 * browser, then projects from Drift Intelligence. All of it is on this device. Nothing here uses the network.
 */
import type { SiteDocument } from '../intelligence/site/document.ts'
import { renderChecked } from '../intelligence/site/blankPage.ts'
import { browserSlot, ManualProject, projectScope } from '../intelligence/site/manualProject.ts'
import { findPhones } from '../intelligence/context.ts'
import { IdbStore } from '../intelligence/storage.ts'
import { openSite } from './openSite.ts'
import { checksFor, pageOf, wordsIn, type Check, type Facts, type Part, type SitePage } from './report.ts'

export interface Version { label: string; page: SitePage; checks: Check[]; at: number | null }
export interface Site { id: string; name: string; from: 'tab' | 'browser' | 'project' | 'file'; versions: Version[]; now: number }

const PROJECTS = 'drift-intelligence', EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i
/** Reads a page's code without running it: DOMParser never loads its scripts or pictures. */
export function readHtml(html: string): { facts: Facts; dom: Document; text: string } {
  const dom = new DOMParser().parseFromString(html, 'text/html'), all = (q: string) => [...dom.querySelectorAll(q)]
  dom.querySelectorAll('script,style,template,noscript').forEach(n => n.remove())
  const text = (dom.body?.textContent ?? '').replace(/[^\S\n]+/g, ' ')
  const links = all('a')
  return { dom, text, facts: {
    title: dom.title.trim(), description: dom.querySelector('meta[name="description" i]')?.getAttribute('content')?.trim() ?? '', lang: dom.documentElement.lang,
    viewport: !!dom.querySelector('meta[name="viewport" i]'), h1: all('h1').length, images: all('img').length, noAlt: all('img:not([alt])').length,
    emptyLinks: links.filter(a => ['', '#', 'javascript:void(0)'].includes((a.getAttribute('href') ?? '').trim())).length, actions: links.length + all('button').length,
    phoneOrEmail: !!dom.querySelector('a[href^="tel:" i],a[href^="mailto:" i],form') || EMAIL.test(text) || findPhones(text).length > 0, bytes: new Blob([html]).size,
  } }
}

const versionOf = (doc: SiteDocument, label: string, at: number | null, html = renderChecked(doc)): Version => { const page = pageOf(doc, readHtml(html).facts); return { label, page, checks: checksFor(page), at } }
/** Undone versions stay in the list, so "now" can be earlier than the last one. */
const siteOf = (id: string, from: Site['from'], docs: { id: number; doc: SiteDocument }[], now: number): Site =>
  ({ id, from, name: docs[now].doc.name, now, versions: docs.map(d => versionOf(d.doc, `v${d.id}`, null)) })

/** A page from anywhere, given as a file. It is split at its own sections or headings. */
export function siteFromHtml(html: string, file: string): Site {
  const { dom, facts, text } = readHtml(html), own = (e: Element) => (e.querySelector('h1,h2,h3')?.textContent ?? '').replace(/\s+/g, ' ').trim()
  let blocks = [...dom.querySelectorAll('header,section,article,footer')].filter(e => !e.querySelector('section,article') && !e.parentElement?.closest('section,article'))
  if (blocks.length < 2) blocks = [...(dom.querySelector('main') ?? dom.body).children].filter(e => wordsIn(e.textContent ?? '') > 0)
  const parts: Part[] = blocks.slice(0, 16).map((e, n) => {
    const list = [...e.querySelectorAll('ul,ol,dl,table')].filter(l => !l.parentElement?.closest('ul,ol,dl,table')).reduce((sum, l) => sum + wordsIn(l.textContent ?? ''), 0), all = wordsIn(e.textContent ?? '')
    return { id: 'p' + n, kind: 'page' as const, heading: (own(e) || `Part ${n + 1}`).slice(0, 60), main: Math.max(0, all - list), list }
  }).filter(p => p.main + p.list > 0)
  const questions = (text.match(/\?\s/g) ?? []).length
  const page: SitePage = { name: facts.title || file, parts, facts, text, offers: dom.querySelectorAll('main li,section li,article').length, answers: Math.max(dom.querySelectorAll('details').length, questions),
    about: /\babout\b|\bour story\b|\bwho we are\b|\bsince \d{4}\b/i.test(text), firstAction: !!blocks[0]?.querySelector('a[href],button') }
  return { id: 'file', name: page.name, from: 'file', now: 0, versions: [{ label: file, page, checks: checksFor(page), at: null }] }
}

export interface Loaded { sites: Site[]; problem: string }
const exists = async (name: string) => { try { return typeof indexedDB.databases !== 'function' || (await indexedDB.databases()).some(d => d.name === name) } catch { return true } }

export async function loadSites(subject: string | null): Promise<Loaded> {
  const sites: Site[] = []
  let problem = ''
  const open = openSite()
  if (open?.docs.length) try { sites.push(siteOf('tab', 'tab', open.docs, open.now)) } catch { problem = 'The open page could not be read.' }
  const scope = await projectScope(subject)
  try {
    const saved = new ManualProject()
    await saved.load(browserSlot(scope))
    const state = saved.get()
    if (state.phase === 'available' && state.draft) {
      const own = siteOf('browser', 'browser', state.draft.pages, state.draft.index)
      // The open page is usually this same save. Listing it twice would only confuse.
      if (!sites.some(s => JSON.stringify(s.versions[s.now].page) === JSON.stringify(own.versions[own.now].page))) sites.push(own)
    } else if (state.phase === 'invalid' || state.phase === 'unsupported') problem = 'The page saved in this browser is damaged or from another version. It was left alone.'
    else if (state.phase === 'unavailable') problem = 'This browser is not letting Drift read saved pages.'
  } catch { problem = 'This browser is not letting Drift read saved pages.' }
  // Opening a database that isn't there would create it, so look first.
  if (subject && await exists(PROJECTS)) try {
    const store = await IdbStore.open()
    for (const p of (await store.listProjects(scope)).slice(0, 8)) {
      const list = (await store.listRevisions(scope, p.id)).sort((a, b) => a.version - b.version).slice(-16)
      if (!list.length) continue
      const now = Math.max(0, list.findIndex(r => r.id === p.headRevisionId))
      sites.push({ id: p.id, name: p.name, from: 'project', now, versions: list.map(r => versionOf(r.document, `v${r.version}`, r.createdAt, r.html)) })
    }
  } catch { problem ||= 'Your Drift Intelligence projects could not be read.' }
  return { sites, problem }
}
