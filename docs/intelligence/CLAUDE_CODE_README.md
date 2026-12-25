# Drift Intelligence — hand-off for Claude Code

Read this fully before changing anything. Written 2026-12-19 by the Claude session that built the feature; updated 2026-12-20 00:15 ET.

## 0. Where things stand right now (start here)

**Update 2026-12-20 late: real AI pictures (owner: "actual images it makes").** `server/intelligence/freeImage.js` + route `functions/api/intelligence/image.js`: Workers AI `@cf/black-forest-labs/flux-1-schnell`, 4 steps, **free allocation only**. Gates: `DRIFT_FREE_IMAGES_ENABLED`, `DRIFT_CLOUD_FREE_PLAN_VERIFIED`, `DRIFT_CLOUD_POLICY_EXPIRES_AT`, `AI` binding, and the D1 ledger `DRIFT_USAGE_DB` (reserves `NEURONS_PER_IMAGE`=58 before each call; shared global cap with the Workers AI text route). The prompt comes from the site's `photo` fields (new, ≤160 chars, on hero/text/steps/cta and card items) + a fixed style and "no text" suffix; simple block list. Browser: `src/intelligence/images.ts` (two at a time, re-encodes every picture to ≤ ~400 KB WebP/JPEG 4:3, caches by prompt), `templateBridge.aiPictures()` → the chat adds pictures as a **new version** (undo = illustrations). Renderer: `renderSite(doc, images)`, `imageSlots(doc)` (max 5), only `<img class="photo" src="data:image/(webp|jpeg);base64,…">` passes `staticArtifactIssues`. `maxRenderedHtmlBytes` is 2.6 MB. Tests: `tests/intelligence/images.test.ts`. **Not yet run against real Workers AI** (needs the owner's Cloudflare setup, see `CLOUD_SETUP.md` → Images). The studio (BuilderPane) doesn't make pictures yet.

**Update 2026-12-20 evening: designed sites (renderer v2), owner asked for "Biscuit House" quality (a Foundable-built pet-sitting site).**
- Format additions (all optional, backward compatible): `highlights` (moving band), section `eyebrow`, section `art` and item `art` from the built-in illustration library (`site/illustrations.ts`, 34 trusted SVGs, palette-coloured; `guessArt()` picks one from keywords when the model names none), item `tag`/`price`/`unit`, new kinds `steps` (numbered) and `pricing` (cards | calculator), `text` layout `split` (showcase with art).
- `site/renderer.ts` v2: header with brand mark + nav + button, ticker, hero with art, rotated showcase cards, picture cards with tags and prices, numbered steps, price calculator, FAQ accordion, dark closing block, footer. Layout classes are prefixed `l-` (a bare `cards`/`rows` class used to clash with component classes).
- The calculator is the **only** script a site may contain: fixed text `CALC_SCRIPT`, allowed by CSP **hash** `CALC_SCRIPT_SHA256` (test checks they match). Previews of AI drafts use `sandbox="allow-scripts"` (no same-origin), template pages keep `sandbox=""`.
- Prices: only ones the person typed (`dataIssues`), and must look like `$65`/`Free`.
- On-device models: `contextWindow` raised 4096 → 8192 (the libs are `cs1k`, no fixed context) and `OUTPUT_BUDGET.siteCreate` 1536 → 2048, because the richer prompt and output didn't fit. **Not yet verified on a real GPU**; the Mac smoke test will show it.
- Owner's choices: built-in illustrations (no paid image generation); look and feel plus a calculator, no payments.

