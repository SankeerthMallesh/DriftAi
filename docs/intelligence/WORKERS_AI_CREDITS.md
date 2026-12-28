# Workers AI advisors, website builder and trial credits

Status on 2026-12-23: written in a separate copy, **switched off by default, not deployed, and never
run against a live model**. No screen uses it yet.

## Contents

1. API contract
2. Connecting the screens
3. Credits and the shared budget
4. Models
5. Known limits
6. Turning it on, and rolling back
7. Checking answer quality

## 1. API contract

One route: `/api/intelligence/ai` (`frontend/functions/api/intelligence/ai.js`). The typed browser
client is `frontend/src/intelligence/workersAi.ts`; use that instead of calling the route by hand.

### GET: what is available

```ts
{
  ok: true, ready: boolean, reasons: string[],        // reasons name missing settings, never values
  consentVersion: 'drift-workers-ai-consent-1',
  advisors: [{ id: 'team' | BotId, role, covers, avatar: BotId }],   // team first, then the eight
  models: [{ id, label, note, available, credits: { advisor: {easy, medium, hard}, site: {…} } }],
  shared: { state: 'ok' | 'low' | 'used_up', resetsAt },
  autoCredits: { advisor: { easy, medium, hard }, site: {…} },   // each: { usual, most } or null
  shortReply: number,                                  // what a question or short answer costs
  trial: { grant, expiryDays, reset: 'none' | 'monthly' },
  signedIn: boolean, signInCheckFailed: boolean,
  credits: null | { grant, used, remaining, expired, expiresAt, resetsAt }   // null when signed out
}
```

`autoCredits` is what the `auto` model costs for each kind of work: `usual` is its first choice of
model, `most` the dearest of the models it may fall back to when the first is busy. `null` means no
model can do that work right now.

When switched off it returns `ready: false` with empty lists.

### POST: one answer

Same origin only, with the headers `content-type: application/json` and
`x-drift-request: intelligence`, and the existing sign-in cookie.

| Field | Business chat | Website chat |
|---|---|---|
| `requestId` | 8 to 64 of `A-Z a-z 0-9 _ -`, new for every send | same |
| `task` | `'advisor'` | `'site'` |
| `advisor` | `'auto'`, `'team'` or a bot id | leave out |
| `hasSite` | leave out | `true` when editing, `false` for a new site |
| `repairOf` | leave out | optional: `requestId` of a paid draft, for one free correction |
| `model` | `'auto'` or a model id | same |
| `difficulty` | `'auto'`, `'easy'`, `'medium'`, `'hard'` | same |
| `consentVersion` | from GET | same |
| `maxCredits` | the most this may cost, as shown to the person | same |
| `messages` | 1 to 12, newest last and from the user, 16,000 bytes in total | same, 40,000 bytes |

A message is `{ role: 'user' | 'assistant', content }`. In the business chat an assistant message may
also carry `advisor`, saying who wrote it. Unknown fields and `system` messages are refused.

Success (200):

```ts
{
  ok: true, text, requestId, difficulty,
  model, modelLabel, switchedFrom: null | string,     // set when auto used the backup model
  switchedFromLabel: null | string,                   // that first model's display name
  origin: 'free_cloud_ai', engine: 'workers_ai', finishReason: 'stop' | 'length',
  // business chat only:
  advisor: 'team' | BotId, advisorRole, avatar: BotId, chosenBy: 'you' | 'topic' | 'follow_up' | 'general',
  credits: { price, charged, grant, used, remaining, expired, expiresAt, resetsAt }
}
```

For the website chat, `text` is the builder's JSON turn, already checked for shape. The browser must
still run `runBuilderTurn`'s own checks.

Failure: `{ ok: false, error, message, credits? }`. `message` is ready to show.

