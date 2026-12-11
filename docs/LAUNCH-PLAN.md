# Launch plan

Written 2026-12-11 from reading the code. Nothing in the app was changed.

How to read this:
- **DONE** = works in the code today. **PARTLY** = a smaller or unfinished version exists. **NOT STARTED** = nothing in the code.
- **(not verified)** = I read it in a doc or guessed it; I did not prove it.
- Evidence I did check: `npx vitest run` passed today, 11 files, 126 tests.

---

## The 5 things that matter most (read this if nothing else)

1. **There is no real server yet.** The whole backend is a plugin inside the Vite dev server (`server/api.ts`, `apiPlugin`). It only accepts calls from `localhost:5173`. `deploy/` says on every file: "PLANNED skeleton. Not tested." Express is not installed. `deploy/Dockerfile` runs `server/main.js`, which does not exist. Nothing can go online until this is built.
2. **Keys are shared, not per learner.** Today a key typed in Settings is written into one file on the server (`.env.local`). On a hosted site, the first learner's key would be used for everyone. "Bring your own key" needs a new design before launch.
3. **"Fetch fresh data for every new topic" is only half true.** The course *plan* uses a Google web search only when the provider is Gemini, and the result is cached for 24 hours. Lessons use one short Wikipedia summary. Nothing fetches news or this year's data.
4. **Ultra stops at "now".** No prompt asks for "where the field is going". **Basic** has no "check that nothing essential is missing" step.
5. **The lesson loop is 3 of 4 steps.** Hook, teach, check exist. "Why this matters to you" (motivation) is missing, and the prompt still writes the hook as a guessing question.

---

## 1. Where we are in a launch process

A big company moves an app through these gates in order. Each one must pass before the next.

| # | Stage | What it means | Status | Evidence |
|---|---|---|---|---|
| 1 | Idea | Who is it for, what problem, what "good" looks like | DONE | `README.md`, `FEATURES.md` (research list of 104 ideas with status) |
| 2 | Design | Screens, data flow, architecture on paper | PARTLY | `docs/THREAT-MODEL.md` has a data-flow diagram; `docs/DEPLOY.md` has a target shape. No written product spec, no screen designs, no success numbers |
| 3 | Build | Write the app | PARTLY | Client is large and works locally (25 components, 9 engine modules). Backend is dev-only. Google sign-in is only a Drive token (`src/drive.ts`), no accounts |
| 4 | Test | Automatic tests plus people checking quality | PARTLY | 126 unit tests pass. `docs/GOLDEN.md` has 40 fixed topics and a 10-lesson hand review, but the live run is manual and there is no saved report. No browser (end-to-end) tests |
| 5 | Security review | Someone tries to break it | PARTLY | `CONDOM-REPORT.md` (static review only). Several findings since fixed in code (for example `vite.config.ts` now blocks `.learnos-keys*`). Still open: no per-user rate limits, no CSP (a browser rule that blocks injected scripts), no live test |
| 6 | Privacy / legal review | Lawyer checks age rules, privacy policy, provider terms | NOT STARTED | `PRIVACY.md` and `src/components/Legal.tsx` say "draft, not reviewed by a lawyer". Age gate is a self-declared 13+ checkbox (`App.tsx`, `learnos.age13`). Gemini terms may require 18+ (not verified, from `CONDOM-REPORT.md`) |
| 7 | Staging | A private copy online, same as production, for testing | NOT STARTED | No production server exists to stage |
| 8 | Canary / friend beta | 5 to 20 trusted people use it, you watch | NOT STARTED | Needs 7 first |
| 9 | Launch | Public | NOT STARTED | |
| 10 | Operate | Watch errors, costs, abuse; fix; back up | NOT STARTED | Only `console.log` usage lines in `server/api.ts`. No error reporting, no uptime check, no alerts |

CI/CD (CI = robots run the tests on every change; CD = robots put the change online):
- CI: PARTLY. `.github/workflows/ci.yml` runs type checks and tests. It does not run lint or `npm run build`. This folder is not a git repo here, so I could not see whether CI ever ran on GitHub (not verified).
- CD: NOT STARTED.