**Update 2026-12-20 afternoon: Drift Cloud AI added (owner asked for "best quality for free").**
- The landing chat can now use **gpt-oss-120b on Groq's FREE plan** (no payment method on the Groq account means over-limit is HTTP 429, never a bill). Code: `server/intelligence/groqFree.js` (the only file allowed to name Groq; enforced by `check-zero-spend.mjs`). It reuses `freeChat.js`'s body validation, `SYSTEM_BY_TASK` and `builderTurnSchema(hasSite)`, so the **server** sets the prompt and format; the browser can't. Routes in `functions/api/intelligence/*` pick Groq when `DRIFT_CLOUD_PROVIDER=groq`, else Sankeerth's Workers AI route (`FREE_CLOUD_SETUP.md`). Browser: the shared `cloudProvider.ts` (`fetchCloudStatus`, per-turn `approvedForTurn`), `shared.ts` (`cloudStatus`, `setCloudOn`, `cloudTurnProvider`), `templateBridge.ts` (cloud first, falls back to on-device on quota/failure), `ui/TemplateAiPanel.tsx` (switch with disclosure), honest labels in `TemplateStudio.tsx`. The studio's BuilderPane cloud switch works with either engine.
- It's **off until the owner adds the Cloudflare variables** in `docs/intelligence/CLOUD_SETUP.md` and redeploys. Without them `/api/intelligence/capabilities` reports not ready and the UI shows only the on-device option.
- Tests: `tests/intelligence/groq.test.ts` (gates, no key leakage, 429 → quota with no retry, per-visitor cap). A browser check with a stand-in reply built a site through the whole UI. **Not yet verified against the real Groq API** (needs the key).
- Rule changes from the original brief, made at the owner's request: one free-plan provider key (a Cloudflare secret) and in the landing chat a switch with disclosure; each send is still approved for exactly the text it sends.
- The studio (signed-in "Drift Intelligence" page) is still on-device only.