| Status | `error` |
|---|---|
| 401 | `sign_in_required` |
| 403 | `forbidden`, `consent_required` |
| 409 | `duplicate`, `price_changed` (has `credits.price`; ask the person, then resend), `repair_not_allowed` |
| 413 | `too_large` |
| 422 | `invalid` (has `fields`) |
| 429 | `credits_used_up`, `credits_expired`, `shared_limit`, `personal_daily_limit`, `busy`, `too_fast`, `try_again` |
| 502 | `invalid_output`, `failed` |
| 503 | `not_configured`, `sign_in_check_failed`, `ledger_unavailable`, `model_unavailable`, `busy_provider` |
| 504 | `timeout` |

### Who answers in the business chat

- **Auto** (default): the board's existing `route()` picks the specialist from the message. A follow-up
  with no topic of its own stays with the last speaker. Anything general goes to the team assistant.
  These are fixed rules, so routing costs no credits. It can misread unusual wording.
- **Picked by hand**: always that advisor.
- **Team assistant** (`'team'`): its own instructions, shown with the Virtual CFO's avatar.
- Earlier replies are passed on with the speaker's role, so it stays one conversation.
- Advisors send website requests to the separate website chat.

## 2. Connecting the screens

Business chat:

```ts
const status = await fetchAiStatus()
const reply = await askBusinessChat(lines, { approved: true, maxCredits, advisor: 'auto', model: 'auto' }, signal)
```

- `lines` is the visible conversation: `{ role, content, advisor? }`. Save `reply.advisor` with each reply.
- Show `reply.advisorRole` and `reply.modelLabel` on each answer, and `creditText(credits)` near the box.
- `approved` may be true only after the person has seen that the message goes to Cloudflare and what it
  can cost.
- On failure show `reply.message`. Don't show a rule-based reply as if it were AI. The calculators and
  local templates are fine as a choice labelled "not AI".

Website chat: pass `new WorkersAiProvider({ approved: true, maxCredits })` as the `provider` of
`runBuilderTurn`, one new object per message. Its automatic correction uses `repairOf`, so it is free.

The landing-page website chat (`src/TemplateStudio.tsx`) is connected this way:

- `src/intelligence/ui/TemplateAiPanel.tsx` shows the model list first: Auto and the models from the
  status route, each with its price range for a website (`sitePriceRange`). Signed-out people get a
  link to sign in. The person reads where messages go and what they cost, then turns a model on.
- `src/intelligence/workersAiTurn.ts` remembers the choice for the tab. `maxCredits` is the top of the
  range that was on screen. Each reply says how many credits it used and how many are left, from
  what the server reported. When the server did not say, no count is shown.
- The ceiling is for the whole message, not for one call. A message can be two paid calls: a short
  reply that Drift's checks turn down (1 credit), then the draft. So the top of the range on screen is
  the dearest draft plus one short reply, and `WorkersAiProvider` sends each later call only what is
  left of the ceiling. The server refuses a call that would pass it before anything is sent.
- `src/intelligence/templateBridge.ts` sends the message. A failed answer is shown as it is. It is
  never retried on Drift Cloud AI or the on-device model. When credits run out, the sign-in ends or
  the price changes, this AI switches off and the screen opens the choices again.
- One cloud AI at a time: turning this on turns Drift Cloud AI off, and the other way round.
- "Change AI" by the send button opens the choices without changing anything. The person turns
  another AI on, turns the current one off, or keeps it.
- The reply never repeats the server's per-call "your credits were not used" when an earlier call of
  the same message was charged. When a paid request goes unanswered (Stop, or the connection drops)
  the server may still finish it, so the reply says "Used at least N" and no count is shown until
  the next answer.
- "Turn on" is held back when the balance can't cover a first website with that choice, counting
  one short reply for the questions Drift may ask first (`pickCheck` in `workersAi.ts`).

### The chat (`src/chat/`)

`DriftChat.tsx` is the whole chat: messages, the box, Copy, Paste, Read aloud with pause, Stop, Photo,
Camera, Attach file, Plugins, Microphone, Call and Deep think. `App.tsx` shows it in place of the
rule-based board when the status route says `ready` and `signedIn`. The other files in the folder are
its parts, and `functions/api/intelligence/transcribe.js` with `server/intelligence/workersAi/speech.js`
turns recordings into text. New optional POST fields: `photo` (a JPEG data URL, 300 KB at most) and
`spoken` (`true` on a call, for a short reply that can be read aloud).

