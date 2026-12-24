// Free AI pictures for Drift sites (Workers AI FLUX schnell, free allocation, shared D1 ledger).
// OFF (503) until every gate in server/intelligence/freeImage.js passes.
import { json } from '../../../server/intelligence/freeChat.js'
import { d1Limiter, imageLimits } from '../../../server/intelligence/freeCloudDeps.js'
import { handleFreeImage } from '../../../server/intelligence/freeImage.js'

// handleFreeImage checks every gate, including that the usage database exists, before using this.
export const onRequestPost = ({ request, env }) => handleFreeImage(request, env, env.DRIFT_USAGE_DB ? { limiter: d1Limiter(env.DRIFT_USAGE_DB, imageLimits(env)) } : {})
export const onRequest = () => json(405, { ok: false, error: 'method_not_allowed' })
