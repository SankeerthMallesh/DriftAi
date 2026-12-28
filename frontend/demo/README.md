# Private demo

The real app, built for a private claude.ai page. `server.ts` stands in for Drift's server: it signs in a
guest and answers with Claude through the page, using Drift's own advisor instructions. Nothing here is
part of the live site. Build: `npx vite build --config demo/vite.config.ts` (writes `demo/dist`).

Differences: no voice typing or calls, saving stays in the browser, and answers show Claude, not the
models the real site uses. So it shows how the chat works, not how good Drift's own AI is.
