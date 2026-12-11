# Ship plan: from "runs on my laptop" to a public desktop learning app

Written 2026-12-11 by reading the code as it stood that evening (several builders were editing at the same time, so line numbers may drift). No source was changed. Measurements were taken on a scratch copy (Linux, Node 22.22.1): `vite build`, `vitest run`, both `tsc` checks, `oxlint`.

Words used here: **P0** = before sharing with friends. **P1** = before a public release. **P2** = later. Size **S** = up to a day, **M** = a few days, **L** = a week or more.

"From memory, unverified" marks anything about other companies' products, prices, terms or APIs that I did not check live. Check those before acting on them.

---

## 0. The short version

1. **Install path.** Stop asking students to install Node, run `npm install` and build the app. Ship a **portable release ZIP per OS on GitHub Releases** with a bundled official Node runtime, the built app, the server compiled to plain JS and production packages only, plus a double-click launcher. Keep `git clone` + `npm start` for contributors. Consider an Electron shell later (P2) only if friends find the terminal window confusing.
2. **Data safety.** Move learner files (`data/`, `.env.local`, `.learnos-keys.json`) out of the app folder into the OS user-data folder. Make every write atomic. Take a backup automatically before each upgrade. Today one bad write to the answer-key file can wipe every sealed key (section 3).
3. **Speed.** The first lesson waits on encyclopedia lookup, web search, quality judging and one big model call, all in a row, with no progress shown. Start writing the first concept's lesson as soon as the outline arrives, and show progress stages (section 5).
4. **AI quality per token.** Use each provider's JSON-schema mode, a lower temperature for grading, a "solve it blind" check only where code cannot check, and keep the large lesson prompt byte-stable so providers' automatic prompt caching applies. Run the golden set against a saved baseline before every release (section 7).
5. **Bill shock.** Add a price table the learner can edit, a per-day spend estimate in their own currency, and a money cap next to the existing token cap (section 8).

---

## 1. Install and distribution

### Current state

| Piece | Where | What it does |
|---|---|---|
| Quick start | `README.md` | Install Node 22.18+, `git clone` or ZIP, `npm install`, `npm start`, open `http://localhost:8787` |
| Launcher | `scripts/start.mjs` | Checks the Node version, that Node can run TypeScript, that `node_modules/express` exists; builds `dist/` with Vite when sources are newer; starts `server/main.ts`; opens the browser |
| Double-click files | `start-windows.bat`, `start-mac.command`, `start-mac-linux.sh` | Check `node` exists; run `npm install` when `package-lock.json` differs from a stamp; then `npm start` |
| Health check | `scripts/doctor.mjs` | Node version, packages, `dist/`, port free, key names set, data file found |
| Server | `server/main.ts` | Express on `127.0.0.1:8787`, runs as `.ts` through Node's built-in type stripping |
| Version | `package.json` | `"version": "0.0.0"`, `"private": true` |

### What breaks for a non-technical student (checked)

| # | Problem | Evidence |
|---|---|---|
| 1 | They must install Node first. That needs admin rights, which school and family laptops often do not give. | `README.md` step 1 |
| 2 | **Node builds without TypeScript support fail.** This machine's Node 22.22.1 throws `ERR_NO_TYPESCRIPT` on any `.ts` file. Linux package-manager builds are like this; `start.mjs` catches it with a message, but the user is still stuck. | Ran `node` on `server/prompts.ts` in this session |
| 3 | `npm start` does not reinstall packages after an update. It only checks that `express` exists. `katex`, `pdfjs-dist`, `jsdom`, `axe-core` and `@testing-library/*` were added to `package.json` today, and the installed `node_modules` in the project folder has neither `katex` nor `pdfjs-dist`, so the next `npm start` build fails with "cannot resolve katex". The `.bat`/`.sh` launchers compare a lock stamp and do the right thing; plain `npm start` (what the README says first) does not. | `scripts/start.mjs` line 19; `ls node_modules` |
| 4 | The user's machine builds the app. That needs every devDependency (Vite, rolldown native binaries, TypeScript 7, oxlint: about 160 packages), a working npm registry connection (school proxies block it), and antivirus not quarantining native binaries. | `scripts/start.mjs` lines 32-36 |
| 5 | A ZIP from GitHub plus a `node_modules` copied from another OS breaks: native binaries differ per OS. | Project `node_modules` contains Windows `.cmd` shims only |
| 6 | Learner files live inside the app folder. Updating with a new ZIP means hand-copying three things (`data/`, `.env.local`, `.learnos-keys.json`). Forget the last one and every saved question shows as expired. | `README.md` "Update" |
| 7 | Windows: running `start-windows.bat` from inside the ZIP viewer without "Extract All" fails in confusing ways. A folder synced by OneDrive or iCloud can cause sync conflicts on the data file. | Not tested; common in support queues |
| 8 | macOS: `start-mac.command` is blocked by Gatekeeper on first open ("right-click, Open"). | `README.md` |

Time from download to first lesson today: about 10 to 25 minutes for a careful student (Node install, unzip, `npm install`, build, AI Studio sign-in and key, Test key, first outline and lesson), with 8 places where they can get stuck. Target: under 3 minutes plus getting a key.

### Options compared

| Option | Student does | Size (rough) | Needs admin | Signing and warnings | Auto-update | Data location | Effort |
|---|---|---|---|---|---|---|---|
| A. Today: Node + npm + build | Install Node, unzip, run a script that installs and builds | ~60 MB packages after install | Yes, for Node | None needed; npm and build failures instead | `git pull` or new ZIP by hand | Project folder | Done |
| **B. Portable ZIP with bundled Node** (recommended now) | Unzip, double-click `Start learnos` | ~45-60 MB zipped (official Node binary + prod packages + `dist/`) | No | The bundled `node.exe` / `node` binary is the official signed one; the launcher is a script. macOS still quarantines the ZIP (one right-click Open) unless we notarise | In-app "new version available" notice; student downloads the next ZIP; data is outside the folder so replacing it is safe | OS user-data folder | M |
| C. Node single executable (SEA) | Download one file, run it | ~50-90 MB | No | An unsigned new `.exe` triggers SmartScreen; macOS needs codesign after the blob is injected | Same as B | OS user-data folder | M-L; SEA asset bundling is newer and less proven |
| D. Electron app | Install like any app; own window, tray icon | ~100-150 MB | No (per-user install) | Needs a Windows code-signing certificate and an Apple Developer account for notarisation (costs exist; not priced here) | Mature (`electron-updater` + GitHub Releases) | App data folder; IndexedDB in Electron's profile | L |
| E. Tauri app + Node sidecar | Install; small native window | ~15 MB shell + Node sidecar | No | Same signing needs as D | Built-in updater | WebView storage differs per OS (WebView2, WKWebView, WebKitGTK); Linux WebKitGTK gaps | L, two runtimes to support |
| F. Docker | Install Docker | Large | Yes | n/a | Pull image | Volume | Not for students |

### Recommendation: B now, D only if needed

Path B keeps the architecture exactly as it is (local Express server + browser tab on `http://localhost:8787`), so learners' browser data and the disk snapshot keep working, and it removes the Node install, npm, and the build. If friend-beta feedback says "the black window and the browser tab confuse me", wrap the same server in Electron (P2). The disk snapshot (`server/datafile.ts`, restored by `src/localdata.ts` `restoreFromDisk` when the browser is empty) already makes a move to a new shell safe: the new window starts empty and restores from disk.

Steps for B:

1. **Compile the server to JS at release time** (esbuild or rolldown, one `server.mjs`). The runtime then needs no TypeScript support and no devDependencies. Keep `.ts` for development.
2. **CI release workflow** (`.github/workflows/release.yml`, on tag `v*`): for win-x64, mac-arm64, mac-x64, linux-x64: download the official Node LTS for that target and check it against the published SHASUMS256; `npm ci --omit=dev`; `vite build`; copy `dist/`, `server.mjs`, production `node_modules`, `LICENSE`, `NOTICE`/third-party licences, launcher; zip; write `SHA256SUMS`; attach to a draft GitHub Release.
3. **Launchers**: `Start learnos.bat` (Windows; runs `node\node.exe server.mjs`, window titled "learnos - keep this open, close to stop"), `Start learnos.command` (macOS), `start-learnos.sh` (Linux). Refuse to run from inside a ZIP or temp folder (check the path) with a plain message.
4. **Data folder**: `%APPDATA%\learnos` / `~/Library/Application Support/learnos` / `$XDG_DATA_HOME/learnos` (fallback `~/.local/share/learnos`). On first start, if an old `./data`, `./.env.local` or `./.learnos-keys.json` exists next to the app, copy (not move) them in and say so. `LEARNOS_DATA_DIR` still overrides.
5. **Port**: keep 8787 fixed (browser data is per address). If it is busy because learnos is already running (probe `GET /healthz` returning a learnos marker), just open the browser to it. If something else holds it, say so and offer `PORT`.
6. **Update check**: once a day, `GET https://api.github.com/repos/<org>/learnos/releases/latest` from the server, compare with the running version, show "Version X is available" with a link. Off switch in Settings; listed in `PRIVACY.md` as the one call the app makes on its own.
7. **macOS notarisation** and **Windows signing**: P1 if budget allows; until then the README shows the one-time "right-click, Open" and "More info, Run anyway" screens with pictures.
8. Keep `git clone` + `npm install` + `npm start` documented under "For developers".

---

## 2. First-run experience

### Current state

- Age gate (`src/components/Legal.tsx`, `AgeGate`): "I am 13 or older".
- Key entry box when nothing is set; Settings has per-provider add/remove/test (`server/api.ts` `/api/keys`, `testKey`); `docs/PROVIDERS.md` explains providers.
- Clear error texts exist for `NO_KEY`, Gemini `QUOTA` and `BUSY`, `DAILY_CAP`, `TOKEN_LIMIT` (`server/api.ts` lines 322-329, 443-448; `server/tokens.ts` `LIMIT_MSG`).
- Port busy: clear message, no fallback (`server/main.ts` `server.on('error')`).
- `127.0.0.1` redirects to `localhost` so the learner has one address (`server/main.ts`).
- Resume where you left off (`db.ts` `getCursor`).

### Gaps

