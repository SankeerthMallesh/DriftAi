/**
 * Opens whatever the person attaches and gives back words, a picture, a recording, or a mix.
 * It all happens in the browser. It goes by what is inside the file, because names are often wrong:
 * many ".xls" downloads are really web pages.
 */
import { photoFrom, type Photo } from '../attach.ts'
import { email } from './email.ts'
import { legacy, rtf } from './legacy.ts'
import { htmlText, tidy } from './markup.ts'
import { book, many, openDocument, slides, word, workbook, type Found } from './office.ts'
import { Unreadable } from './problem.ts'
import type { Sound } from './media.ts'
import { decode, Zip } from './zip.ts'

export interface Opened { name: string; about: string; text?: string; cut: boolean; photo?: Photo; sound?: Sound; note?: string }

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024
/** Plenty for any question, and still quick to search. */
const MAX_TEXT = 2_000_000
const PICTURE = /\.(jpe?g|png|gif|webp|avif|bmp|svg|ico|heic|heif|tiff?)$/i
const SOUND = /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|wma|amr|aiff?)$/i
const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|wmv|mpe?g)$/i

const starts = (b: Uint8Array, ...bytes: number[]) => bytes.every((x, i) => b[i] === x)

/** Words from the bytes of a document, or null when it isn't one of the kinds read here. */
export async function documentText(b: Uint8Array, name: string, depth = 0): Promise<Found & { photo?: Uint8Array } | null> {
  if (starts(b, 0x50, 0x4b, 3, 4)) {
    const zip = new Zip(b)
    if (zip.has('word/document.xml')) return word(zip)
    if (zip.has('xl/workbook.xml')) return workbook(zip)
    if (zip.has('ppt/presentation.xml')) return slides(zip)
    if (zip.has('xl/workbook.bin')) throw new Unreadable('unknown')
    if (zip.has('content.xml')) return openDocument(zip)
    if (zip.has('META-INF/container.xml')) return book(zip)
    // Pages, Numbers and Keynote keep their words in a private format, but include a picture of page one.
    const preview = zip.names.find(n => /(^|\/)preview\.jpg$/i.test(n)) ?? zip.names.find(n => /QuickLook\/Thumbnail\.jpg$/i.test(n))
    if (preview) return { text: '', about: 'first page', photo: await zip.bytes(preview) ?? undefined }
    if (depth > 0) return null
    const inside = zip.names.filter(n => !/(^|\/)(__MACOSX|\.DS_Store)/.test(n))
    let text = `Files inside: ${inside.slice(0, 200).join(', ')}\n`
    for (const n of inside.slice(0, 40)) {
      if (text.length > MAX_TEXT) break
      try {
        const part = await zip.bytes(n)
        const got = part && part.length < 10_000_000 && await documentText(part, n, depth + 1)
        if (got && got.text) text += `\nFile “${n}”:\n${got.text}\n`
      } catch (e) { if (e instanceof Unreadable && (e.why === 'password' || e.why === 'big')) throw e }
    }
    return { text: tidy(text), about: many(inside.length, 'file') }
  }
  if (starts(b, 0xd0, 0xcf, 0x11, 0xe0)) return legacy(b)
  if (starts(b, 0x7b, 0x5c, 0x72, 0x74, 0x66)) return rtf(b)
  if (/\.(eml|mht|mhtml)$/i.test(name)) return email(b)
  const marked = starts(b, 0xff, 0xfe) || starts(b, 0xfe, 0xff)
  const head = b.subarray(0, 8192)
  if (!marked && (head.includes(0) || head.reduce((n, x) => n + (x < 9 || (x > 13 && x < 32 && x !== 27) ? 1 : 0), 0) > head.length / 50)) return null
  const text = decode(b.subarray(0, MAX_TEXT * 2)).replace(/^\ufeff/, '')
  if (/^\s*(<!doctype html|<html|<(head|body|table|meta)\b)/i.test(text)) return { text: htmlText(text), about: 'web page' }
  return { text: text.replace(/\r\n?/g, '\n').trimEnd(), about: '' }
}

