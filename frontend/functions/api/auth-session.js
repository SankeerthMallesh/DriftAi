// Sign in, sign out and "who is signed in". The Google sign-in is checked here on Cloudflare
// (server/auth/googleIdToken.js); no other server is involved. Needs GOOGLE_CLIENT_ID to be set,
// and answers 503 until it is.
import { handleAuthSession } from '../../server/auth/session.js'

export const onRequest = context => handleAuthSession(context.request, context.env, { waitUntil: p => context.waitUntil?.(p) })