---

## 2. What an app like this must contain

Ordered by priority: what blocks a friend beta first.

| # | Part | Exists today | Missing | Why it matters | What we will do |
|---|---|---|---|---|---|
| 1 | **Server** (the program online that talks to AI) | Vite dev middleware only | A standalone server (Express or Hono; `docs/DEPLOY.md` says Hono, the brief says Express: pick one) with a start command | Without it nothing can go online | Move the `handlers` object out of `server/api.ts` into `server/main.ts`; keep every check (origin, body cap, JSON-only, fence) |
| 2 | **Per-learner keys** | One shared `.env.local` file | Key per learner | Otherwise learner A pays for learner B, and B can delete A's key via `/api/keys` | Keep the learner's key in their browser and send it with each request (never stored on the server), or have the browser call the provider directly. Founder's own key only for the founder |
| 3 | **Limits** (stop abuse) | One global cap: 600 model calls a day (`dailyCap`) | Per-user and per-IP limits | One bot could use up the cap for everyone | A small counter per IP and per signed-in user |
| 4 | **Legal** | Draft privacy page, 13+ checkbox, AI-draft banner on every lesson | Lawyer-checked privacy policy, terms, contact page, age decision, provider-terms decision | Children will use a school-level app; provider terms may forbid it | Founder + lawyer decide age (18+ is simplest); engineer writes pages |
| 5 | **Login** | Google button only for Drive backup; token lives in memory | Real sign-in (who is this person) | Needed for per-user limits and for backup without asking every time | Google sign-in, store only an ID, no profile data |
| 6 | **Data** | All learner data in the browser (IndexedDB, via Dexie). Drive backup works but is **not encrypted** (Settings says so) | Encryption of the backup; a test that restore works on a second device | Lose the browser = lose everything unless backed up | Encrypt before upload; one restore test in the beta checklist |
| 7 | **Sealed answers store** | One JSON file on disk, max 8000 entries, oldest deleted | A real database (Postgres is in the plan) | On a busy site, old lessons will say "question expired" | Move to Postgres when the server is built |
| 8 | **Monitoring** (know when it breaks) | `console.log` lines | Error reports, uptime check, cost alert | You will not know it is down | Uptime ping + error log + provider spend caps |
| 9 | **Analytics without tracking** | Nothing (on purpose) | Counts only: lessons made, errors, cost per day | You need to know if it works without spying | Server-side counters, no cookies, no IDs, shown on an admin page |
| 10 | **Admin** | `/api/status` shows provider and usage for the local user | A founder-only page | To see cost, errors, block abuse | Protected page reading the counters from #9 |
| 11 | **Support** | `SECURITY.md`, issue templates | A contact email and a "report a wrong lesson" button | Wrong AI lessons will happen; people need a way to say so | Button that copies the lesson ID and prompt version into an email or GitHub issue |
| 12 | **Frontend** | Works; accessibility checked in code only | Live accessibility test, mobile check | ADHD and screen-reader learners | Run axe (an automatic accessibility checker) once before beta |
| 13 | **Product** | One box, depth slider, ladder, review, projects, trace, transfer | Motivation step, fresh-data step, Ultra future, Basic coverage check (see section 5) | These are the founder's own rules | Section 5 and 7 |

---

## 3. How the app actually teaches today

### 3.1 Step by step

1. **Learner types one line** (and may paste notes). Client: `getOutline` in `src/api.ts`.
2. **Research (optional).** If no notes were pasted AND the provider is Gemini AND `RESEARCH` is not `off`: `server/agents/curriculum.ts` asks Gemini with Google Search to list real course modules (`MODULE:` lines). Only kept if Google returned real source links. Cached 24 hours per query (10 minutes if nothing found). With OpenRouter or NVIDIA this step never runs.
3. **Plan.** `OUTLINE_SYSTEM` turns the line (+ research + notes) into 4 to 8 concepts (up to 40 for a pasted list), each with prerequisites. Depth choice (basic/medium/advanced/ultra) changes how many and how deep.
4. **Lesson.** When a concept opens, `/api/concept`:
   - looks up 1 to 2 Wikipedia summaries for the concept's "term" (6-second limit, `findSources`);
   - asks `CONCEPT_SYSTEM` for rungs 0 and 1 first (fast model), deeper rungs later (strong model);
   - **seals** every question: the answer is kept on the server (`server/seal.ts`), the browser gets only the question, options and hints;
   - the lesson is saved in the browser (`packs` table) and reused. It is not refreshed later.
