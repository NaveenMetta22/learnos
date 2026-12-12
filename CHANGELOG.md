# Changelog

All notable changes to learnos are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The project uses [Semantic Versioning](https://semver.org/). No version has been released yet.

## [Unreleased]

### Added

Starting a course
- Make a course from a topic, a pasted list, or files (txt, md, pdf, pptx).
- Context lines (title, institution, level) never become topics. Numbered hierarchy is kept.
- Research from Wikipedia, OpenAlex, Crossref and optional web search.
- Course stages. Eight levels (Notice to Frontier) grouped into four depths.
- Compare with another syllabus and add what is missing.
- "Rebuild this course": re-plan that keeps the progress you already passed, with Undo.
- Links to earlier courses ("learned before").

Lessons
- A curiosity question and your guess come first. Teaching is built from the guess.
- "Why it was needed" and a teach-before-ask check.
- Formulas with KaTeX and mhchem. Formula cards and number drills that check units.
- Exact graphs with regions, data plots, a function plotter, app-drawn schematics, filtered AI figures, Wikimedia images.
- Worked numerical examples are recomputed in code. The worked answer is shown only if the last step verified.
- Hints, re-teach, diagnose, explain-back, and scaffolds that fade.
- Source cards with links.

Practice and learning
- Answer keys stay on the server and are graded there.
- Prerequisite lock on every route, an Overview screen, and a once-only test-out that cannot be farmed.
- Hint-cost credit. Spaced review (FSRS). Mixed review.
- Step back to the weakest prerequisite after 3 misses.
- Transfer tab. Exact resume of view, question and drafts.

Your work
- Notes and a scratchpad on every lesson. Search across notes (`Ctrl K`).
- My book per course. Export as Markdown, LaTeX or print/PDF, and as a static web page.
- Share a course as a study pack.
- Field page with cross-course projects.

AI and settings
- Bring your own keys: several Gemini keys, OpenRouter, NVIDIA, or any OpenAI-compatible endpoint.
- Automatic model discovery with fallback and health tracking.
- Daily token cap and saver mode.
- "What was sent": a list of every call to an AI or search service (when, what for, how big, never the text).

Devices and install
- Runs locally with `npm start`. No account. Data is kept in the browser, with a copy and 10 backups in a folder on your computer.
- Works offline on the computer once loaded (service worker).
- Tablet mode on the home network (`npm run tablet`) with a 6-digit pairing code and a guest code.
- Sync between devices with per-row merge and conflict (409) handling.
- Optional passphrase protection (Protect).
- Start scripts for Windows, macOS and Linux. `npm run doctor` checks your setup.
- English only. Desktop, laptop and tablet only (minimum width 768 px). Not built for phones.
- Licence: AGPL-3.0.

Quality
- Tests: unit, red-team, prompt-injection, accessibility (axe), 10 fake-AI journeys, Playwright browser tests, reference problems, and a collection of bad AI replies.
- QA scripts: security probes and performance budgets. See [docs/RELEASE-CHECK.md](docs/RELEASE-CHECK.md).
- CI on every push and pull request.

### Security

- Answer keys never reach the browser. A leak filter checks hints, feedback and explanations.
- Prompt-injection fences around learner text, notes and uploaded material.
- Host and Origin checks, content-type check, request size limit.
- Security headers: CSP with `frame-ancestors 'none'`, `nosniff`, `no-referrer`.
- Keys are kept out of responses, logs and errors, even when a provider echoes them.
- Tablet pairing tokens are stored hashed and bound to the device address. Per-IP lockout after 5 wrong codes. Guests cannot reach keys or settings.
- `/metrics` needs a token.
- CI actions are pinned by commit SHA.

### Known issues

- Google sign-in and Drive backup are built but switched off. They need a Google client ID.
- Hosted mode exists but has had little testing. Do not put tablet mode on the internet.
- The privacy text is a draft that no lawyer has read.
- No teacher view.
- A course deleted on one device can come back through sync (no deletion markers).
- No mixed review for a single stage.
- A test-out answer saved before the `source` tag existed still counts as "started".
- The add-topic chaining in `App.tsx` has no test.
- Reloading in the middle of a question shows the teaching figure.
- Over plain `http`, a tablet cannot work offline or turn on passphrase protection. Do that from the computer.
- Number grader, from `scripts/reference.launch.test.ts` (KNOWN BUG, `it.fails`): in some problems a right answer in another unit is refused (for example `0.064 km` for 64 m), and a wrong unit is accepted (for example `64 s` or `64 kg`). See the `knownBug` lists in `scripts/reference/*.json`.
- The reference answer shown after two misses can show floating-point noise (for example `30.000000000000004 J`).