- **Not deployed yet.** driftai.pages.dev still runs Sankeerth's last manual deploy (commit `d5eae73`, "Remove the inner focus outline…"). That one-line CSS change is now on GitHub `main` too (commit `88ea42d`), so deploying `main` keeps it.
- **First real-GPU run happened** (Sankeerth's MacBook Air, Apple GPU via WebGPU, Chrome; `maxBufferSize` 4 GiB, shader-f16 yes). Light model Qwen2.5 1.5B: loads in ~3 s once cached, **~8 tokens/s**, ~65 s per website attempt. Result: **0/3 websites**. Failures:
  - bike → rejected: `cta` section had `items` and no `link`; hero not first
  - bookkeeping → rejected: `services` and `faq` sections without `items`
  - pottery → capacity: the repair prompt (which re-sent the whole rejected draft) overflowed the 4096-token window
- **Fixed in `af87b27`** (not yet confirmed on a real GPU):
  - `site/schema.ts`: grammar is now **per section kind** (`anyOf` built from `KIND_RULES`), so xgrammar won't let the model put `items` on a `cta`, and it requires `items`/`link`/`body` where needed.
  - `site/document.ts` `normalizeTurnShape()`: structural tidy-up **before** strict validation. It strips fields a kind doesn't allow, drops sections missing required content (if enough remain), moves the hero first, and points broken/missing button targets at an existing section. It never invents content; notes go into `assumptions`.
  - `site/builder.ts`: **compact repair**. Original messages + the rejection reasons, not the rejected draft.
  - `tests/intelligence/realfailures.test.ts` replays the three failures. 91/91 feature tests, 65/65 qa tests, build OK.
- **The owner is re-running** `bash ~/drift-all.sh` on the Mac to see whether the fix works on the real model. Ask the user for the Terminal output or for `~/.cache/drift-ai/smoke-<stamp>/summary.md` (it now lists each failure's reason). To print every result:
  `node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); for (const m of d.models) for (const r of (m.results||[])) console.log(r.kind, r.business||"", r.outcome, "|", String(r.detail).slice(0,500))' ~/.cache/drift-ai/smoke-<stamp>/report.json`
- **If the light model still fails:** try Qwen3.5 4B (`--models qwen35-4b-f16`, ≈2.4 GB download; the Mac has ~7 GB free). Consider making 4B the minimum for **website creation** and keeping 1.5B for specialists/questions only. Also consider raising `contextWindow` for the Qwen2.5 entries to 8192 (Qwen2.5 supports 32k; KV for 1.5B at 8k ≈ 230 MB). Then re-verify GPU memory estimates.
- **Speed is a product problem even if quality passes:** ~1 minute per site on this Mac. The UI must show progress and allow Stop (it does); say so in the copy.

## 1. What this is

**Drift Intelligence** adds free AI to DriftAI (driftai.pages.dev) that runs **in the visitor's own browser** (WebLLM + WebGPU). No server GPU, no paid API, no API keys.

- **Website chat (public landing page):** `TemplateStudio.tsx` shows "Use free Drift AI". After the visitor opts in and the model loads, their messages build an original site with the local model. Until then, the existing template chat (`siteChat.ts`) answers exactly as before.
- **Studio (signed-in workspace → sidebar "Drift Intelligence"):** website builder with versions, undo/restore, manual edits and HTML export, plus **Specialists**: the existing 8 advisors with an exact decimal calculator, a shared constraint ledger (e.g. "without changing prices") and grounded model advice.
- The original brief is `DRIFT_INTELLIGENCE.md` (repo root). Evidence and history: `docs/intelligence/REPORT.md`.

## 2. Hard rules (from the owner; do not break)

1. **Zero cost.** No paid APIs, billing, paid services, trials, credits or upgrades. Never suggest changing this to fix an error. `frontend/scripts/check-zero-spend.mjs` fails the build if the feature mentions a paid SDK, provider endpoint, key name, AI Gateway or the legacy paid routes `/api/bots/chat` and `/api/decision-brief`.
2. **Never call the paid routes from the feature.** `backend/llm.py`, `backend/bots.py` and `backend/sites/providers/anthropic.py` (Sankeerth's server builder) can incur cost. They are untouched; leave them alone unless the owner asks.
3. **The Cloudflare free-cloud route is a backup for slow devices (owner decision, 2026-12-20).** It stays off until the owner sets it up on Cloudflare (`docs/intelligence/FREE_CLOUD_SETUP.md`). It needs sign-in, uses only Workers AI's free allocation (a D1 daily ledger caps reserved neurons at 9,000/day, never above 9,500), and never retries. No other paid or cloud path.
4. **Model output is untrusted.** It's parsed strictly, validated, rendered by trusted code, previewed in an empty-sandbox iframe, and never executed. Keep it that way.
5. **Don't invent results.** A fixture or mock is never "the model worked". Only `intelligence-battery.html` on a real GPU measures model quality.
6. **Ask before deploying or pushing to `main`**, and check §6 (Sankeerth's unpushed commit) first.

## 3. Where things are

```
frontend/src/intelligence/
  contracts.ts        provenance, failure codes, provider interface, limits, output budgets
  modelRegistry.ts    reviewed + pinned models, tiers, device recommendation, WebLLM AppConfig
  worker.ts           dedicated worker: WebLLM handler, WebGPU probe, fetch guard (egress.ts)
  localProvider.ts    prepare/stream/cancel/deadline/lease; thinking off; JSON-schema decoding
  shared.ts           one LocalProvider per tab
  router.ts           flags + free-only routing
  context.ts          token pre-check (bytes/2) + constraint ledger + price/phone/email patterns
  json.ts             safe JSON intake
  storage.ts          IndexedDB + memory stores, compare-and-swap commits
  site/document.ts    SiteDocument / BuilderTurn schema + validation (8 palettes)
  site/schema.ts      JSON Schema for grammar-constrained decoding
  site/editor.ts      atomic edits, diff, scope checks
  site/renderer.ts    trusted HTML renderer + artifact CSP + static checks
  site/builder.ts     one turn end to end (prompt lives here: SITE_SYSTEM_PROMPT)
  advisors/*          decimal math, intent, tools, specialist session
  templateBridge.ts   landing-page chat ↔ builder
  ui/*                ModelPanel (tier picker), BuilderPane, AdvisorPane, TemplateAiPanel
  IntelligenceStudio.tsx
  dev/battery.ts, dev/batteryCore.ts   real-model battery (dev only)
frontend/intelligence-battery.html     battery page (dev server only, not in production builds)
frontend/scripts/
  check-zero-spend.mjs   build guard (runs first in `npm run build`)
  live-settings.mjs      reads the live site's public build settings
  drift-ai-battery.mjs   drives the battery in the owner's Chrome, saves sites + summary
frontend/server/intelligence/freeChat.js, frontend/functions/api/intelligence/*   optional cloud route (OFF)
frontend/tests/intelligence/*.test.ts  87 tests (node --test); browser/*.cjs optional Playwright checks
frontend/.env.production               turns the feature ON in production builds (public switches only)
scripts/drift-home.sh                  test → real-GPU smoke → deploy → 100-test battery
scripts/drift-deploy-home.sh           same, self-contained (gets the code, installs Node if missing)
scripts/drift-intelligence-local.sh    local dev start (loopback, paid AI off)
.github/workflows/deploy-drift.yml     manual deploy from GitHub (needs Cloudflare secrets)
```

Edited existing files (small, flag-gated): `App.tsx`, `Sidebar.tsx`, `types.ts`, `TemplateStudio.tsx`, `template-studio.css`, `package.json` (scripts + `@mlc-ai/web-llm` pinned exactly `0.2.89`), `.gitignore`, `.env.example`.

## 4. Models (`modelRegistry.ts`)

| Tier | Model | Download | GPU memory | Status |
|---|---|---|---|---|
| Most powerful | Qwen3.5 9B q4f16 (`qwen35-9b-f16`) | ≈ 5.07 GB | ≈ 6.3 GB | default for strong GPUs |
| Balanced | Qwen3.5 4B q4f16 (`qwen35-4b-f16`) | ≈ 2.40 GB | ≈ 3.8 GB | default for mid GPUs |
| Light | Qwen2.5 1.5B q4f16 / q4f32 | ≈ 0.89 GB | ≈ 1.6–1.9 GB | fallback / older GPUs |

- All Apache-2.0 upstream; artifacts pinned to exact Hugging Face commits; WebGPU libraries pinned to `binary-mlc-llm-libs@b8abdcc` with SRI hashes.
- The tier is recommended from WebGPU facts (shader-f16, fallback adapter, max buffer ≥ 4 GiB / ≥ 1 GiB). There's never an automatic download; if a model doesn't fit, the UI offers the next smaller one.
- Qwen3.5: `extra_body.enable_thinking=false`, its own stop tokens via `extraOverrides`, and stray `<think>` blocks stripped.
- Site turns use `response_format: { type: 'json_object', schema }` (xgrammar). If the schema is rejected, one plain-JSON retry runs on the same local model.
- To add a model: pin the HF commit + exact bytes, hash the WASM from `binary-mlc-llm-libs`, verify the licence on the official card, add a registry entry, and extend `models.test.ts`.

## 5. Status: verified vs not

**Verified (here, no GPU):** 87/87 feature tests; 65/65 existing `qa/` tests; typecheck; zero-spend guard; production build (flag off = identical to before the feature); Pages functions bundle with Wrangler 4.176.0; Chrome checks: landing chat 8/8, studio 4/4, real IndexedDB 9/9; battery harness (100 tests with a scripted stand-in); `drift-deploy-home.sh` from a fresh clone up to the GPU step.

**NOT verified yet:**
- Any real model output, speed or quality: no run on a real GPU has happened yet.
- xgrammar accepting the schema at runtime (there's a fallback).
- Real phones; Safari/Firefox.
- The deploy step end to end (needs the owner's Cloudflare login).
- The GitHub workflow (needs the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`).

Bugs found and fixed along the way (so you don't reintroduce them):
- Token pre-check at 1 byte = 1 token refused every real request → now bytes/2 (regression test in `models.test.ts`).
- WebLLM's default `cache` backend bypasses the worker fetch guard → use `indexeddb`.
- Preview: `blob:` breaks in-page links in an empty sandbox; `srcdoc` loads the APP on link click → use a `data:` URL.
- Chrome's `scrollTo()` returns a Promise → never return it from a React effect.
- Vite 8 refuses a second dev/preview server per project (builds are fine).

## 6. Deploy facts (important)

**How the owner runs things (Sankeerth's Mac, zsh):**
```
cd ~ && for f in mac-cleanup drift-deploy-home drift-all; do curl -fsSL "https://raw.githubusercontent.com/SankeerthMallesh/DriftAi/main/scripts/$f.sh" -o ~/$f.sh || break; done && bash ~/drift-all.sh
```
- `scripts/drift-all.sh`: optional cleanup (`mac-cleanup.sh`, asks y/n per item), then a check of local DriftAI repos for unsaved/unpushed work (asks "Deploy anyway?"), then `drift-deploy-home.sh`. It uses `DRIFT_SKIP_BATTERY=1` when there's under 15 GB free (the Mac has ~7 GB).
- `scripts/drift-deploy-home.sh`: clone/update `~/DriftAi-home` → npm ci → typecheck/tests/zero-spend/build → **real-GPU smoke test (6 tests, light model)** → deploy **only if the smoke test made ≥ 1 valid website** → optional 100-test battery.
- Don't use bash brace globbing in one-liners for the user (zsh expands it). That broke once.
- Sankeerth's `~/DriftAi` has ~30 modified and ~30 untracked files on an old `main` (10 behind). They're probably not live. Don't commit them for him; the repo is public.



- driftai.pages.dev is deployed **manually with Wrangler from Sankeerth's computer**, not by Git integration. Pushing to `main` does NOT deploy.
- The live site's latest deployment is the commit **"Remove the inner focus outline…", which is NOT on GitHub**. Deploying `main` would remove that change. Ask the owner, or have Sankeerth push it first and then merge.
- A fresh build must match the live site's public settings (`VITE_GOOGLE_CLIENT_ID`, `VITE_API_URL`, `VITE_SITE_BUILDER_ENABLED`, `VITE_ENABLE_NOTE_DICTATION`). The scripts read them from the live JavaScript with `scripts/live-settings.mjs` and refuse to deploy if the sign-in ID can't be found.
- Deploy only with Wrangler (it bundles `frontend/functions`: sign-in, the AI routes and the catch-all that answers "offline" for the old API addresses). Dashboard drag-and-drop would drop the functions.
- Commands: `bash scripts/drift-home.sh` (or `DRIFT_SKIP_BATTERY=1 …`). It finds the Pages project by domain and the production branch from Wrangler, then checks `/api/intelligence/capabilities` on the live site.
- Roll back: Cloudflare dashboard → project → Deployments → previous → Rollback. Or delete `frontend/.env.production` and redeploy to remove the feature.

## 7. How to work on it

```bash
cd frontend
npm ci --ignore-scripts
npm run typecheck
npm run test:intelligence          # 87 tests
node --test qa/*.test.mjs          # existing 65 tests
npm run check:zero-spend
npm run build
VITE_DRIFT_INTELLIGENCE_ENABLED=true npx vite --host 127.0.0.1   # then open /intelligence-battery.html
node scripts/drift-ai-battery.mjs --tests 100                     # needs PLAYWRIGHT_MODULE; see drift-home.sh
```

Tests run with Node's built-in runner and type stripping (Node ≥ 22.18). Imports use `.ts` extensions, and type-only imports must use `import type`.

## 8. Next tasks, in order

1. ~~Sort out Sankeerth's unpushed commit~~ Done (`88ea42d`).
1. **Get the smoke test passing on the real Mac** (§0), then deploy.
2. **Deploy:** run `scripts/drift-home.sh` on the owner's Mac (or the GitHub workflow once the secrets exist). Confirm Google sign-in still works on the live site afterwards.
3. **Run the 100-test battery on a real GPU** and read `~/Desktop/Drift-AI-results-*/summary.md`. Release bar: ≥ 90% on websites/edits/questions per model, and correct behaviour on vague and out-of-scope requests. If a model misses it:
   - Read its failures in `report.json`. Most fixes go in `SITE_SYSTEM_PROMPT` / `SCHEMA_GUIDE` (`site/builder.ts`, `site/document.ts`) or in output budgets (`contracts.ts`).
   - Rerun with `DRIFT_TESTS=20` while iterating, then the full 100.
   - If it still fails, mark it `experimental` in the registry. Never hide failures with templates.
4. **Record measured numbers** in each registry entry's `measured` field (device, cold/warm load, tokens/s) and in `REPORT.md`.
5. **Look at the generated websites** by eye, not just pass rates. Improve the renderer's design range if needed; Sankeerth's `backend/sites/renderer.py` (`drift-static-4`: 13 schemes, 12 artworks) is a good reference to port into `site/renderer.ts` as trusted CSS.
6. **Legal:** add model licence notices (Apache-2.0 + NOTICE files) to the site before a public announcement. The converted `mlc-ai` repos state no licence of their own.
7. **Optional:** app-wide CSP, if one is added: `worker-src 'self'`, `'wasm-unsafe-eval'`, and `connect-src` for huggingface.co plus its CDN redirect hosts and raw.githubusercontent.com. Verify on a real download.