function problem(e: unknown, name: string): Error {
  const why = e instanceof Unreadable ? e.why : 'damaged'
  return new Error({
    password: `“${name}” is locked with a password. Save a copy without one, then attach that.`,
    damaged: `“${name}” couldn’t be opened. It may be damaged or not finished downloading.`,
    big: `“${name}” is too big to open here. Try a smaller part of it.`,
    empty: `“${name}” has no words Drift can read.`,
    unknown: `Drift can’t read what’s inside “${name}”. Save it as a PDF or a picture, then attach that.`,
  }[why])
}

export async function openFile(file: File, can: { photos: boolean; voiceSeconds: number; wordsOnly?: boolean }): Promise<Opened> {
  const name = file.name.slice(-80) || 'File'
  const type = file.type
  const base = { name, cut: false }
  if (!file.size) throw problem(new Unreadable('empty'), name)
  const wordless = () => new Error(`“${name}” has no words Drift can keep. Projects take documents, spreadsheets and other files with text. Add pictures and recordings in a chat instead.`)
  if (can.wordsOnly && (PICTURE.test(name) || SOUND.test(name) || VIDEO.test(name) || /^(image|audio|video)\//.test(type))) throw wordless()
  if (PICTURE.test(name) || (type.startsWith('image/') && !/\.\w+$/.test(name))) {
    if (!can.photos) throw new Error('Photos aren’t available right now.')
    return { ...base, about: 'photo', photo: await photoFrom(file, name) }
  }
  const video = VIDEO.test(name) || type.startsWith('video/')
  if (video || SOUND.test(name) || type.startsWith('audio/')) {
    const { soundFrom, stillFrom } = await import('./media.ts')
    const [sound, photo] = await Promise.all([can.voiceSeconds ? soundFrom(file, can.voiceSeconds) : null, video && can.photos ? stillFrom(file, name) : null])
    if (!sound && !photo) throw new Error(video ? `This browser can’t play “${name}”. Try an MP4 video.` : can.voiceSeconds ? `Drift couldn’t hear anything in “${name}”. Try an MP3, M4A or WAV recording.` : 'Drift can’t listen to recordings right now.')
    return { ...base, about: video ? 'video' : 'recording', photo: photo ?? undefined, sound: sound ?? undefined, cut: !!sound?.cut,
      note: video ? `Drift can’t watch a whole video. It gets ${[photo && 'one picture from it', sound && 'the words spoken in the first minute'].filter(Boolean).join(' and ')}.` : sound?.cut ? 'Only the first minute of the recording is used.' : undefined }
  }
  if (file.size > MAX_DOCUMENT_BYTES) throw problem(new Unreadable('big'), name)
  let scan = false
  try {
    const b = new Uint8Array(await file.arrayBuffer())
    const head = new TextDecoder('latin1').decode(b.subarray(0, 1024))
    if (head.includes('%PDF-')) {
      const got = await (await import('./pdf.ts')).pdf(b, name)
      if (!got.photo) return { ...base, about: got.about, text: got.text.slice(0, MAX_TEXT), cut: got.short || got.text.length > MAX_TEXT }
      scan = true
      if (!can.photos) throw new Unreadable('empty')
      return { ...base, about: got.about, photo: got.photo, note: `“${name}” is a scan, so Drift will look at a picture of ${got.about === '1 page' ? 'it' : 'page 1 only'}.` }
    }
    const got = await documentText(b, name)
    if (!got) throw new Unreadable('unknown')
    if (got.photo && can.photos) return { ...base, about: got.about, photo: await photoFrom(new Blob([got.photo as BlobPart]), name), note: `Drift can only see a picture of the first page of “${name}”. For all of it, export it as a PDF.` }
    if (!got.text.trim()) throw new Unreadable('empty')
    return { ...base, about: got.about, text: got.text.slice(0, MAX_TEXT), cut: got.text.length > MAX_TEXT }
  } catch (e) { throw can.wordsOnly && (scan || (e instanceof Unreadable && e.why === 'empty')) ? wordless() : problem(e, name) }
}