- Nothing is sent before the person agrees on the first screen. Microphone text goes in the box to
  check; only a call sends it straight on.
- `public/_headers` must allow `camera=(self), microphone=(self)`, or both are blocked.
- Speech has its own limit of six a minute, so a call isn't stopped after three turns.
- Files are opened in the browser by `src/chat/files/` and never uploaded. `read.ts` goes by what is
  inside, not the name. Words: PDF, Word, Excel, PowerPoint (new and 1997-2003), OpenDocument, RTF, EPUB,
  emails, web pages, ZIP and any plain text. Pictures: photos, scanned PDFs (page 1), Pages, Numbers and
  Keynote (their saved preview). Recordings and videos: the first minute of speech, plus one still.
- One message has room for 8,000 bytes of a file. From a longer one, `passages()` sends the start and
  the parts that share the most words with the question, and tells the AI it isn't the whole file.
- Past chats are kept by `src/chat/history.ts` in IndexedDB (`drift-chats`), per account, latest 100, only
  after an answer arrives. A refresh reopens the tab's chat; a new visit starts fresh. The server stores none.
- Each chat is one conversation. The advisor can change part way through. `src/chat/open.ts` keeps chats that
  are open, so an answer still arrives after moving away. Projects group chats, and `withProject()` adds the
  project's background to the newest message only.
- A project holds up to 20 files. Only their words are kept, in the `files` store, so photos, scans and
  recordings are turned away. Each message carries up to 6,000 bytes of them, chosen by `pick()` from the
  words in the question and the one before it. `used` on an answer lists the files that parts were sent from.
- The newest message also carries, when they fit: what the owner asked Drift to remember (`about.ts`), their
  Workspace numbers (`numbers.ts`), and matching parts of older lines (`earlier()`). `numbers.ts` works out
  changes named in the question ("raise prices 10%") with Drift's own calculator, so the AI doesn't do the sum.
  Small talk carries no numbers, and "My numbers" under the box switches them off. The server adds the date.
- `MAX_DEEP_MESSAGE` keeps Deep think inside one person's daily neurons; a larger message would be refused.
- "How can I raise…", "should I…" and similar questions are medium, not easy, so the stronger model answers.
- "Try again" and editing replace the last pair (`replaces`) and are charged as a new answer.
- `markdown.ts` reads simple formatting and `Rich.tsx` shows it as text only: no links, images or HTML.
- Answers arrive whole, not word by word. Streaming needs checking against the real models first.
- PDFs use `pdfjs-dist` (Apache 2.0), loaded only when needed. `vite.config.ts` copies its letter tables
  and picture decoders to `dist/pdf/`.

Files to bring over together:

- `frontend/functions/api/intelligence/ai.js` and `image.js`
- `frontend/server/intelligence/workersAi/` (six files), and `transcribe.js` next to `ai.js`
- `frontend/src/chat/`, `frontend/public/_headers` and `frontend/tests/intelligence/chat.test.ts`
- `frontend/server/intelligence/freeCloudDeps.js` and `freeChat.js`
- `frontend/src/intelligence/workersAi.ts` and `workersAiTurn.ts`
- `frontend/tests/intelligence/workersai.test.ts`, `frontend/scripts/check-zero-spend.mjs`, and these docs

They need `route()` and `BOTS` from `src/fallbackBots.ts`, and the builder files in
`src/intelligence/site/`. `freeChat.js` also changed on `skydive/frontend-handoff`: merge it, don't
overwrite it.

## 3. Credits and the shared budget

**Credits** are what one signed-in person can spend. **Neurons** are what Cloudflare counts for the
whole account: 10,000 a day free, resetting at 00:00 UTC.

The owner confirmed the first three rules on 2026-12-24: 60 credits, 30 days, no refill. The prices are
still our own choice, to revisit once real usage has been measured.

