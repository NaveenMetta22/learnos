# Release check

Run this before a release. Automatic checks first, then the manual list.
Related: [QA.md](QA.md) (the 10 fake-AI journeys) and [SHIP-CHECKLIST.md](SHIP-CHECKLIST.md) (push steps and open items).

## 1. Automatic checks

Run in this order from the project folder. Each must pass.

| Command | What it checks |
|---|---|
| `npm test` | All unit and launch tests (`vitest run`), including the red-team, reference, bad-reply and accessibility tests below. |
| `npx tsc -b` | Type check of app and server. |
| `npm run build` | Runs `tsc -b`, then `vite build`. Needed before the budget check. |
| `npm run lint` | `oxlint`. |
| `npm run e2e` | Playwright browser tests. See 1.1. |

CI runs the type checks, `npx vitest run` and the build on every push (`.github/workflows/ci.yml`). It does not run `e2e`, `probe` or `budget`.

### 1.1 Browser tests (`npm run e2e`)

- Runs `playwright test` on `e2e/browser/*.pw.ts`: `ask`, `journeys`, `tablet` (`flow.ts` and `fake.ts` are helpers).
- Needs the Playwright browser once: `npx playwright install chromium`.
- Playwright starts `npm run dev` on `http://127.0.0.1:5173` (or reuses it if already running).
- The AI is fake. `e2e/browser/fake.ts` answers the app's `/api` calls in Node with `server/fakeai.ts`. No network, no real key.
- The `tablet` project runs `tablet.pw.ts` at 768x1024.

### 1.2 Reference problems

- File: `scripts/reference.launch.test.ts`, data in `scripts/reference/*.json`.
- 5 subjects, 21 problems with hand-checked answers. Each expected value is also recomputed in plain JS.
- Run alone: `npx vitest run scripts/reference.launch.test.ts`.
- Things the grader gets wrong today are in "KNOWN BUG" blocks as `it.fails`. They keep the suite green. If one starts to pass, vitest fails it: remove the entry from the fixture's `knownBug`.

### 1.3 Bad AI replies

- File: `server/robustness.launch.test.ts`, replies in `server/fixtures/bad/` (`outline.json`, `lesson.json`, `format.json`).
- Each reply is sent through the real route on every provider call.
- Pass means a clean error or a safe result: no crash, no leaked key, no broken lock graph, no live markup.
- Run alone: `npx vitest run server/robustness.launch.test.ts`.
- Known failures go in the `KNOWN` list in that file (run as `it.fails`). It is empty now.

### 1.4 Accessibility

- `src/a11y.test.tsx`: axe-core on Home, Settings and the age gate (jsdom). Part of `npm test`.
- `e2e/browser/tablet.pw.ts`: axe in a real browser at 768x1024. Part of `npm run e2e`.
- Pass means no axe violations. Axe does not catch everything: do the light and dark check in section 2.

## 2. Security probes and budgets

Both scripts need a built app (`npm run build`) and Node 22.18 or newer.

### 2.1 Fake AI and a scratch server

The probes add and remove a fake key in the server's key store. Never point them at your real server.

- The fake AI is `server/fakeai.ts`, a fake OpenRouter-shaped provider (see [QA.md](QA.md)). The probes do not need a real AI: they add the fake key `sk-or-v1-PROBEFAKEKEY...` and check it never comes back in a response.
- Start a scratch server with its own data folder, key file and metrics token:

```bash
LEARNOS_OPEN=0 PORT=8787 METRICS_TOKEN=probe-token \
  LEARNOS_DATA_DIR=$(mktemp -d) LEARNOS_KEYS_FILE=$(mktemp -d)/keys.json npm start
```

On Windows PowerShell set the same variables with `$env:NAME='value'` first.

### 2.2 `scripts/qa/probe.mjs`

```bash
node scripts/qa/probe.mjs --base http://localhost:8787 [--metrics-token TOKEN] [--tablet http://127.0.0.1:PORT --owner 123456 --guest 654321]
```

Flags:

- `--base`: the server to test. Default `http://localhost:8787`.
- `--metrics-token`: the server's `METRICS_TOKEN`. Without it the `/metrics` positive checks are skipped.
- `--tablet`: a test harness that honours an `x-fake-ip` header, with `--owner` and `--guest` codes (defaults `123456` and `654321`). A real tablet server sees only the real source address, so it cannot be probed this way. Without `--tablet` the pairing checks are skipped.

What it checks (each line prints `PASS` or `FAIL`):

- Server: `/healthz` answers `ok`.
- Requests: bad Host or Origin gives 403, POST without Origin gives 403, `text/plain` gives 415, a 1 MB body gives 413, names like `__proto__` and `constructor` are not endpoints.
- Files: path traversal and private files (`.env.local`, `.learnos-keys.json`, `data/`, `server/`) are not served.
- Metrics: `/metrics` is 404 without the right token, for short, long and same-length wrong tokens.
- Headers: CSP (`frame-ancestors 'none'`, no `unsafe-eval`, no wildcard `script-src`), `nosniff`, `no-referrer`, no `x-powered-by`, POST to a static path gives 405.
- Keys: the fake key never appears in `/api/status`, `/api/tier`, `/api/keys`, `/api/calls`, `/api/data`, `/api/guestcfg`, `/api/keytest`, `/api/config` or `/metrics`.
- Tablet pairing (harness only): unpaired devices get 401, 5 wrong codes give 429, the right code still works after many wrong tries, cookies are HttpOnly and SameSite=Strict, a cookie from another address is refused, guests get 403 on key and settings routes.

Pass: every line is `PASS` and the exit code is 0. Any `FAIL` makes the exit code 1. `SKIP` lines are fine only for the options you left out.

### 2.3 `scripts/qa/budget.mjs`

```bash
npm run build
node scripts/qa/budget.mjs [--pw <dir with playwright installed>] [--no-fcp]
```

It starts its own server in a temp folder on a free port, so no scratch server is needed. It exits with 2 if `dist/` is missing.

| Check | Pass |
|---|---|
| Main JS chunk | 300 KB gzip or less |
| CSS total | 100 KB raw and 20 KB gzip or less |
| Total `dist/` (without `.map`) | 6 MB or less |
| Server cold start to `/healthz` | under 2 s |
| First contentful paint (localhost, median of 5, cold cache) | under 1.5 s |

- The FCP check needs Playwright. Pass `--pw <dir>` or set `PW_DIR`, or the check prints `SKIP`. `--no-fcp` skips it on purpose.
- The script also lists the biggest chunks and the lazy chunks (pdf, katex, mhchem). They are information, not checks.
- Pass: all lines `PASS` and exit code 0. A skipped FCP check means the release is not fully checked.

## 3. Manual list

Tick each one. Write down the date, the machine and the result.

- [ ] Clean clone install on Windows. Follow the README only. `npm install`, `npm start` and `start-windows.bat` both work.
- [ ] Clean clone install on macOS (also `start-mac.command`).
- [ ] Clean clone install on Linux (also `start-mac-linux.sh`).
- [ ] `npm run doctor` gives a plain, correct answer on each of those.
- [ ] Real iPad in Safari on a home network: `npm run tablet`, open the link, pair, make one lesson, then reload.
- [ ] Older laptop (slow CPU, 4 GB RAM): start-up and one lesson feel usable.
- [ ] Slow connection (throttle to slow 3G in browser tools): the app loads, and an AI call that is slow gives a clear message.
- [ ] Light and dark mode on every main screen: Home, course Overview, lesson, practice, Atlas or map, notes and Book, Settings, the age gate and legal pages. Check contrast, focus rings and that nothing overlaps at 768 px width.
- [ ] Keys never in files or logs:
  - Run the key scan from [SHIP-CHECKLIST.md](SHIP-CHECKLIST.md) (section A). It must find only fake test keys.
  - Save a real key in Settings, then search the project folder, `data/`, the terminal output and the "What was sent" list for that key. Only the last four characters may appear.
  - Do this with a throw-away key, then delete it.

See [SHIP-CHECKLIST.md](SHIP-CHECKLIST.md) for the git, `OWNER`, licence and legal items. They are not repeated here.
