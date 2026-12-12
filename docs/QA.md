# QA without a real AI

Run: `npx vitest run e2e/journeys.test.ts` (about 25 seconds, no network, no real key).

## How it works

- `server/fakeai.ts` is a fake OpenRouter-shaped provider, installed as the global `fetch`. It answers outline, lesson, More questions, check, diagnose and re-explain requests for any topic (the topic is echoed into titles and sentences). Every other URL fails like an offline network.
- It can also answer badly on purpose (`BAD_KINDS`): truncated JSON, not JSON, empty, wrong types, missing rungs, injection text in fields, the answer leaked into the hook, giant arrays, `__proto__` keys, a provider echoing the key, 429, 500 and a timeout. Use `fake.script` (one entry per call), `fake.rule` (per call), `fake.modelRule` (per model) and `fake.tweak` (edit the good reply).
- `e2e/journeys.test.ts` sends real HTTP requests to `handleApi` (hosted mode, key in the headers) and checks structure and safety only, never content quality. Five fixtures (calculus, biology, history, programming, law) are in `FIXTURES`.

## The 10 journeys

1. New course: outline valid, ids unique, prerequisites acyclic (5 subjects).
2. First lesson: no answer fields in the response, items sealed, hooks do not hold the answer, bad figures cleaned.
3. Injection text (learned, previous, material, taught, learner words) reaches a prompt only inside a fence.
4. Each bad reply gives a clean error or a repaired result, never a crash (outline and lesson, every kind).
5. A 429 moves to the next model and the first rests; one model only gives a clean error.
6. More questions: no repeats, no earlier answers, new keys.
7. Re-explain uses a method not used before; a repeat is retried once and flagged.
8. Learned links point only at entries that were sent.
9. PREVIOUS re-plan keeps `was` only for ids that were sent.
10. The key never appears in a response, log line or error, even when the provider echoes it.

## Known failures

None open. The bad-reply bugs found here (wrong-typed or empty outline, lesson with no questions, 2000 items per rung) are fixed. The collection of bad AI replies is `server/fixtures/bad/` (50 cases), run by `server/robustness.launch.test.ts`.

Also seen, not asserted: model-written outline text (title, oneLine) goes back into the lesson prompt as JSON data, not inside a `<<<...>>>` fence.

## Browser end to end

`npm run e2e` runs Playwright on `e2e/browser/*.pw.ts` (`ask`, `journeys`, `tablet`). The server it starts uses the fake AI (`e2e/browser/fake.ts`), so there is no network and no real key. The first run needs the Playwright browser download.

Journeys covered:

1. Add a key in Settings, create a course for a typed topic, see the plan.
2. Open the first lesson, answer one question right and one wrong, see feedback and no answer before trying.
3. Ask for More questions and a re-explanation; check they differ from before.
4. Reload the page: progress, keys and the plan are still there; export and import the data file.
5. Break the provider (wrong key, then offline): a plain error message appears, nothing crashes, and the key is not shown anywhere.