| Rule | Value | Setting |
|---|---|---|
| How many | 60 credits: about 60 easy, 20 medium or 12 hard advisor answers, or 6 websites, on Auto | `DRIFT_CREDITS_GRANT` |
| When they end | 30 days after the first use | `DRIFT_CREDITS_EXPIRY_DAYS` (`0` = never) |
| Refill | none | `DRIFT_CREDITS_RESET` = `monthly` for a new grant on the 1st, UTC |
| Price | fixed per answer, shown first, about 1 credit per 40 neurons of typical use | in `models.js` |
| Website question or answer instead of a draft | 1 credit | in `credits.js` |

Other limits: one answer at a time per person, six a minute, 1,500 neurons a day per person, and 9,000
a day in total. Pictures stop when the day's total reaches 3,500 (`DRIFT_IMAGE_DAILY_CEILING`), because
they need no sign-in.

Every call reserves credits and its worst-case neurons in one database transaction, before the model is
called. Afterwards:

| What happened | Credits | Neurons |
|---|---|---|
| Usable answer | charged | reported usage, or the full estimate if none is reported |
| Refused by Cloudflare before running (limit, busy, retired, too large) | refunded | 0 |
| Empty, cut-off or unusable website draft | refunded | reported usage or full estimate |
| Timeout or unknown error | refunded | full estimate |
| Server stopped halfway | back after 10 minutes | full estimate |

The database holds hashed account ids, times, model names and amounts. It never holds messages.

## 4. Models

From Cloudflare's pricing and model pages, read 2026-12-23. None was on the list of models that need a
paid plan. Credit prices are easy / medium / hard:

| Model | Advisor | Website | Notes |
|---|---|---|---|
| GPT-OSS 20B | 1 / 2 / 3 | 4 / 5 / 6 | Auto for easy work |
| GPT-OSS 120B | 2 / 3 / 5 | 6 / 10 / 13 | Auto for medium and hard work |
| Qwen2.5 Coder 32B | 3 / 4 / 6 | 9 / 14 / 17 | made for code |
| Llama 3.3 70B | 3 / 4 / 8 | 7 / 17 / 22 | the only one with documented JSON Mode; smallest context |
| Gemma 4 26B | 1 / 1 / 2 | not used | Auto for easy chat, calls and photos. Thinking switched off so “hi” is quick |
| Qwen 3.8 27B | 6 / 9 / 16 | not used | the “Deep think” button. Sees photos too, but the button is off with one |
| Whisper large v3 turbo | 1 credit per 30 seconds started | not used | speech to text, 60 seconds at most |

Added 2026-12-27 for the chat in `src/chat/`. Auto now uses Gemma 4 for easy advisor questions, and as
the backup for medium and hard ones. On the pricing page read that day, these need a paid plan and are
blocked by `check:zero-spend`: Kimi K2.6 and K2.7, GLM 5.2, 5.3 and 5.3 Flash, DeepSeek V4 and V4.1, and
Inkling 2. Cloudflare's natural voices (Aura) are allowed but cost 1,364 to 2,727 neurons per 1,000
characters, so a few long replies would use the whole day. Replies are read aloud by the browser's
own voice instead, which costs nothing.

Auto's choices come from price, context size and Cloudflare's descriptions, **not from measured
quality**. If Cloudflare says the first model is busy or retired, Auto may use the other GPT-OSS model
and says so. A model picked by hand is never replaced. `DRIFT_WORKERS_AI_MODELS` can shorten the list.

`llama-3.1-8b` was removed from the older route: Cloudflare retired it on 2026-05-30.

## 5. Known limits

- **The account-wide cap can't be fully guaranteed.** Drift counts only its own calls. Anything else on
  the account that uses Workers AI is invisible to it. On Workers Free, going over simply fails, and
  Drift then stops until 00:00 UTC. On a paid plan it could be billed, so the plan must be Workers Free.
