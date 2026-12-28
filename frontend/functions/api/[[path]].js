// Every /api/ address that has no route of its own lands here.
//
// Saving lives in calendar/ and plan.js; the calculators run in the browser.
//
// These used to be passed on to a separate Drift API server. That server is gone, so nothing is
// passed on any more: no request body, header or cookie leaves this site, and nothing from another
// host is ever served under this site's address. The pages already fall back to their built-in
// versions on any failed answer (src/api.ts), so this answers at once instead of waiting on a dead
// host. To bring a server back, restore the earlier version of this file from git history and
// keep cookies and Authorization out of what it forwards.
const BODY = JSON.stringify({ ok: false, error: 'api_offline', message: 'The Drift API server is offline. The pages use their built-in versions.' })

export function onRequest() {
  return new Response(BODY, {
    status: 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}
