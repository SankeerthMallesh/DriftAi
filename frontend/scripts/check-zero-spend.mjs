#!/usr/bin/env node
// Build guard for Drift Intelligence's zero-spend policy. Fails the build if a paid provider SDK,
// provider endpoint, provider key name, AI Gateway, or a legacy paid Drift route appears in the
// intelligence code, or if a paid model SDK is added to the frontend dependencies.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const scanDirs = ['src/intelligence', 'server/intelligence', 'server/auth', 'server/connect', 'server/saved', 'server/billing', 'src/billing', 'functions/api']
const FORBIDDEN = [
  [/\bopenai\b/i, 'OpenAI'],
  [/anthropic/i, 'Anthropic'],
  [/generativelanguage|googleapis\.com\/.*gemini|\bgemini\b/i, 'Gemini'],
  [/api\.groq|together\.(ai|xyz)|api\.mistral|cohere\.(ai|com)|openrouter|replicate\.com|fireworks\.ai|deepinfra/i, 'hosted inference provider'],
  [/gateway\.ai\.cloudflare|AI_GATEWAY|aig_/i, 'Cloudflare AI Gateway'],
  [/\/client\/v4\/accounts\/[^/]+\/ai\/run|api\.cloudflare\.com/i, 'Workers AI REST API (token routing)'],
  [/_API_KEY|API_TOKEN|Bearer\s/i, 'API key or token use'],
  // Pricing page, read 2026-12-23: these need Workers Paid or prepaid credits.
  [/@cf\/(?:moonshotai\/kimi-k2|zai-org\/glm-5|deepseek-ai\/deepseek-v4|thinkingmachines\/)/i, 'Workers AI model that needs a paid plan'],
  [/\/api\/bots\/chat|\/api\/decision-brief/, 'legacy paid Drift AI route'],
  [/huggingface\.co\/(api\/)?inference|api-inference\.huggingface|router\.huggingface/i, 'Hugging Face hosted inference'],
]
// The ONE reviewed free-plan cloud adapter. It may name the Groq endpoint, its key binding and the
// gpt-oss model id; every other rule still applies to it, and nothing else may name them.
// The only files allowed to call a hosted model, each on a FREE plan that can't bill: each must
// check its owner's no-billing attestation, treat 429 as "free allowance used up", read its key
// from a server secret, and talk to exactly its own host.
const FREE_PLAN_ADAPTERS = {
  'server/intelligence/groqFree.js': { allowed: ['OpenAI', 'hosted inference provider', 'API key or token use'], must: [/DRIFT_GROQ_NO_CARD_CONFIRMED/, /status === 429/, /GROQ_FREE_KEY/], hosts: ['https://api.groq.com', 'https://drift-cloud-limit.invalid'] },
  'server/intelligence/geminiFree.js': { allowed: ['Gemini', 'API key or token use'], must: [/DRIFT_GEMINI_NO_BILLING_CONFIRMED/, /status === 429/, /GEMINI_FREE_KEY/], hosts: ['https://generativelanguage.googleapis.com'] },
  // Not a model, and money comes in, not out: customers pay for a Drift plan at Stripe. Nothing here can buy or call AI.
  'server/billing/stripe.js': { allowed: ['API key or token use'], must: [/DRIFT_BILLING/, /STRIPE_WEBHOOK_SECRET/], hosts: ['https://api.stripe.com'] },
  // Not a model: the person's own Notion or Google Calendar, read with the key they granted. No other host.
  'server/connect/providers.js': { allowed: ['API key or token use'], must: [/DRIFT_NOTION_CLIENT_SECRET/, /DRIFT_GOOGLE_CALENDAR_CLIENT_SECRET/], hosts: ['https://api.notion.com', 'https://accounts.google.com', 'https://oauth2.googleapis.com', 'https://www.googleapis.com'] },
}
const PAID_PACKAGES = /^(openai|@anthropic-ai\/.*|@google\/generative-ai|@google\/genai|ai|@ai-sdk\/.*|groq-sdk|cohere-ai|@mistralai\/.*|replicate|together-ai)$/

const problems = []
function walk(dir) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) {
      // Three reviewed Workers AI models carry their maker's name in the id. They run on Cloudflare's
      // free allocation (pricing page, read 2026-12-27). Only these exact ids pass.
      const text = readFileSync(p, 'utf8').replace(/@cf\/openai\/(?:gpt-oss-(?:20b|120b)|whisper-large-v3-turbo)(?![\w-])/g, '@cf/reviewed-free-model')
      const rel = relative(root, p).split('\\').join('/')
      const adapter = FREE_PLAN_ADAPTERS[rel]
      for (const [re, label] of FORBIDDEN) if (re.test(text) && !(adapter && adapter.allowed.includes(label))) problems.push(`${rel}: ${label}`)
      if (adapter) {
        for (const re of adapter.must) if (!re.test(text)) problems.push(`${rel}: free-plan safeguard missing (${re})`)
        const hosts = text.match(/https:\/\/[a-z0-9.-]+/gi) ?? []
        for (const h of hosts) if (!adapter.hosts.includes(h)) problems.push(`${rel}: unexpected host ${h}`)
      }
    }
  }
}
for (const d of scanDirs) walk(join(root, d))

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) if (PAID_PACKAGES.test(name)) problems.push(`package.json: paid model SDK "${name}"`)

if (problems.length) {
  console.error('Zero-spend check FAILED:\n  ' + problems.join('\n  '))
  process.exit(1)
}
console.log(`Zero-spend check passed (${scanDirs.join(', ')}; package.json).`)
