// Shrinks engine.js into the one fixed script a finished site may carry, and records its fingerprint.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { minify } from 'vite'
const sha = x => createHash('sha256').update(x).digest('base64')
const src = readFileSync(new URL('./engine.js', import.meta.url), 'utf8')
const { code, errors } = await minify('engine.js', src, { compress: true, mangle: true })
if (errors?.length) throw new Error(JSON.stringify(errors))
const small = code.trim().replace(/;$/, '').replace(/\n\s+/g, '')
if (small.includes('</script')) throw new Error('the script would end itself early')
writeFileSync(new URL('../src/intelligence/site/solidScript.ts', import.meta.url), `/** Built from solids/engine.js by "npm run build:solids". Don't edit by hand. */
export const SOLID_SOURCE_SHA256 = '${sha(src)}'
export const SOLID_SCRIPT_SHA256 = '${sha(small)}'
export const SOLID_SCRIPT = ${JSON.stringify(small)}
`)
console.log(small.length, 'characters')
