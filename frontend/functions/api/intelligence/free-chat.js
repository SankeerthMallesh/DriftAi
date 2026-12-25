// Free cloud AI route. Two free-only engines, chosen on Cloudflare with DRIFT_CLOUD_PROVIDER:
//   groq  → gpt-oss-120b on Groq's FREE plan (no payment method; over-limit is HTTP 429, never a bill),
//           with Google's free tier as the backup when its key is set (setup: scripts/drift-cloud-setup.sh)
//           setup: docs/intelligence/CLOUD_SETUP.md
//   else  → Workers AI free allocation with a D1 ledger; setup: docs/intelligence/FREE_CLOUD_SETUP.md
// Both stay OFF (503 "not_configured") until every gate passes.
import { handleFreeChat, json } from '../../../server/intelligence/freeChat.js'
import { freeCloudDeps } from '../../../server/intelligence/freeCloudDeps.js'
import { cloudChainSelected, handleCloudChat } from '../../../server/intelligence/cloudChain.js'

export const onRequestPost = context => {
  const { request, env } = context
  return cloudChainSelected(env) ? handleCloudChat(request, env) : handleFreeChat(request, env, freeCloudDeps(env, undefined, { waitUntil: p => context.waitUntil(p) }))
}
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
