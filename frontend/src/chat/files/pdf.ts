/** PDFs, with Mozilla's PDF.js (the reader inside Firefox). It loads only when someone attaches a PDF. */
import type { Photo } from '../attach.ts'
import { shrink } from '../attach.ts'
import { tidy } from './markup.ts'
import { many, type Found } from './office.ts'
import { Unreadable } from './problem.ts'

const MAX_PAGES = 300

export async function pdf(data: Uint8Array, name: string): Promise<Found & { photo?: Photo; short: boolean }> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  // `pdf/` holds letter tables and picture decoders. See vite.config.ts.
  const base = `${import.meta.env.BASE_URL}pdf/`
  const task = lib.getDocument({ data, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, isEvalSupported: false } as Parameters<typeof lib.getDocument>[0])
  try {
    const doc = await task.promise
    let text = '', read = 0
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && text.length < 2_000_000; n++) {
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      let body = '', y: number | null = null, x = 0
      for (const i of items) {
        if (!('str' in i)) continue
        const height = Math.abs(i.transform[3]) || i.height || 10
        // Words on one line can come as separate pieces. A wide gap is a new column.
        if (y !== null && Math.abs(i.transform[5] - y) > height * 0.5) { if (!body.endsWith('\n')) body += '\n' }
        else if (y !== null && i.str.trim()) {
          const gap = i.transform[4] - x
          if (gap > height * 1.2) body = `${body.trimEnd()}\t`
          else if (gap > height * 0.15 && !/\s$/.test(body)) body += ' '
        }
        body += i.str
        if (i.hasEOL) body += '\n'
        if (i.str.trim()) { y = i.transform[5]; x = i.transform[4] + i.width }
      }
      if (body.trim()) text += `\nPage ${n}:\n${body}\n`
      read = n
      page.cleanup()
    }
    const words = text.replace(/\nPage \d+:\n/g, '').trim()
    const about = many(doc.numPages, 'page')
    if (words.length >= Math.min(40, doc.numPages * 10)) return { text: tidy(text), about, short: read < doc.numPages }
    // No words inside: a scan. The AI can still look at the first page.
    const page = await doc.getPage(1)
    const flat = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(4, 1600 / Math.max(flat.width, flat.height)) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    return { text: '', about, photo: await shrink(canvas, canvas.width, canvas.height, name), short: false }
  } catch (e) {
    const kind = (e as Error)?.name
    throw kind === 'PasswordException' ? new Unreadable('password') : e instanceof Unreadable ? e : new Unreadable('damaged')
  } finally {
    void task.destroy()
  }
}