5. **Screen order** (`src/components/ConceptCard.tsx`, phase starts at `'explain'`): hook line (`rung.predict`) → explanation → "Think of it like this" example → formula block and number drill (rung 3+) → buttons "Got it, try questions" / "Explain another way".
6. **Checks.** 4 questions per rung: 2 core, 1 transfer (new situation), 1 why. Multiple choice and numbers are graded by code on the server; text answers are graded by `CHECK_SYSTEM`. The explanation after a question is released only after a right answer or two misses. Up to 3 hints; fewer offered if the learner is rushing (`habits.ts`).
7. **Unlock.** Code only, never the AI (`src/engine/depth.ts`):
   - next *concept* opens when this one is "cleared": 3 different correct answers on rung 0, 2 of them with at most 1 hint, one of them a transfer or why;
   - next *rung* is "mastered" when: 3+ correct, 2 with ≤1 hint, includes a transfer AND a why, across 2 sessions at least 20 hours apart;
   - rungs above the chosen depth show only a closed "wonder" teaser;
   - two wrong in a row = "protection mode" (slow down message, no new rung offered);
   - 3 misses in the last 4 = offer to go back to a prerequisite.
8. **Review.** `src/engine/review.ts` + `fsrs.ts` (FSRS = a published formula for when you are about to forget) bring concepts back on Home and in the course view, mixed between courses (`interleave`).

### 3.2 Every prompt

All in `server/prompts.ts` (version `p2`) unless noted. Every call also gets the prefix "Write all learner-facing text in English only" (`rawCall`). "Guard" = what code does so the AI cannot cheat or break things.

| # | Name | Purpose | Input | Output | Guard |
|---|---|---|---|---|---|
| 1 | `OUTLINE_SYSTEM` | Plan the course | learner's line, depth, optional notes (`<<<MATERIAL`), optional web modules (`<<<RESEARCH`) | `ok`, clarify question + options, intent (level, stage, subject, field, region, topic, goal), concept list with prereqs | Notes and research fenced as data (`fence`); 300-char query cap, 12,000-char notes; client checks shape; `topics.ts` checks a pasted list is fully covered |
| 2 | `CONCEPT_SYSTEM` | Write one concept's lesson for chosen rungs | intent, course, concept, earlier concepts, rungs, already-asked questions, Wikipedia text (`<<<SOURCES`) | per rung: predict, explanation, example, practical (formula, derivation, drill, worked example), 4 items; plus misconceptions, wonder, readNext | Answers sealed on server; leak filter on hints (`leak.ts`); worked-example maths recomputed (`calc.ts`); bad items dropped |
| 3 | `CHECK_SYSTEM` | Grade a written answer | question, reference answer, learner answer | correct / partly / incorrect + feedback | Learner text marked untrusted; feedback replaced if it leaks the answer (`leaksAny`) |
| 4 | `REEXPLAIN_SYSTEM` | Explain again in a different style | intent, concept, failed explanation and style, learner's words | style + text | Discarded in the browser if it leaks an answer |
| 5 | `GLOSS_SYSTEM` | 2-sentence plain summary of a paper | level, concept, paper title + abstract | text | "Only what the abstract says"; no code check |
| 6 | `PROJECTS_SYSTEM` | 3 project ideas from what is known | stage, region, known / learning concepts, existing titles | ideas (title, kind, pitch, uses, steps) | Needs ≥1 known concept; safety rule in prompt only |
| 7 | `EXTEND_SYSTEM` | Add deeper concepts when depth is raised | stage, region, new depth, existing concepts | up to 4 new concepts | Prompt only |
| 8 | `STORY_SYSTEM` | History timeline of an idea | Wikipedia history sections | milestones (year, text) + thread | Strong: each year must appear in the Wikipedia text with 2 matching words nearby (`verifyMilestones`); thread kept only if 60% of its words are from the text |
| 9 | `COMPARE_SYSTEM` | Compare with another syllabus | pasted outline (fenced), existing concepts | covered pairs + missing topics | Fenced; client limits |
| 10 | `TRANSFER_SYSTEM` | One new real-life challenge using several concepts | intent, concepts, previous challenges | scenario, task, key points, hints | Key points sealed on server; shown only after answering |
| 11 | `TRACE_SYSTEM` | "Where does this everyday thing come from" | thing, level, region | stages, jobs, options, 3 checks | Checks sealed |
| 12 | `COMBINE_SYSTEM` | Projects that mix 2+ fields | fields + cleared concepts | 3 projects | Needs 2+ fields |
| 13 | `RESEARCH_SYSTEM` (`server/agents/curriculum.ts`) | Find real curricula with Google Search | cleaned query (emails, long numbers removed) | `MODULE:` lines | Kept only with real grounding links; links come from Google's metadata, never the model's words |

