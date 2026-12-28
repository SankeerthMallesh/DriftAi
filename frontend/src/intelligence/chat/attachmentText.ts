import { MAX_CHARS } from './contract.ts'

export const MAX_CSV_BYTES = 16_000
export function appendEditableText(draft: string, input: string): string {
  const value = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!value.trim() || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) throw new Error('This text is empty or contains unsupported characters.')
  const next = draft + (draft && !draft.endsWith('\n') ? '\n\n' : '') + value
  if (next.length > MAX_CHARS) throw new Error('This text will not fit in the message. Choose fewer rows or shorten the draft; nothing was removed.')
  return next
}
export function readCsvText(name: string, bytes: Uint8Array): string {
  if (!/\.csv$/i.test(name) || bytes.length > MAX_CSV_BYTES) throw new Error('Choose a CSV file smaller than 16 KB.')
  let value: string
  try { value = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw new Error('Choose a UTF-8 CSV file.') }
  return appendEditableText('', value)
}
