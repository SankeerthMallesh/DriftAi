#!/usr/bin/env node
/**
 * Reads a deployed Drift site's PUBLIC build settings from its JavaScript, so a fresh build can be
 * made to match it: Google sign-in client ID, API base URL, and which optional features are on.
 * Prints JSON. Reads only public files that every visitor downloads.
 *
 *   node scripts/live-settings.mjs https://driftai.pages.dev
 */
const base = (process.argv[2] ?? 'https://driftai.pages.dev').replace(/\/+$/, '')
const get = async path => {
  const r = await fetch(base + path, { redirect: 'follow' })
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`)
  return r.text()
}

const html = await get('/')
const queue = [...new Set(html.match(/\/assets\/[A-Za-z0-9_.-]+\.js/g) ?? [])]
const seen = new Set()
const files = []
while (queue.length && seen.size < 150) {
  const p = queue.shift()
  if (seen.has(p)) continue
  seen.add(p)
  let js
  try {
    js = await get(p)
  } catch {
    continue
  }
  if (/^\s*</.test(js)) continue // SPA fallback page, not a script
  files.push({ name: p.split('/').pop(), js })
  for (const m of js.match(/assets\/[A-Za-z0-9_.-]+\.js/g) ?? []) if (!seen.has('/' + m)) queue.push('/' + m)
}
const all = files.map(f => f.js).join('\n')
const gcid = (all.match(/\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/) ?? [''])[0]
const out = {
  base,
  scripts: files.length,
  googleClientId: gcid,
  usesGoogleSignIn: /accounts\.google\.com\/gsi/.test(all) || /accounts\.google\.com\/gsi/.test(html),
  apiUrl: /https:\/\/driftai-api\.fly\.dev/.test(all) ? 'https://driftai-api.fly.dev' : '',
  siteBuilder: files.some(f => /^SiteBuilder-/.test(f.name)),
  dictation: /blocked the microphone/.test(all),
  hasDriftIntelligence: /Use free (on-device|Drift) AI|Choose AI/.test(all) && /\/api\/intelligence\/ai/.test(all),
}
console.log(JSON.stringify(out))