Not a teaching prompt: the key test in `/api/keys` sends "Reply with the single word ok."

### 3.3 Agents and engines

`server/agents/` (helpers the server calls):
1. `curriculum.ts` — Gemini + Google Search finds what real courses contain (section 3.1 step 2).
2. `citation.ts` — checks a DOI (a paper's permanent ID) on Crossref, gets who cites it from OpenAlex, writes BibTeX. No AI.
3. `webreader.ts` — reads any public https page (no site list; a quality check flags junk), obeys robots.txt, blocks private network addresses. No AI.

Also in `server/`: `sources.ts` (Wikipedia + OpenAlex lookups, history story), `seal.ts` (answer vault).

`src/engine/` (rules in the browser, no AI):
1. `levels.ts` — names R0–R7 (Notice, Name, Explain, Quantify, Model, Formalise, Design, Frontier) and the 4 depths (Basic = up to rung 2, Medium = 4, Advanced = 6, Ultra = 7).
2. `depth.ts` — who unlocks what (section 3.1 step 7).
3. `grade.ts` — exact grading of multiple choice and numbers.
4. `leak.ts` — stops hints and feedback from giving the answer away.
5. `calc.ts` — safely recomputes worked-example and drill maths.
6. `fsrs.ts` — the forgetting-curve formula.
7. `review.ts` — which concepts are due for review.
8. `habits.ts` — spots rushing (fewer hints), mixes review across courses; also has `confidenceGap`, **not used by any screen**.
9. `mastery.ts` — a probability that you know a concept; **not used by any screen** (only tests).
10. `topics.ts` — cleans a pasted list and checks the plan covers every line.

### 3.4 What it ASSUMES

1. The AI knows the subject well enough. Most lesson facts come from the model's memory.
2. One Wikipedia summary (about 1,100 characters) is enough grounding for a concept.
3. The model correctly guesses the learner's stage and country from one line.
4. Multiple choice with 4 options is a fair test; 3 correct answers + a day's gap = real understanding.
5. Learners are honest: progress lives on their device and can be edited (`seal.ts` says so).
6. The learner is 13+ and reads English.
7. The server is on the learner's own computer.

### 3.5 What it does NOT do

1. Does not check lesson facts against any source after writing (only the history timeline is checked).
2. Does not fetch news, statistics or anything from this year for lessons.
3. Does not refresh an old lesson when the world changes.
4. Does not show the generated `misconceptions` or `context` fields anywhere (generated, saved, never displayed).
5. Does not tell the learner *why this matters to them* before teaching.
6. Does not check that Basic covers everything essential.
7. Does not let a teacher review lessons.
8. Does not show Google's required "Search suggestions" chip: the server returns `chip`, the client never uses it (may break Google's grounding terms; not verified).

---

## 4. Sources: where every fact comes from

