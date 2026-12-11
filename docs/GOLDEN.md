# Golden lessons

A fixed set of ~40 topics (`scripts/golden-topics.json`: maths to engineering, Class 6 to university, basic to ultra, 8 regions, 3 pasted-syllabus lists) run through the real API, with automatic checks on the result.

## Run

Offline checks (free, part of `npx vitest run`): `scripts/golden-checks.test.ts`.

Live run (spends model quota, so manual only). Start `npm run dev`, then in another terminal:

    node scripts/golden-run.ts              # first 3 topics (default)
    node scripts/golden-run.ts --n=10       # first 10
    node scripts/golden-run.ts --id=physics-05
    node scripts/golden-run.ts --all        # all topics, 2 calls each, 4s apart (--sleep=ms to change)

Needs Node 22.18+ (runs TypeScript natively; nothing to install). It sends `Origin: http://localhost:5173` as the server requires, stops at the first HTTP 429, and writes `scripts/golden-report.json`. Optional npm script (not added): `"golden": "node scripts/golden-run.ts"`.

## What pass means

Per topic, the outline and the first concept's first lesson (rungs 0 and 1) return no failures: structure valid; first concept has no prerequisites; concept titles unique; prerequisite ids exist, no cycles; every question has keyId, kind, type, prompt, hints (max 3), and 2+ options for mcq; no sealed answer keys (`correctIndex`, `answerNumber`, `referenceAnswer`, `afterwards`) in the client JSON; drills and worked examples recompute in code; no HTML or markdown markup; links are https; length bounds; no `TODO` or `{{`.
A model asking to clarify instead of planning counts as a failure. Passing does not prove the teaching is correct: that is the hand review.

## Per-release hand review (10 lessons)

Read these in the app, one sitting. Pick one each: Class 6 maths (basic); a Class 10-12 science topic with a formula; a university maths or CS topic at ultra depth; a history topic; a language topic; a non-India region (Nigeria or Brazil); a pasted-syllabus list; a music or civics topic; an engineering topic; a topic whose prompts changed this release.

For each, tick:
1. Facts are mainstream textbook; no invented studies, numbers or URLs.
2. Level matches the class: no vocabulary or notation from higher classes.
3. First concept is gentle; each next concept builds only on earlier ones.
4. Examples fit the learner's country (no assumed cars, currency, seasons).
5. Terms are defined before the questions that use them.
6. Predict question uses plain everyday words.
7. Each question has one defensible answer; wrong MCQ options are plausible.
8. Hints climb gently and none gives the answer away.
9. Worked example and drill numbers are right and units sensible.
10. Reading links open and match the topic; nothing renders as raw markup.
