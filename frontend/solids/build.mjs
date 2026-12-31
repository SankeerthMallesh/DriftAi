// Joins and shrinks core.js, film.js and engine.js into the one fixed script a finished site may carry, and records its fingerprint.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
const sha = x => createHash('sha256').update(x).digest('base64')
const src = ['core', 'film', 'engine'].map(x => readFileSync(new URL(`./${x}.js`, import.meta.url), 'utf8')).join('')
const made = await build({ configFile: false, publicDir: false, logLevel: 'error', build: { write: false, minify: 'oxc', target: 'es2022', rollupOptions: { input: fileURLToPath(new URL('./engine.js', import.meta.url)), output: { format: 'iife' } } } })
const code = [made].flat()[0].output[0].code
const small = code.trim().replace(/;$/, '').replace(/\n\s+/g, '')
if (small.includes('</script')) throw new Error('the script would end itself early')
writeFileSync(new URL('../src/intelligence/site/solidScript.ts', import.meta.url), `/** Built from solids/ by "npm run build:solids". Don't edit by hand. */
export const SOLID_SOURCE_SHA256 = '${sha(src)}'
export const SOLID_SCRIPT_SHA256 = '${sha(small)}'
export const SOLID_SCRIPT = ${JSON.stringify(small)}
`)
console.log(small.length, 'characters')