| Source | Used for | When | Stored? | Verified? | If nothing is found |
|---|---|---|---|---|---|
| Model memory (Gemini / OpenRouter / NVIDIA) | Almost all lesson text, questions, plans, projects | Every call | Lesson saved in browser + Drive backup | No. Only arithmetic is recomputed, and answers are sealed | This *is* the fallback |
| Google Search via Gemini grounding | Which modules a real course has (plan only) | New plan, no notes pasted, Gemini only, cached 24 h | Links (`basis`) saved with the course; the page text is not | Partly: links come from Google, not the model. The module lines are still the model's words | Plan from memory; "Where this comes from" tab says so |
| Wikipedia summary | Grounding for each lesson | Each new concept lesson, 6 s limit, cached 1 h | Title + link (`grounding`) saved with the lesson; text not | No check that the lesson matches it | Lesson from memory; the tab says "No web page was found" |
| Wikipedia full article (history sections) | History timeline | When the source panel opens | Not saved (1 h server cache) | **Yes**: each year matched to the text | Shows raw history text, or nothing |
| OpenAlex (open database of research papers) | Paper cards; "recent work" in the story | Advanced: relevant papers. Ultra: most-cited + last 4 years. Story: last 2 years (advanced/ultra) | Not saved (1 h cache) | Titles, years, counts are real data; the plain summary (`GLOSS`) is AI | Panel says which service failed (`problems`) |
| Crossref | Checking a paper's DOI, BibTeX | When the learner presses cite | Not saved | **Yes**: DOI exists and title matches ≥60% | "Crossref has no record" |
| Allow-listed web pages | Reading a source inside the app | When the learner opens one | Not saved | No (shown as excerpt + link) | Falls back to the summary already held |
| `readNext` book titles | "Suggested reading" | With the lesson | Saved | No; screen says "titles only, check them yourself" | Hidden |

**Is every source backed up?** No.
1. Only links are saved, never the text the lesson was based on. If a page changes, you cannot show what the lesson used.
2. The Google `basis` links are redirect links on `vertexaisearch.cloud.google.com`. These usually expire (not verified), so old course plans will have dead "Based on" links.
3. Drive backup copies everything in the browser, not encrypted.

---

## 5. Gaps against the founder's rules

For each: what happens today, what is missing, the smallest change. **Nothing below has been done.**

### 5.1 "Every new topic must fetch the internet and current data"

Today:
1. Plan: Google Search only with Gemini; skipped with OpenRouter/NVIDIA or when notes are pasted; cached 24 h; it searches for *curricula*, not for current facts.
2. Lesson: one Wikipedia summary. No news, no "this year".
3. Saved lessons are reused forever.

Smallest changes:
1. `server/api.ts` `outline`: also run `research()` when notes are pasted (the research then fills gaps, the notes still lead). One condition change: drop `!material &&`.
2. `server/agents/curriculum.ts`: add a second short grounded call, `CURRENT_SYSTEM`: "Using web search, list up to 6 facts from the last 2 years about <topic> in <region>: new rules, numbers, events, tools. One line each: `NOW: <fact> | <year>`. If none, reply NONE." Pass the lines to `CONCEPT_SYSTEM` as `<<<CURRENT ... CURRENT>>>` and save the grounding links in the lesson's `grounding`.
3. `CONCEPT_SYSTEM`: add "If a CURRENT block is given, use at least one item in the explanation or example for rungs 2 and up, and say the year."
4. Non-Gemini providers: say honestly on screen "Fresh web data needs a Gemini key" (one line in the "Where this comes from" tab). No other free search API is wired in.
5. Lessons older than N days (`fetchedAt` already exists in `db.ts` `putPack`): show "This lesson is from <date>. Refresh?" button.

### 5.2 "ULTRA = history, present, future"

Today:
- `OUTLINE_SYSTEM` ultra: "how the field developed, the factors that limit it, and what researchers are working on now". Has past and present. **No future.**
- `CONCEPT_SYSTEM` rung 7: "what is still open". No history, no present-day data, no direction.
- `EXTEND_SYSTEM` ultra: "how the field developed and current research questions". No future.
- Story panel gives real history + papers from the last 2 years, but only as a side panel.

