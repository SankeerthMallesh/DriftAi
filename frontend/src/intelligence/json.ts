/**
 * Untrusted JSON intake. Caps size before JSON.parse, refuses prototype-pollution keys, bounds
 * depth, refuses control and bidi-override characters. Returns plain null-prototype-free data.
 */
import { LIMITS } from './contracts.ts'

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string }

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
// C0 controls except \n and \t; DEL; C1; bidi embedding/override/isolate; zero-width joiners used for spoofing.
const BAD_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200B-\u200D\uFEFF]/

export function hasBadChars(s: string): boolean {
  return BAD_CHARS.test(s)
}

/** Accept bare JSON, JSON wrapped in a single ```json fence (small models often add one), or,
 *  when no grammar constrained the output, one JSON object with a short line of text around it. */
export function extractJsonText(raw: string): string {
  const t = raw.trim()
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/i.exec(t)
  if (fence) return fence[1].trim()
  if (t.startsWith('{')) return t
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  // Only a short preamble/epilogue is tolerated; anything longer is treated as not JSON.
  if (start > 0 && start <= 200 && end > start && t.length - 1 - end <= 200) return t.slice(start, end + 1)
  return t
}

/** Most punctuation a mend may add or drop. More than this is a broken answer, not a slip. */
const MAX_MEND = 3

/**
 * Small models finish a good answer and then slip on the last brackets: a stray quote after the
 * final brace, one brace too many, one missing (all seen on a real GPU). This fixes punctuation
 * OUTSIDE strings only, at most MAX_MEND marks, so it can never add, drop or change a word. Returns
 * null when the text is anything worse, such as an answer that stops inside a string or after a
 * comma. The result still goes through every check a clean answer does.
 */
export function mendJsonText(text: string): string | null {
  if (!text.startsWith('{')) return null
  let out = ''
  const open: string[] = []
  let inString = false
  let fixes = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      out += c
      if (c === '\\') out += text[++i] ?? ''
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']')
    else if (c === '}' || c === ']') {
      if (open[open.length - 1] !== c) {
        if (++fixes > MAX_MEND) return null
        continue
      }
      open.pop()
      // The object is whole. Only a little stray punctuation may follow it, never more content.
      if (!open.length) return /^[\s"'`}\],;.]{0,12}$/.test(text.slice(i + 1)) ? out + c : null
    }
    out += c
  }
  if (inString || !/[}\]]\s*$/.test(out) || fixes + open.length > MAX_MEND) return null
  return out + open.reverse().join('')
}

export function safeParseJson(raw: string, maxBytes: number = LIMITS.maxRawOutputBytes, maxDepth: number = LIMITS.maxJsonDepth): ParseResult {
  if (new TextEncoder().encode(raw).length > maxBytes) return { ok: false, error: `output larger than ${maxBytes} bytes` }
  const text = extractJsonText(raw)
  if (!text.startsWith('{')) return { ok: false, error: 'output is not a JSON object' }
  const parse = (t: string): unknown => JSON.parse(t, (key, v) => {
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`forbidden key ${key}`)
    return v
  })
  let value: unknown
  try {
    value = parse(text)
  } catch (e) {
    const error = e instanceof Error ? e.message : 'invalid JSON'
    const mended = e instanceof SyntaxError ? mendJsonText(text) : null
    if (mended === null) return { ok: false, error }
    try {
      value = parse(mended)
    } catch {
      return { ok: false, error }
    }
  }
  const problem = walk(value, 0, maxDepth)
  return problem ? { ok: false, error: problem } : { ok: true, value }
}

function walk(v: unknown, depth: number, most: number): string | null {
  if (depth > most) return 'JSON nested too deeply'
  if (typeof v === 'string') return hasBadChars(v) ? 'control or direction-override characters are not allowed' : null
  if (Array.isArray(v)) {
    for (const x of v) {
      const p = walk(x, depth + 1, most)
      if (p) return p
    }
    return null
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k) || hasBadChars(k)) return `forbidden key ${JSON.stringify(k)}`
      const p = walk(x, depth + 1, most)
      if (p) return p
    }
  }
  return null
}

// ───────── Tiny strict-schema helpers ─────────

export type Issue = string
export type Obj = Record<string, unknown>

export function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

export function onlyKeys(o: Obj, allowed: ReadonlyArray<string>, path: string, issues: Issue[]) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) issues.push(`${path}: unknown field "${k}"`)
}

export function str(o: Obj, key: string, path: string, max: number, issues: Issue[], opts: { optional?: boolean; min?: number } = {}): string | undefined {
  const v = o[key]
  if (v === undefined) {
    if (!opts.optional) issues.push(`${path}.${key}: required`)
    return undefined
  }
  if (typeof v !== 'string') {
    issues.push(`${path}.${key}: must be text`)
    return undefined
  }
  const t = v.trim()
  if (t.length < (opts.min ?? 1)) issues.push(`${path}.${key}: must not be empty`)
  if (t.length > max) issues.push(`${path}.${key}: longer than ${max} characters`)
  return t
}

export function oneOf<T extends string>(o: Obj, key: string, values: ReadonlyArray<T>, path: string, issues: Issue[], optional = false): T | undefined {
  const v = o[key]
  if (v === undefined && optional) return undefined
  if (typeof v !== 'string' || !(values as ReadonlyArray<string>).includes(v)) {
    issues.push(`${path}.${key}: must be one of ${values.join(', ')}`)
    return undefined
  }
  return v as T
}