| Situation | What happens now | Add |
|---|---|---|
| Node missing / too old / no TypeScript | Message and exit | Gone with the portable ZIP |
| Port busy by learnos itself | Error and exit | Detect and just open the browser |
| Firewall | Local mode binds `127.0.0.1`, so no prompt. Tablet mode binds `0.0.0.0`: Windows Defender shows an "allow access" dialog the student may refuse, and then the tablet silently cannot connect | Say in the terminal and on the Network screen: "If Windows asked about network access, choose Private networks." Doctor checks the LAN port is reachable |
| No key | Key box | A 3-step "Get a free key" guide inside the app, with the provider's key page opened in a new tab and "Paste, Test, Done"; recommend one provider first (Gemini free tier, from memory: its free tier may let Google use inputs; say so) |
| Key works but quota exhausted | `QUOTA` message | Show when it resets, and suggest the second provider already supported |
| Provider terms age limits | Not shown | On the key screen: "Some providers require users to be 18+. Check before you sign up" (from memory: Google's Gemini API terms have had an 18+ clause; unverified) |
| Tablet on plain `http://192.168.x.x` | Not a secure context. `crypto.randomUUID` (used in `src/localdata.ts` line 14) and `crypto.subtle` (`src/protect.ts`) are unavailable there, and the service worker does not register (`src/pwa.ts` checks `isSecureContext`). Likely result: the owner's tablet never writes the disk snapshot (the exception is swallowed in `saveToDisk`), passphrase protection fails, and offline does not work. **Verify on a real tablet.** | Replace `randomUUID` with a `getRandomValues` id; hide protection and offline on insecure origins with a plain note; P2: local HTTPS for tablet mode |
| First lesson | Outline call, then the learner clicks the first concept, then a second wait | Write concept 1's first rungs as soon as the outline arrives (section 5) |
| "Is it working?" | Terminal output only | `/healthz` page that is readable; "Copy setup report" button in Settings (section 4) |

Success measure: in a friend beta, 8 of 10 people reach a first lesson unaided within 5 minutes of unzipping (keys included).

---

## 3. Updates and data safety

### Current state

| Layer | Versioning | Migration | File |
|---|---|---|---|
| App | `package.json` `0.0.0`; `__APP_VERSION__` injected (`vite.config.ts`) | none | — |
| IndexedDB | Dexie `version(1)`, `version(2)` (adds `projects`) | Comment says add `.upgrade()` steps | `src/db.ts` |
| Backup / disk snapshot format | `SCHEMA = 2`, `UPGRADES[1]` | Stepwise; refuses newer files with "Update the app first" | `src/db.ts` `validateBackup` |
| Disk snapshot | Atomic write (temp, `.bak`, rename) | Same format as backup | `server/datafile.ts` |
| Lessons | `PROMPT_VERSION = 'p7'` stored in `meta.promptVersion` | Old packs kept as they are | `server/prompts.ts`, `server/api.ts` line 612 |
| Sealed answer keys | none | none | `server/seal.ts` |
| Service worker | Cache name from a build hash; "new version" prompt, no forced reload | Old caches deleted | `public/sw.js`, `vite.config.ts`, `src/pwa.ts` |

### Gaps (ordered by risk)

1. **The answer-key file can be wiped by one bad write.** `server/seal.ts` writes `.learnos-keys.json` with a plain `writeFileSync` (not atomic). If that write is cut short, the next start's `JSON.parse` fails, `load()` falls back to an empty map, and the next `save()` overwrites the file with only new keys. Every question in every saved lesson then answers "expired" (`KEY_GONE`). Fix: atomic write plus `.bak` like `datafile.ts`, and never save over an unreadable file.
2. **Answer keys are not in any backup.** The Settings backup and the disk snapshot leave them out, and the store keeps only the newest 8,000 keys (`MAX_KEYS`), dropping older ones. A restore on a new computer, or a long-time learner, loses grading for old lessons. Better design for a local app: **encrypt each key into the lesson itself** (AES-GCM with a per-install secret kept in the data folder). The browser still cannot read answers, nothing is evicted, and backups carry everything. Keep the secret inside the backup only when the backup is passphrase-protected; otherwise say "answers for old lessons need this computer".
3. **No backup before upgrade.** Add: on start, if the app version differs from the version that last wrote the snapshot, copy `learnos-data.json` and the key store to `backups/<old-version>-<date>/`, keep the last 5.
4. **No rollback story.** If a release bumps the Dexie version, an older app opening that database throws `VersionError` and the screen breaks. Catch it and show "This data was made by a newer learnos. Install version X or newer, or restore a backup", with a button to the backups folder. Snapshot files already refuse newer schemas cleanly.
5. **Version is 0.0.0.** Use SemVer from the first friend build (`0.1.0`), a `CHANGELOG.md`, and tag releases. Show the version in Settings and in bug reports (`src/crash.ts` already reads it).
6. **Old lessons after prompt changes.** Decide per release whether a prompt change needs "rewrite this lesson" (offer, never automatic; costs tokens). Packs carry `promptVersion`, so the app can show "written with an older version" quietly in the About-lesson box.
7. **Write a migration test for each Dexie and backup schema bump**: open a fixture database from the previous version and check rows survive (`fake-indexeddb` in vitest).
8. `.env.local` is written with default permissions (`server/api.ts` `/api/keys`), so other accounts on a shared computer may read the keys. Write it atomically with mode `0600`.

---

## 4. Reliability and support

### Current state

- Request log without bodies, IPs or queries (`server/main.ts`); provider errors scrubbed of keys (`server/api.ts` `log`); clients see fixed error texts (`clientError`).
- `/healthz`, `/api/status`, `/metrics` (token-protected) (`server/main.ts`, `server/limits.ts`).
- Call list "What was sent" with sizes only, kept in `data/calls.jsonl`, rotated at 5 MB (`server/calllog.ts`).
- React `ErrorBoundary` with "Copy details for a bug report" (`src/components/ErrorBoundary.tsx`, `src/crash.ts`): message, version, view, browser.
- "Report a mistake" on lessons stores reports in `localStorage` only (`src/reports.ts`, `ConceptCard.tsx`); they never reach the maintainers.
- `npm run doctor` (`scripts/doctor.mjs`).
- Bug template asks for what happened, steps, browser/OS/Node (`.github/ISSUE_TEMPLATE/bug_report.md`).

### Gaps and actions

| Gap | Action |
|---|---|
| No log file. When the terminal closes, the evidence is gone. | Write `logs/learnos-YYYY-MM-DD.log` in the data folder (same lines as the console, already scrubbed), keep 7 days. |
| No `uncaughtException` / `unhandledRejection` handler. A stray rejection ends the server and the tab shows "offline". | Log it and keep running for rejections; for exceptions, log and exit with a clear line. The launcher restarts once. |
| No unhandled-promise capture in the browser. | `window.addEventListener('unhandledrejection')` to a small local ring buffer that "Copy details" includes. |
| Doctor cannot test the network or the key. | `npm run doctor` (and a Settings button calling the same checks): can reach the provider host (DNS, TLS), key test (one tiny call, reuses `testKey`), Wikipedia reachable, data folder writable, free disk space, browser data vs disk snapshot dates, clock skew. Output: one block of text with OK/FIX lines, key names only. |
| Bug reports lack what we need. | Template fields: learnos version, how installed (ZIP/git), OS, browser, provider and model name (no key), prompt version, the doctor block, the "Copy details" block. Add a `lesson_problem.md` template. |
| "Report a mistake" goes nowhere. | Keep local storage, and add "Send to the maintainers": opens a prefilled GitHub issue (title, concept title, rung, prompt version, model, learner's note) in the browser. Nothing is sent automatically. Never include answers or notes without showing them first. |
| Crash reports. | No telemetry by default (founder rule: no tracking). Offer only the copy/paste path above. If ever added: opt-in, per report, shown before sending. |
| Error pages. | Server returns the shell with 404 for unknown paths (`server/errors.ts`); fine. Add a friendly "learnos is not running" page to the service worker for when the tab is open but the server stopped (today the request just fails). |

---

## 5. Speed

### Measured (scratch build, Vite 8, 2026-12-11)

| Chunk | Minified | Gzip | Loaded |
|---|---|---|---|
| `index-*.js` (main) | 582 KB | 180 KB | Always |
| `index-*.css` | 33 KB | 8 KB | Always |
| `katex-*.js` + CSS + fonts | 259 KB + 30 KB + ~1 MB fonts | 78 KB + 8 KB | On first formula (`Formula.tsx`) |
| `pdf-*.js` + worker | 444 KB + 1.27 MB | 134 KB + — | On first PDF (`material.ts`) |
| Whole `dist/` | 3.8 MB | | |

Main bundle by source (unminified, from the source map): `react-dom` 620 KB, `dexie` 270 KB, `src/components` 215 KB, `src/engine` 60 KB, `App.tsx` 36 KB, `api.ts` 29 KB, `devlog.ts` 15 KB. Build time ~2 s.

Locally this is fine (served from `localhost`, cached `immutable`). It matters for the tablet over Wi-Fi and for any hosted version. Because `dist/` is over 3 MB, the service worker precaches only the entry files (`vite.config.ts` `swPrecache`), so KaTeX fonts are not offline until first used.

### Lesson latency today (from `server/api.ts` `concept`)

1. Wikipedia lookup for the concept (up to 6 s) **in parallel with** web search (up to 8 s) followed by up to 3 quality-judge model calls (non-saver mode).
2. Then one lesson call: system prompt ~2,700 tokens (`CONCEPT_SYSTEM` alone is 10,881 characters) plus payload and sources; output cap 4,096 tokens (8,192 for deeper rungs, 12,288 extended). Code comment: flash-lite under 1 s, flash 4 s+, 3.x flash 8-18 s on the free tier.
3. If the JSON does not parse, a full second call (`askJson`).
4. Global queue of 2 model calls at a time (`limited`), so judge calls can delay the lesson call.
5. Images are a separate request.
6. The client asks for a concept only when it is opened (`App.tsx` `ensure`). No prefetch.

No streaming and no progress stages: the learner sees a skeleton (`ConceptCard.tsx` line 257) for 5 to 30 s.

### Actions

| Action | Effect | Cost |
|---|---|---|
| When an outline arrives, start concept 1 rungs 0-1 at once (the learner almost always opens it). Also start its Wikipedia lookup. | Removes one full wait from first run | One call that is nearly always used anyway |
| While the learner answers rung N questions, prefetch rung N+1 of the same concept (not in saver mode; skip if the token limit is near). | Next rung appears instantly | Small; only fetched for an active learner |
| Progress events: `/api/concept` streams stage lines over SSE ("Reading Wikipedia", "Writing the lesson", "Checking the numbers"). | Perceived speed; trust | None |
| Partial render: stream the model output on the server and send the hook and explanation to the client as soon as those fields close; send items only after sealing. (P2: needs an incremental JSON parser; sealing stays server-side.) | Text in 2-4 s | None |
| Do not let judge calls block the lesson: run the lesson call with Wikipedia sources first and attach web sources afterwards, or give the lesson call queue priority. | Shorter worst case | None |
| Schema-constrained output (section 7) to cut `BAD_JSON` second calls. | Fewer 2x waits | Saves tokens |
| Lazy-load views that are not on the first screen: `Settings`, `Book`, `TraceView`, `Atlas`, `FieldView`, `Projects`, `CompareCourse`, `Network`, `DevLog` (`App.tsx` imports them all eagerly). Drop `devlog.ts` from production. | Main chunk below ~400 KB | None |
| Raise the precache limit or precache KaTeX CSS and the 3 most-used woff2 fonts only. | Formulas offline | ~100 KB |
| Measure: log `ms` per stage in the call list (already has per-call `ms`); show p50/p90 per call type in Settings. | Know where time goes | None |

---

## 6. Many users: local now, hosted later

### Local (each learner runs their own server)

Load is one person, so scale is not the issue. What matters: one install per learner, their own key, their own quota. The global queue of 2 parallel model calls (`server/api.ts` `limited`) and the daily call cap of 600 (`LEARNOS_DAILY_CAP`) are right for this.

Tablet mode (`server/pair.ts`): pairing codes (6 digits, 5 tries then a 10-minute lock), owner and guest cookies (HttpOnly, SameSite=Strict, 30 days), guests use their own keys or a capped share of the owner's. Over plain HTTP on the home Wi-Fi, the cookie, lessons and answers travel unencrypted. Fine at home; not on school or café Wi-Fi. Say so on the Network screen. The single lock counter means anyone on the Wi-Fi can keep the owner locked out by typing wrong codes (minor).

### Hosted (later)

Code exists (`HOSTED=1`, `server/main.ts`, keys as per-request headers, `server/limits.ts`, `deploy/`), but several pieces are single-user by design:

| Shared global in `server/api.ts` | Effect when hosted | Change |
|---|---|---|
| `limited`: 2 model calls at a time for the whole process | Every user waits behind every other user | Per-user concurrency (by key hash) plus a global ceiling sized to the machine |
| `lastModel` | Lesson `meta.model` can name another user's model (race); also wrong locally when two calls overlap | Return the model with each call result via the AsyncLocalStorage `call` record |
| `cooldown`, `thinkUnsupported`, `modelCache` | Already skipped for cooldown when hosted; `modelCache` lists models for the first user's key | Key the model list by key hash |
| `x-learnos-token-limit` header is trusted | A user can send `0` and remove their own token limit; the per-key call cap still applies | Server-side ceiling when hosted |
| `.learnos-keys.json` with 8,000 entries, FIFO | Hosted users evict each other within hours | Encrypted keys in the lesson (section 3) remove the store entirely |
| Rate limits in memory | Reset on restart; one process only | Fine for a beta on one machine; Redis or the proxy later |

Hosted also needs: real sign-in or at least per-key quotas, abuse rules for the web reader, an incident contact, uptime monitoring, cost alerts, a lawyer-reviewed privacy policy and terms, and age rules per country. Keys in browser `localStorage` (`src/keys.ts`) make XSS the top risk, so the CSP must stay strict. Keep hosted out of scope until the desktop release is stable.

---

## 7. AI quality: right answer in the first step, with fewer calls

### Current state (what is already good)

- One call writes a whole concept lesson; answers are sealed on the server (`server/seal.ts`); leaks filtered in code (`src/engine/leak.ts`); worked-example and drill arithmetic recomputed (`calcMatches`, `src/engine/numerical.ts`); timelines checked word by word against Wikipedia (`verifyMilestones`).
- Grounding: 1-2 Wikipedia summaries per concept (`server/sources.ts`), optional web search with relevance filter and quality judge (`keepWebHits`), Gemini Google Search grounding for outline research only (`server/agents/curriculum.ts`).
- Fast vs strong tier per task; saver mode moves strong to fast except deep rungs and diagnosis (`server/tokens.ts` `effTier`, `conceptTier`).
- Flash "thinking" turned off for speed (`geminiOnce`); NVIDIA thinking off.
- Golden set: 40 topics (`scripts/golden-topics.json`), automatic checks (`scripts/golden-checks.ts`), manual live run (`scripts/golden-run.ts`), 10-lesson hand review (`docs/GOLDEN.md`).
- Prompt version recorded per lesson.

### Gaps

1. **No schema-constrained output.** Gemini gets only `responseMimeType: 'application/json'`; OpenRouter and NVIDIA get `json_object`; custom providers get nothing (`server/api.ts` lines 218, 360, 406). A parse failure repeats the whole call (`askJson`), which re-sends the ~3,000-token system prompt and doubles latency. And the parsed JSON is not checked against a shape before sealing; bad shapes are fixed up field by field later.
2. **Same temperature (0.4) for everything.** Grading, judging and repeat-detection should be near-deterministic; writing hooks and projects can be warmer.
3. **No "solve it blind" check on MCQ and number items.** The model writes the question and the key in one pass. Code checks arithmetic in worked examples and drills, but not whether `correctIndex` is really right for a conceptual MCQ.
4. **`lastModel` race** (section 6) makes per-model quality tracking unreliable.
5. **The few-shot example is country-specific.** The `CONCEPT_SYSTEM` shape example uses rupees throughout (`server/prompts.ts` lines 126-128). Models copy few-shot details, so learners elsewhere may get rupees. That breaks the founder rule "nothing hardcoded per country". Use a neutral unit ("coins", or `{currency}` taken from the intent).
6. **Golden run is manual, with no stored baseline.** Nothing compares pass rates between prompt versions or models; `scripts/golden-report.json` is overwritten each run.
7. **Model names are hardcoded and will go stale**: `gemini-flash-lite-latest` for research (`api.ts` line 547), `NVIDIA_DEFAULT = 'nvidia/nemotron-3-ultra-550b-a55b'`, the Gemini preference list in `geminiChain`.
8. **Multiple Gemini keys rotate on quota errors** (`GEMINI_API_KEYS`, `api.ts` lines 93-94, 298-306). Using several free keys to get around per-key quota may break the provider's terms (from memory, unverified). Remove it, or limit it to "paid key first, free key as backup" with a warning.

### Actions

| Action | Calls saved / quality gain | Notes |
|---|---|---|
| **JSON schema per prompt**, one source of truth in `server/schemas.ts`, used three ways: provider schema mode, a validator before sealing, and the golden checks. Gemini: `responseJsonSchema` (or `responseSchema`). OpenAI-compatible: `response_format: {type: 'json_schema', json_schema: {strict: true, schema}}`, falling back to `json_object`, then to plain text. OpenRouter: only route to models that support it (its `require_parameters` option); NVIDIA NIM has its own guided-JSON option. (Provider features from memory; verify each.) | Fewer `BAD_JSON` retries; fewer dropped items | Keep the text parser as a last resort |
| **Repair instead of re-asking**: on a parse or schema failure, send only the broken reply and the error to the fast model with a short "fix this JSON" prompt, not the whole lesson prompt again. | ~70% fewer input tokens on retries | |
| **Temperature per task**: 0-0.2 for `CHECK`, `SOURCEQ`, `SAMEQ`, diagnose; 0.4 for lessons; 0.7 for projects, trace, combine. Some newer models reject custom temperature (the custom path already retries without it). | More consistent grading | |
| **Blind-solve check** for MCQ and number items without a code check: one fast call per lesson batch gets the items without keys and answers them; any item where the blind answer differs from the key is dropped or rewritten. Off in saver mode at first; measure on the golden set whether it pays for itself. | Catches wrong keys before the learner sees them | ~+20% tokens on lessons when on |
| **Small thinking budget for deep rungs and extended numericals** instead of zero (Gemini `thinkingBudget`), compared on golden. | May replace the blind-solve check for maths | Thinking tokens bill as output (already counted in `parseUsage`) |
| **Fix the few-shot example** (neutral currency, varied setting). | Removes country bias | Bump `PROMPT_VERSION` |
| **Prompt caching by design**: keep each system prompt byte-identical across calls (it is: fragments are constants, and the English line is a fixed prefix), put all variable data in the user message, and record cached tokens. Gemini 2.5+ and OpenAI-style providers cache long identical prefixes automatically (from memory: minimum ~1,024 tokens; verify). `CONCEPT_SYSTEM` and `OUTLINE_SYSTEM` are above that. | Cheaper and faster lesson calls on supporting providers | See section 8 |
| **Cache identical requests on the server**: outline by (normalised query, depth, material hash, prompt version, model) for 24 h; Wikipedia lookups already cached. Lessons are already stored on the device. | Saves repeats (retries after a closed tab) | Small |
| **Model per task**: fast model for outline, rungs 0-2, check, judge, gloss, story, bridge; strong model for rungs 5+, extended numericals, diagnose, compare, transfer. (Mostly matches today's tiers.) Move model names into one dated `server/models.json` the learner can override in Settings. | Predictable | |
| **Golden as a release gate**: (planned; no `npm run golden` script exists yet, today run `node scripts/golden-run.ts --all` by hand) `npm run golden -- --all --baseline` writes `scripts/golden/<promptVersion>-<model>-<date>.json`; a compare script prints per-check pass rate deltas; release blocked if pass rate drops more than 2 points or any sealed-key leak appears. Use a fixed model list per run. | Regressions caught before users | Costs quota: run on a paid key or spread over days |
| **Metrics per prompt version and model** (local, shown in Settings and the golden report): golden pass rate; `BAD_JSON` rate; items dropped by leak filter, by dedupe, by blind solve; `calc` mismatch rate; numerical unverified-step rate; "Report a mistake" count per 100 lessons; tokens and seconds per lesson. | Know what to improve | |

---

## 8. Paid models: most value per unit of money

### Current state

- Strong model per provider (`OPENROUTER_STRONG_MODEL`, `NVIDIA_STRONG_MODEL`, `CUSTOM_STRONG_MODEL`; Gemini uses its own list).
- Output caps per call: 1,536 small, 4,096 fast, 8,192 strong, 12,288 extended (`server/api.ts` `TOKENS`, `SMALL_TOKENS`, `EXTENDED_TOKENS`).
- Real token counts from provider replies, else characters/4 marked as an estimate (`server/tokens.ts` `parseUsage`), per day, per provider, per call type; daily token limit (default 300,000) and saver mode (default on) in Settings; daily call cap 600.
- No money figures anywhere.

### Which tasks deserve the strong model

| Task | Model | Why |
|---|---|---|
| Outline | Fast + grounding | Structure is checked by code; research supplies facts |
| Lesson rungs 0-2 | Fast | Gentle content; the learner is waiting |
| Lesson rungs 3-4 | Fast, strong when not in saver | Formulas start; numbers checked by code |
| Lesson rungs 5-7, extended numericals | Strong | Hardest to get right; least checkable |
| Check (grading text answers) | Fast, low temperature | Short; a stronger model helps only for long "why" answers. Option: strong for `why` items only |
| Diagnose after misses | Strong | Rare, high value |
| Judge, gloss, story, bridge, dedupe | Fast (or the cheapest "lite" model) | Short and checked |
| Projects, transfer, compare, combine, trace | Strong when not in saver | Learner-initiated, rare |

### Prompt caching per provider (from memory, unverified; check each provider's docs)

| Provider | How | What we should do |
|---|---|---|
| Gemini 2.5+ | Implicit caching of repeated prefixes is automatic; reported as `cachedContentTokenCount` in `usageMetadata`. Explicit context caching (`cachedContents`) has a storage charge per hour and a minimum size | Rely on implicit caching; record `cachedContentTokenCount`; explicit caching not worth it for one learner |
| OpenAI and many compatible APIs | Automatic for prompts over ~1,024 tokens; `usage.prompt_tokens_details.cached_tokens` | Record cached tokens; price them separately |
| OpenRouter | Passes through the underlying provider's caching and reports cached tokens; some models need explicit cache markers | Record; no special handling at first |
| DeepSeek | Automatic prefix cache; reports hit/miss tokens in `usage` | Record |
| Anthropic via OpenAI-compatible layer | Its own docs call that layer for testing; native caching needs `cache_control`, which the compatible layer may not expose | Note in `docs/PROVIDERS.md` |

`parseUsage` today ignores cached-token fields, so a paid learner's cost estimate would be too high on providers that discount cached input.

### Batching

Batch APIs (Gemini, OpenAI; from memory, at a discount, results within hours) fit one job: "Prepare this whole course for tomorrow" (all concepts, rungs 0-2). P2, opt-in, shown with an estimate first.

### Spend estimate and bill-shock protection

1. **Price table the learner can edit** (Settings, saved in the data folder): per provider + model: input, cached input, output price per 1 million tokens, and a currency code. Ship it **empty**, or with a dated default file that says "check your provider's page; prices change". The app never claims to know the price.
2. **Spend view**: today, this week, this month; per call type; "about X per lesson" from the last 20 lessons; in the learner's currency (whatever code they typed; no exchange rates).
3. **Money cap per day** next to the token limit: warn at 80%, stop new model calls at 100% with a clear message; learner-initiated "continue anyway for this lesson" button.
4. **Before expensive actions** (raise depth to Ultra on a 30-concept course, "Prepare course", compare a long syllabus): show a rough estimate and ask.
5. **Free vs paid key detection is not possible reliably**; ask the learner once: "Is this a paid key?" Paid: saver off by default suggestion; free: saver on.
6. **Tell learners to set the provider-side limit too** (from memory: OpenRouter keys can have a credit limit; Google Cloud has budget alerts, not hard caps). Link from the key screen.
7. Keep the daily call cap (600) as the last line against a loop.

---

## 9. Security, privacy and legal for a public open-source release

### Already good

- Server binds `127.0.0.1`; Host and Origin checks block other sites and DNS rebinding; POST needs Origin and JSON content type (`server/api.ts` `handleApi`).
- Provider keys never go to the browser in local mode; answer keys sealed; provider error bodies never sent to the client; keys scrubbed from logs.
- SSRF guards on the custom provider and the reader (`server/custom.ts`, `server/agents/webreader.ts`), documented in `docs/THREAT-MODEL.md`.
- CSP, `nosniff`, `no-referrer`, empty Permissions-Policy, `frame-ancestors 'none'` (`server/main.ts`).
- Dependencies are few; `npm ci --ignore-scripts` in CI; Dependabot for npm and actions.
- Vite dev server denies `.env*`, key files and `server/` (`vite.config.ts`).

### Gaps and actions

| Area | Gap | Action | Priority |
|---|---|---|---|
| Secrets at rest | `.env.local` and `.learnos-keys.json` written with default permissions in the app folder | Data folder in user profile; files mode `0600`; atomic writes | P0 |
| Secrets in releases | Nothing stops a maintainer zipping their own `.env.local` or `data/` into a release | Release script builds from a clean CI checkout only; CI step fails if `.env*`, `data/`, `*.learnos-keys*` appear in the artifact | P0 |
| CI actions | Not pinned (`ci.yml` has a TODO) | Pin by commit SHA; `permissions: contents: read` (done) | P1 |
| Supply chain | No audit, no licence check, no SBOM | `npm audit --omit=dev` (fail on high in prod deps), `license-checker`-style allow-list (MIT, Apache-2.0, BSD, ISC, OFL for fonts), CycloneDX SBOM attached to releases, `SHA256SUMS` and GitHub artifact attestations for ZIPs | P1 |
| Node runtime in the ZIP | Must come from nodejs.org | Download in CI and verify against the signed SHASUMS file | P1 |
| CSP | Allows `accounts.google.com` script and Google APIs connect for Drive sign-in, which is "planned, not built" per README; `style-src 'unsafe-inline'` | Drop Google entries until Drive ships; check KaTeX works without inline styles (it uses inline `style` attributes, so `'unsafe-inline'` for styles may have to stay; acceptable) | P1 |
| LAN mode | Plain HTTP; owner cookie valid 30 days; one shared lockout counter | Warn "home Wi-Fi only"; owner cookie 7 days; per-address lockout; list paired devices with "forget" | P1 |
| Hosted header trust | Token limit from the client | Server-side ceiling (section 6) | Before hosted |
| Learner-typed personal data | Sent to providers | One line under the topic box: "Do not type names, addresses or other personal details" (PRIVACY.md says it; the screen does not) | P0 |
| Security contact | `SECURITY.md` email is a placeholder | Real address or GitHub private vulnerability reporting | P0 |

### Licences

| Item | Licence (from package metadata or memory) | Obligation |
|---|---|---|
| learnos | AGPL-3.0-only (`LICENSE`, `package.json`) | Anyone who runs a modified version for others over a network (hosted, and arguably LAN guests) must offer them the source. Add a "Source code" link (repo URL + version) in Settings/About. Releases include `LICENSE` and a written offer or link to the exact tag. |
| React, Express, compression | MIT | Keep notices in `THIRD-PARTY-NOTICES.txt` in the ZIP |
| Dexie | Apache-2.0 (checked in `node_modules/dexie/package.json`) | Keep notice; include NOTICE file if present |
| pdf.js (`pdfjs-dist`) | Apache-2.0 (from memory) | Same |
| KaTeX and its fonts | MIT (from memory; fonts ship inside KaTeX) | Same |
| Node.js runtime (bundled in ZIP) | MIT plus bundled third-party licences | Ship Node's `LICENSE` file inside `node/` |
| Wikipedia text | CC BY-SA (shown on source cards: `server/sources.ts` "free to share under CC BY-SA") | Lessons are model-rewritten from short extracts. Show the grounding sources with title, link and licence on every lesson (already in "Where this comes from") **and in every export**: `src/publish.ts` (static web page) and `src/export.ts` (LaTeX, .bib) do not carry the sources, licence line or "AI draft" label today. Add both. |
| Wikimedia Commons images | Per-image licence; author and licence shown (`ConceptImages.tsx`) | Keep; images are hot-linked from `upload.wikimedia.org`, so the learner's IP and the image name reach Wikimedia: list this in `PRIVACY.md` |
| OpenAlex metadata | CC0 (from memory) | None; a courtesy credit |
| Web search results (Tavily, Brave, Exa) | Each API's terms; some restrict storing results (from memory) | Store only title, URL and a short snippet (as now); read each provider's terms before release |
| Model output | Provider terms; some forbid use by minors or certain uses | Show provider terms links on the key screen |

### Privacy notice and age

- `PRIVACY.md` and `Legal.tsx` are drafts; contact is a placeholder. For P1: name the controller (for a self-run app, mostly the learner and their chosen providers; say plainly that the project receives nothing), list every outbound call: AI provider, search provider, Wikipedia, Wikimedia images, OpenAlex, Crossref, pages opened in the reader, GitHub update check (new), Google Drive (if shipped).
- Age 13+ self-declared. For a tool that runs on the learner's own machine with their own keys, the project collects no data, which lowers but does not remove risk. Provider terms may need 18+ (from memory, unverified). Get one legal review before the public release; state the result in the README.

---

## 10. Quality process

### Current state

- CI (`.github/workflows/ci.yml`): `npm ci --ignore-scripts`, both `tsc` checks, `vitest run`. Not run: lint, `vite build`, the golden checks beyond the offline part, e2e, audit.
- Tests: 49 files, 415 tests passed on the scratch copy. One new file (`src/a11y.test.tsx`, axe + Testing Library + jsdom) errored there because its packages were added to `package.json` after the lockfile I installed from, and `tsc -p tsconfig.app.json` reports 5 implicit-`any` errors in that file. Make sure `package-lock.json` is committed with those packages and the file type-checks, or CI fails.
- `oxlint` passes; not in CI.
- Golden: offline checks in vitest; live run manual (`docs/GOLDEN.md`).
- PR template with a checklist (signed-off commits, tests, no emoji/streaks/tracking, no secrets, privacy docs).

### Test layers to have

| Layer | Tool | What | When |
|---|---|---|---|
| Unit | vitest | Engines, sealing, leak filter, parsers, schemas, migrations | Every push |
| Component + a11y | vitest + Testing Library + axe (started in `src/a11y.test.tsx`) | Home, ConceptCard phases, Settings, error boundary | Every push |
| Server contract | vitest against `handleApi` with a fake provider | Every endpoint, error codes, origin checks, caps | Every push |
| End to end | Playwright with a **mock OpenAI-compatible provider** on `http://127.0.0.1:<port>` (allowed by `server/custom.ts` for localhost in local mode) returning fixed lessons | First run (age gate, key, outline, lesson, guess, questions, grade), offline reload, backup/restore, upgrade from previous release's data fixture | Every push (Chromium); Firefox + WebKit nightly |
| Packaging smoke | CI on Windows, macOS, Linux runners | Unzip the release ZIP, start it, `GET /healthz`, load the page headless, stop | Every release tag |
| Golden live | `scripts/golden-run.ts` with baseline compare | 40 topics, pass-rate delta, leak count | Before every release that touches prompts, models or parsers |
| Hand review | `docs/GOLDEN.md` 10 lessons | Teaching quality | Before every release |
| Red team | `server/redteam.test.ts`, `server/injection.test.ts` (exist) plus a live jailbreak list | Answer leaks, prompt injection via pasted material and pages | Before every release |

### CI gates (in order)

`npm ci` → `oxlint` → both `tsc` → `vitest run` → `vite build` (fail if the main chunk is over 450 KB minified) → Playwright smoke → `npm audit --omit=dev` → licence allow-list → no secret files in tree.

### Release checklist (put in `docs/RELEASE.md`)

1. CHANGELOG entry; version bumped (SemVer); `PROMPT_VERSION` bumped if prompts changed.
2. All CI gates green on the tag.
3. Golden run on at least one fast and one strong model: pass rate not lower than the last release by more than 2 points; zero sealed-key leaks. Report saved in `scripts/golden/`.
4. Hand review of 10 lessons signed off.
5. Upgrade test: install previous release, create a course, answer questions, install new release over it, check courses, progress and grading of old questions.
6. Rollback test: go back one release; the app shows the "newer data" message, not a blank screen; restore from the automatic backup works.
7. ZIP smoke test on Windows, macOS (Apple silicon), Linux; first-run timing noted.
8. Release notes in plain English: what changed, anything the learner must do, known problems.
9. `SHA256SUMS`, SBOM, attestations attached.

### Accessibility

Keyboard-only path through a lesson; visible focus; screen-reader labels on the guess box, hints and grading results; colour contrast in both themes; `prefers-reduced-motion`; text resize to 200%. Replace `window.prompt` and `window.alert` used for the passphrase (`src/localdata.ts`) with an accessible dialog. Run axe in CI on the main screens and do one manual screen-reader pass (NVDA on Windows, VoiceOver on macOS/iPad) before P1.

---

## 11. Things a careful team would remove or rework

| Item | Where | Why | Do |
|---|---|---|---|
| Building the app on the learner's machine | `scripts/start.mjs` | Needs devDependencies, network, native binaries; slowest and most fragile step | Ship built `dist/` in releases |
| Running `.ts` directly in production | `server/main.ts` via Node type stripping | Fails on Node builds without TypeScript (seen here) | Compile to JS for releases |
| Learner files in the app folder | `data/`, `.env.local`, `.learnos-keys.json` | Lost on update by ZIP; easy to zip and share by mistake | OS user-data folder |
| Non-atomic answer-key store with FIFO eviction | `server/seal.ts` | Data loss (section 3) | Encrypt keys into lessons |
| Build diary shipped as an app view | `src/devlog.ts`, `DevLog.tsx`, `/#/log` | Internal notes in a public product; 15 KB in the main bundle | Move to `CHANGELOG.md` |
| Internal review file named `CONDOM-REPORT.md` at the repo root | repo root, also named in `vite.config.ts` deny list | Odd name for a public repo; contains security findings | Rename to `docs/SECURITY-REVIEW.md`; remove fixed findings |
| Stale plan | `docs/LAUNCH-PLAN.md` says Express is not installed and there is no server | Misleads contributors | Mark superseded by this file or update |
| Legacy `/api/config` endpoint | `server/api.ts` lines 911-927 | Duplicates `/api/keys` with weaker checks | Remove |
| Rotating several Gemini keys on quota errors | `GEMINI_API_KEYS` in `server/api.ts` | May break provider terms (unverified) | Remove or restrict |
| Hardcoded model names | `api.ts` (`NVIDIA_DEFAULT`, Gemini preference list, research model) | Go stale; break silently | `server/models.json`, dated, learner-overridable |
| Rupees in the lesson few-shot | `server/prompts.ts` lines 126-128 | Country bias against the founder rule | Neutral example |
| Google sign-in and Drive in CSP and code while "planned, not built" | `server/main.ts` CSP, `src/drive.ts` | Wider attack surface and privacy text for a feature not shipped | Feature-flag off and drop from CSP until ready |
| `window.prompt` / `alert` for passphrases | `src/localdata.ts` | Not accessible; looks like a phishing prompt | App dialog |
| Two global module variables used as per-call state | `lastModel`, `usage` in `server/api.ts` | Wrong model recorded under overlap | Per-call record |
| Reports that never leave the device | `src/reports.ts` | Wrong lessons never reach maintainers | Prefilled GitHub issue, learner-sent |

---

## 12. Replacing the apps and subscriptions students pay for

Founder goal: learnos should be strong enough that a student cancels these. Constraints that stay: no answer-giving (learnos guides; sealed keys), no streaks or points, English only, desktop/laptop/tablet only, own keys, lessons labelled "AI draft".

All competitor features below are **from memory, unverified**. No prices are given on purpose; check each product's current pricing page before quoting anything.

### What students pay for, and what learnos has today

| Category (examples) | Job the student pays for | learnos today (files) | Gap that would make them cancel |
|---|---|---|---|
| Flashcards and spaced repetition (Anki, Quizlet) | Remember facts and terms long-term; make cards fast from notes; review on a schedule; import shared decks | FSRS review per **concept**, mixed across courses (`src/engine/fsrs.ts`, `review.ts`, Home "due" list); notes per concept; Markdown/LaTeX/.bib export (`export.ts`) | Card-level review of terms, definitions and formulas taken from each lesson (the `term`, misconceptions and items already exist); quick "make cards from my notes / pasted text / PDF"; import of Anki `.apkg` or CSV decks and export to them; a fast keyboard review screen. FSRS-4.5 with default weights is fine; learner-tuned weights later |
| Homework help (Chegg, Photomath, Brainly) | Get unstuck on a specific problem tonight | By design no answers. Has hint ladder, diagnose after misses, "explain another way", step back to prerequisites, numerical steps checked in code (`ConceptCard.tsx`, `server/diagnose.ts`, `numerical.ts`) | **"I'm stuck on this problem"**: paste or photograph (from a laptop/tablet camera) a homework problem; learnos identifies the concepts it needs, checks which the learner knows, and coaches step by step with hints and checks of the learner's own steps, never the final answer. This is the honest replacement; say plainly it will not hand over answers |
| AI tutors (Khanmigo, ChatGPT study mode, Gemini guided learning) | Patient explanation on any topic; Socratic questions; works with my material | Topic to course, guess-first lessons, misconception-aware teaching, grounded on Wikipedia/web, sealed answers, explain-back, own-material paste and PDF (`material.ts`) | Follow-up questions about the current lesson ("why does X?") in the margin, answered with the same leak rules and grounding (founder rule: no chat UI, so a margin "Ask about this" box with short answers, not a chat); better use of the learner's own PDFs and slides throughout a course, not only for the outline |
| Interactive courses (Brilliant, Khan Academy) | Structured path, interactive problems, visuals, a sense of progress | Course graph with prerequisites, depth levels, test-out (`TestOut.tsx`), Atlas map, number drills, function plotter (`PlotIt.tsx`), KaTeX formulas, Commons images | More interactive item types (drag to order, fill the blank, label a diagram, graph reading); visuals generated as data (plots, simple diagrams) rather than only images; a curriculum mapping for the learner's exam board, built from pasted syllabus (exists: `CompareCourse.tsx`) and research |
| Notes apps with AI (Notion, Obsidian + plugins) | One place for notes, linked, searchable, summarised | Notes per concept, Book view, Ctrl+K search, LaTeX export, static page publish (`Book.tsx`, `publish.ts`) | Markdown export of the whole Book as a folder of linked files (Obsidian-compatible), import of a Markdown folder as material, full-text search across notes and lessons, backlinks between concepts |
| Exam prep and question banks (past-paper sites, exam-board apps) | Practise exam-style questions under time, see weak areas, before a date | Exam countdown per course (`examDays` in `review.ts`), mixed review, More questions, mistake-aware review | Timed mixed practice set built from all due concepts; exam-style question formats per level (from pasted past paper structure, no hardcoded boards); a weak-areas report per course before the exam date; printable practice sheet |
| Citation and research tools (Zotero, Perplexity, Elicit) | Find good sources fast, cite them correctly, summarise papers | OpenAlex papers, Crossref check (`server/agents/citation.ts`), `.bib` export, reader with quality gate (`webreader.ts`), web search with own key | Zotero-compatible export (RIS/CSL-JSON) per course; "sources for this claim" on lesson sentences; paper summaries grounded only on the abstract (`GLOSS_SYSTEM` exists) shown in a reading list per course |
| Language-learning apps | Not in scope (English only, no other languages) | — | Out of scope by founder rule |

### Top gaps fed into the task list

1. Card-level spaced review of terms, formulas and misconceptions from lessons, plus Anki/CSV import and export (P1, L).
2. "I'm stuck on this problem" coaching mode, no answers (P1, L).
3. "Ask about this" margin box for the current lesson, grounded and leak-checked (P1, M).
4. Timed mixed exam practice and a weak-areas report before an exam date (P1, M).
5. Obsidian-style Markdown folder export and import (P2, M).
6. More interactive item types and generated diagrams (P2, L).
7. RIS/CSL-JSON export and a per-course reading list (P2, S).

---

## 13. Prioritised build tasks

Each task: size, then how we know it is done.

### P0: before sharing with friends

| # | Task | Size | Acceptance check |
|---|---|---|---|
| P0-1 | Make the answer-key store safe: atomic write with `.bak` (same pattern as `server/datafile.ts`), never overwrite an unreadable file, load `.bak` if the main file is bad | S | Test: corrupt the key file mid-write (truncate), restart, all old keys still grade; test that an unreadable file is never replaced by a smaller one |
| P0-2 | Move learner files to the OS user-data folder, with one-time copy from the old app-folder locations; `0600` permissions on key files; atomic `.env.local` writes | M | Fresh start creates files only in the user-data folder; an old install's files are copied and the app says so; `ls -l` shows `-rw-------`; doctor prints the folder |
| P0-3 | Automatic backup before upgrade: when the running version differs from the last writer's, copy snapshot + key store to `backups/<version>-<date>/`, keep 5 | S | Simulated upgrade creates one backup folder; a sixth upgrade removes the oldest |
| P0-4 | Release ZIP per OS with bundled Node, built `dist/`, server compiled to JS, production packages, launchers, licences (CI workflow on tag) | L | On clean Windows, macOS and Linux VMs with no Node: unzip, double-click, first page in under 20 s; `GET /healthz` ok in CI on all three runners |
| P0-5 | Fix `npm start` for developers: run `npm install` (or stop with a clear message) when `package-lock.json` is newer than the installed state, not only when `express` is missing | S | Add a dependency, `npm start` installs or tells the user; no "cannot resolve" build error |
| P0-6 | Tablet on plain HTTP: replace `crypto.randomUUID` in `src/localdata.ts`; hide passphrase protection and offline on insecure origins with a note | S | On `http://<LAN IP>` the owner's tablet changes reach the disk snapshot within 10 s; no console errors |
| P0-7 | First-lesson speed: start concept 1 rungs 0-1 (and its Wikipedia lookup) when the outline arrives; show stage text while waiting | M | Time from "Start course" click to first concept text drops by at least the outline-to-click gap in a scripted run; stage text visible during waits |
| P0-8 | Fix the rupees few-shot; bump `PROMPT_VERSION` to p8 | S | Golden run on 5 non-India topics shows no rupees unless the learner's place uses them |
| P0-9 | CI green with the new test packages: lockfile committed, `src/a11y.test.tsx` type-checks, add `oxlint` and `vite build` to CI | S | CI run on a PR passes all steps |
| P0-10 | Support basics: real security contact; bug template fields (version, install type, provider/model, prompt version, doctor output); "Copy setup report" in Settings; log file in the data folder; `unhandledRejection` handler | M | A friend can file a useful issue without help; killing a request mid-flight does not stop the server |
| P0-11 | Version `0.1.0`, `CHANGELOG.md`, version shown in Settings and bug reports; remove `/#/log` DevLog from production | S | Settings shows `0.1.0`; `/#/log` shows Not found in a production build |
| P0-12 | Privacy line under the topic box ("no personal details"); provider age/terms note on the key screen | S | Visible on first run |

### P1: before a public release

| # | Task | Size | Acceptance check |
|---|---|---|---|
| P1-1 | Encrypt answer keys into lessons (AES-GCM, per-install secret); remove the 8,000-key store and its eviction; backups carry keys when passphrase-protected | L | Restore a backup on a second machine with the passphrase: old questions grade; without it: a clear message, no crash; no `.learnos-keys.json` growth |
| P1-2 | JSON schema per prompt (`server/schemas.ts`): provider schema mode where supported, validation before sealing, golden checks use it; JSON repair call instead of full re-ask | M | `BAD_JSON` second calls drop by at least half on the golden run; schema tests for every prompt |
| P1-3 | Golden as release gate: stored baselines, compare script, `npm run golden` (not yet added); per-prompt-version metrics (pass rate, leaks, dropped items, tokens, seconds) | M | A deliberately broken prompt fails the compare; report saved per release |
| P1-4 | Price table, spend view in the learner's currency, daily money cap with 80% warning, cached-token accounting (`parseUsage` reads cached fields) | M | With a test price table, 10 lessons show a spend equal to tokens × price within 1%; at the cap new model calls stop with a clear message |
| P1-5 | Per-task temperature; blind-solve check for MCQ/number items without code checks (off in saver mode); `lastModel` race fixed | M | Golden: wrong-key rate measured before/after; lesson `meta.model` correct under two parallel calls (test) |
| P1-6 | Dexie `VersionError` page and rollback test; migration test fixture per schema | S | Opening newer data with an older build shows the message and the backups folder button |
| P1-7 | In-app update notice from GitHub Releases (daily, can be turned off, listed in PRIVACY.md) | S | Older build shows "version X available"; switch off stops the request (checked in call list) |
| P1-8 | Playwright e2e with a mock provider: first run, lesson, guess, grade, offline reload, backup/restore, upgrade from previous release | L | Runs in CI under 5 minutes on Chromium |
| P1-9 | Supply chain: pin actions by SHA, `npm audit --omit=dev`, licence allow-list, SBOM, `SHA256SUMS`, attestations, third-party notices in ZIP; release built only from CI | M | Release page lists all four artifacts; CI fails on a GPL-incompatible or unknown licence |
| P1-10 | Licences and attribution: AGPL "Source code" link with version in the app; sources, CC BY-SA line and "AI draft" in `publish.ts` and `export.ts` outputs; privacy notice lists every outbound call; one legal review of age and provider terms | M | A published page and a LaTeX export show sources, licence and "AI draft"; README states the legal review outcome |
| P1-11 | Code signing for Windows and notarisation for macOS (or illustrated first-open instructions if no budget) | M | No SmartScreen block / Gatekeeper block on a clean machine, or the README pictures match what testers see |
| P1-12 | Bundle split: lazy-load non-first-screen views; precache KaTeX CSS and main fonts; size budget in CI | S | Main chunk under 400 KB minified; formula renders offline after first visit |
| P1-13 | LAN hardening: "home Wi-Fi only" warning, per-address lockout, 7-day owner cookie, paired-device list with Forget; firewall hint | S | Tests for lockout per address; Network screen shows devices |
| P1-14 | Remove/rework list: rename `CONDOM-REPORT.md`, mark `LAUNCH-PLAN.md` superseded, remove `/api/config`, drop Gemini multi-key rotation (or restrict), model names in dated `server/models.json`, Drive/Google out of CSP until shipped, accessible passphrase dialog | M | Grep finds none of the removed items; CSP has no Google hosts |
| P1-15 | Accessibility pass: axe in CI on main screens, keyboard-only lesson, one NVDA and one VoiceOver run | M | Zero serious axe findings; written notes from both screen-reader runs |
| P1-16 | "Send report to maintainers": learner-confirmed prefilled GitHub issue from "Report a mistake" and from the crash screen | S | Clicking opens a GitHub new-issue page with fields filled and nothing private unless shown first |
| P1-17 | Card-level spaced review (terms, formulas, misconceptions from each lesson) with a keyboard review screen; Anki CSV/`.apkg` import and CSV export | L | A learner can review 20 cards in under 3 minutes with keys only; an exported deck imports into Anki (manual check) |
| P1-18 | "I'm stuck on this problem" coaching: paste or photo a problem, map to concepts, coach step by step, check the learner's own steps, never the final answer (red-team tests for leaks) | L | Red-team set of 30 "just give me the answer" attempts leaks nothing; 10 real homework problems coached to the learner's own answer in the hand review |
| P1-19 | "Ask about this" margin box: short grounded answers about the current lesson, leak-checked, counts against limits | M | Leak tests pass; answers cite the lesson's sources |
| P1-20 | Timed mixed exam practice from due concepts and a weak-areas report per course before the exam date | M | A course with an exam date offers a timed set; report lists the 3 weakest concepts from graded answers |
| P1-21 | Prefetch the next rung while the learner answers questions (not in saver mode, respects token and money caps); lesson call not blocked by judge calls | S | Next rung opens with no wait in a scripted run; saver mode makes no prefetch calls (call list) |

### P2: later

| # | Task | Size | Acceptance check |
|---|---|---|---|
| P2-1 | Electron shell (same server in-process, tray, auto-update via GitHub Releases), only if friend-beta feedback asks for it | L | Install, update and uninstall work on Windows and macOS; data restored from the disk snapshot on first run |
| P2-2 | Streaming partial render (hook and explanation before items) over SSE with server-side sealing | M | First text in under 4 s on a fast model |
| P2-3 | "Prepare this course" with provider batch APIs, estimate shown first | M | A 20-concept course prepared overnight at the batch price; estimate within 20% |
| P2-4 | Local HTTPS for tablet mode (self-made CA the learner trusts once) | M | Tablet gets offline and protection |
| P2-5 | Hosted beta: per-user concurrency, server-side token ceiling, shared stores, monitoring, cost alerts, legal review | L | Load test of 50 simulated learners with no cross-user waits beyond the global ceiling |
| P2-6 | Obsidian-style Markdown folder export/import; full-text search with backlinks | M | Exported folder opens in Obsidian with working links |
| P2-7 | More interactive item types (order, fill-in, label a diagram, read a graph) and generated plots/diagrams | L | Each type graded by code; golden checks cover it |
| P2-8 | RIS/CSL-JSON export; per-course reading list with abstract-only glosses | S | Imports into Zotero (manual check) |
| P2-9 | Learner-tuned FSRS weights after enough reviews | M | Fitted weights improve predicted recall on the learner's own history (offline test) |
| P2-10 | Optional, opt-in, per-report crash sending (shown before sending) | M | Nothing is sent without a click; report content matches what was shown |

---

## 14. Measured facts used above

- `vite build`: main JS 581.94 KB (180.13 KB gzip), CSS 33.46 KB, KaTeX JS 259.30 KB, pdf.js 444.21 KB + worker 1,271.91 KB, `dist/` 3.8 MB, build 1.7 s.
- `vitest run`: 49 files, 415 tests passed; 1 error (`jsdom` missing in the scratch install, from packages added after the lockfile I used).
- `tsc -p tsconfig.app.json`: 5 implicit-`any` errors in `src/a11y.test.tsx`. `tsc -p tsconfig.node.json`: clean. `oxlint`: clean.
- System prompt sizes (characters, excluding shared fragments): `CONCEPT_SYSTEM` 10,881; `OUTLINE_SYSTEM` 5,300; all others under 1,800.
- Node 22.22.1 on this Linux machine has no TypeScript support (`ERR_NO_TYPESCRIPT`).
- The project's own `node_modules` has no `katex` or `pdfjs-dist` although both are in `package.json`.