Smallest change (wording only):
1. `OUTLINE_SYSTEM`, ultra definition: "... plus three closing concepts in this order: (a) how the field developed, with the key turning points; (b) where it stands now: current methods, real uses and the numbers that matter today; (c) where it is going: open problems, active directions and what would change if they were solved. Never predict dates or invent trends; describe directions researchers themselves name."
2. `CONCEPT_SYSTEM`, rung 7: "Frontier = past → present → next: one line on how we got here, what is true now (use CURRENT if given), the open questions, and the directions being tried. Mark anything uncertain as uncertain."
3. `EXTEND_SYSTEM`: same three words "past, present, future" in the ultra line.
4. `src/engine/levels.ts` `DEPTHS` ultra blurb: add "from its history to where it is going".

### 5.3 "BASIC = everything necessary, with guided learning"

Today:
- `OUTLINE_SYSTEM` basic: "the MINIMUM a learner needs ... including the neighbouring ideas" (4–6 concepts). Good intent, but nothing checks that it is complete.
- Basic stops at rung 2 (Explain). Guidance exists: 3-step hint ladder, "explain another way", step back to prerequisite, protection mode.

Missing:
1. A completeness check. The research step finds real curricula, but nothing compares the Basic plan with them.
2. A visible "path": the learner is not told "you need these 5 things, you have 2".

Smallest changes:
1. `OUTLINE_SYSTEM` basic: "basic = every idea a learner must have to use this topic correctly, no more: list them, then cut anything a learner could skip without misunderstanding the topic. If RESEARCH is given, every module that is a foundation of the topic must be covered by a concept."
2. Reuse `topics.ts` `missingTopics` (already written for pasted lists) to compare research `MODULE:` names against the plan, and show "Not covered: ..." on the course page. No new engine.
3. Guided: in `CourseView`, show "Step 2 of 5 — next: <title>" (the `step` prop already exists on `ConceptCard`).

### 5.4 The lesson loop: curiosity hook → motivation → teach → check

| Step | Status | Where |
|---|---|---|
| Curiosity hook | PARTLY | `rung.predict` shown as the first line (`ConceptCard.tsx` line 357). But `CONCEPT_SYSTEM` still calls it "a question asked BEFORE explaining; learner guesses" and "predict-first". The screen no longer asks for a guess, so it is a question with no answer box. Fallback text if missing is the generic "What do you think is going on here?" |
| Motivation ("why this matters to you") | **MISSING** | No field in the prompt, nothing on screen. `context` (the life setting the model chose) is generated and never shown |
| Teach | DONE | explanation + example + formula block + drill; "explain another way" |
| Check | DONE | 4 sealed questions, hints, server grading |
| Fix wrong ideas | PARTLY | `misconceptions` generated, saved, never shown |

Smallest changes:
1. `CONCEPT_SYSTEM`: rename the meaning of `predict` to `hook`: "one short curious line about the learner's own life that this rung will answer. It is read before the explanation; the learner does not answer it." Keep the JSON field name `predict` so saved lessons still work. Also change rung 0 text "predict-first" to "hook-first".
2. `CONCEPT_SYSTEM`: add one field per rung, `"why": string // one sentence: what the learner can do or understand in their own life after this rung`. Show it under the hook in `ConceptCard.tsx`.
3. `ConceptCard.tsx`: show `misconceptions` after the explanation as "A common mix-up: ... Actually: ...".
4. Bump `PROMPT_VERSION` to `p3` so the golden run and old lessons can be told apart.

---

## 6. What the user gets at the end of each stage

### Friend beta (5 to 20 people you know, 18+)
1. A web address on your domain, with HTTPS.
2. Type a topic → a course plan with "Based on" links → lessons that start with a hook, a "why it matters" line, then teaching, then questions.
3. Their own key, kept in their browser; your key never used for them.
4. Progress saved in their browser; Drive backup they can restore on another device.
5. A "report a wrong lesson" button.
6. Known limits written on the start screen: AI drafts can be wrong; English only; not for children.