- GPT-OSS's reply format isn't documented. Three likely shapes are read; any other gives a refunded
  `invalid_output`.
- GPT-OSS's hidden reasoning counts as output. No documented setting turns it down, so it gets extra room.
- One person can make several Google accounts and get several trials.
- Sign-in lasts an hour, because the session is Google's own sign-in token. It is checked on Cloudflare
  against Google's public keys (`frontend/server/auth/`), with no other server. It needs
  `GOOGLE_CLIENT_ID` set on the Pages project (the same public value the pages are built with).
  Without that setting the AI is off: the status route says `ready: false` and lists
  `sign_in_not_configured`, and `/api/auth-session` answers 503 to a sign-in or to a session check that
  carries a cookie. If the setting is there but Google's
  keys can't be read, the status stays `ready` with `signInCheckFailed: true`, and a question is
  answered 503 `sign_in_check_failed` with no credits used. In both cases nobody is treated as signed in.
- The other `/api/*` addresses (saved calendar, server-side sums) used to be passed on to the old Fly
  server, which is gone. They now answer "offline" (503) on Cloudflare at once and nothing is sent
  anywhere, so no sign-in cookie, account ID or business figure leaves the site. The pages use their
  built-in versions, as they already did while that server was down. Calendar entries saved on the
  old server are out of reach.
- An answer that runs across midnight UTC is counted on the day it started.
- The earlier failed live builder test is **not explained**. It used the older route, which this doesn't change.

## 6. Turning it on, and rolling back

Target: Cloudflare Pages project `driftai`, production branch `main`. Steps 1 to 4 were done on
2026-12-24 and the route reports `ready`. Step 5 has not been done: no real answer has been tested,
because sign-in was down (the Fly server that used to check it is gone).

1. Confirm in the dashboard that the account is on **Workers Free** and that no payment upgrade applies.
2. Confirm the `AI` and `DRIFT_USAGE_DB` bindings exist. New tables are created on first use; the
   existing `drift_ai_usage` table keeps its format.
3. Set `DRIFT_WORKERS_AI_ENABLED` = `true`, `DRIFT_CLOUD_FREE_PLAN_VERIFIED` = `true` (only after step 1),
   and `DRIFT_CLOUD_POLICY_EXPIRES_AT` to a review date. Leave `DRIFT_MAX_AI_SPEND` unset or `0`.
   There is no API key to add.
4. Deploy, then open `/api/intelligence/ai`. `ready` should be `true`; otherwise `reasons` says why.
   `GOOGLE_CLIENT_ID` must also be set, or `ready` is `false` (see section 5). Set it before
   deploying, to exactly the value the pages are built with (`VITE_GOOGLE_CLIENT_ID`): if the two
   differ, every sign-in is refused. Nothing can check that from outside; one real sign-in does.
   Deploy from `frontend/` so Wrangler finds `functions/`; its output must say
   "Compiled Worker successfully".
5. Sign in and send one question per model, then compare Drift's count with the Workers AI dashboard.

**Roll back:** set `DRIFT_WORKERS_AI_ENABLED` to `false` and redeploy. Pictures and local templates keep
working. The new tables can stay. Restoring an earlier deployment in Pages also turns this off, but
deployments from before sign-in moved to Cloudflare have no working sign-in (they ask the old Fly
server), so use that only as a short stop-gap and fix forward.

## 7. Checking answer quality

Not done: it needs live calls, which use the shared free budget. Suggested check, about 3,700 neurons
in total. That is over one person's daily limit of 1,500, so spread it over three days:

- **Advisors:** one question per advisor on GPT-OSS 20B, then repeat three of them on each other model.
  Include one with a missing number, one saying "don't change prices", and one asking for something
  outside the role. Score 0 to 2 for: correct sums, nothing invented, constraint kept, useful next step,
  right length.
- **Websites:** the same bakery brief once on each model. Record whether the draft was usable first time,
  whether it invented facts, credits, neurons and seconds.
- Change Auto in `models.js` only if the scores support it, and add the results here with the date.