### Public launch
Everything above, plus:
1. Google sign-in.
2. Lawyer-checked privacy policy, terms, age rule, contact page.
3. Per-user limits, so nobody can drain the service.
4. Encrypted Drive backup.
5. Fresh-data step on every new topic (with a Gemini key), Ultra with past/present/future, Basic checked against real curricula.
6. Founder can see errors, cost and usage counts (no tracking of people).
7. Each release passes the 40-topic golden run and the 10-lesson hand review.

---

## 7. Next 10 tasks, in order

| # | Task | Who | Done when (test) |
|---|---|---|---|
| 1 | Decide: age rule (18+ recommended for beta), which countries, which provider tiers; read current Gemini/OpenRouter/NVIDIA terms; set spend caps on every key | Founder (+ lawyer for public launch) | A short note in `docs/` with the 3 decisions and the date the terms were read; spend caps visible in each provider console |
| 2 | Lesson loop fix: hook wording, "why it matters" field, show misconceptions, `PROMPT_VERSION = 'p3'` (section 5.4) | Engineer | Golden run on 10 topics: every rung 0 has a non-empty hook that is not the fallback, and a `why` line; misconceptions visible on screen |
| 3 | Ultra and Basic prompt wording (sections 5.2, 5.3 point 1) | Engineer, founder reviews wording | 3 ultra golden topics: last 3 concepts are history / now / directions. 3 basic topics: hand review says nothing essential missing |
| 4 | Fresh-data step `CURRENT_SYSTEM` + research also with pasted notes (section 5.1 points 1–4) | Engineer | For "electric vehicles India Class 10", a new lesson's "Where this comes from" tab lists at least one link from the last 2 years; with a non-Gemini key the screen says fresh data is unavailable |
| 5 | Standalone server: move `handlers` into `server/main.ts` (pick Express or Hono once), `npm start`, same origin/body/JSON checks; fix `deploy/Dockerfile` | Engineer | `docker compose up` on a laptop serves the app; all 126+ tests pass; `curl` from another origin gets 403 |
| 6 | Per-learner keys: browser holds the key and sends it per request; remove `/api/keys` and `/api/config` file writes in hosted mode | Engineer | Two browsers with different keys: each call uses its own key (check server log shows different masked keys); no key ever written to disk on the server |
| 7 | Limits + monitoring: per-IP limit, error log, uptime ping, cost counters on a founder-only page | Engineer | 100 fast requests from one IP get 429 after the limit; turning off the provider key shows an error on the admin page within 1 minute |
| 8 | Show Google's search chip where `basis` is shown; save a short excerpt of each grounding source with the lesson | Engineer | Course page shows the chip; a saved lesson still shows its source text with Wi-Fi off |
| 9 | Staging on the Cloudflare domain (for example `staging.<domain>`), CI also runs `npm run lint` and `npm run build`, CD deploys `main` to staging | Engineer, founder sets up DNS | A merged change appears on staging without manual steps; CI fails on a lint error |
| 10 | Friend beta: 5–20 people, written checklist (sign in, make 2 courses, finish 1 concept, back up, restore on another device, report a wrong lesson) | Founder runs it, engineer fixes | Every friend completes the checklist; every "wrong lesson" report has a fix or a written reason |

---

## Not verified / things I did not check
1. Whether CI has ever run on GitHub (no git repo in this folder).
2. Current provider terms (age, training on prompts, EU rules) — taken from `CONDOM-REPORT.md`, which says "from memory".
3. Whether Google grounding redirect links expire, and whether showing the search chip is required.
4. Lesson quality: I did not run the live golden run or open the app.
5. `FEATURES.md` is partly out of date: it says FSRS, Bayesian mastery, gaming detector, OpenRouter fallback and transfer generator are NO/PART, but code for all of them exists (`fsrs.ts`, `mastery.ts`, `habits.ts`, `backupCall`, `TRANSFER_SYSTEM`). `mastery.ts` and `confidenceGap` are still unused by any screen.
