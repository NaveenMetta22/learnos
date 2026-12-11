# Gap analysis: research PDFs vs the app (2026-12-11)

Sources: the 10 "Learning Ecosystem" PDFs and the "best way to build a platform" chat export, read by two Haiku agents and checked against the code. Where the founder decided otherwise in chat, the chat decision wins and the PDF item is listed under "Dropped or changed by decision".

## Built
- No chat UI; Atlas map; workbench with margin panel (Notes, Scratchpad, Read more, Where this comes from); Book view; Ctrl+K search; focus mode.
- Depth levels (four: Basic, Medium, Advanced, Ultra) with cumulative tiers and the R0-R7 ladder.
- Prerequisite graph and gate; 3-question test-out; step back to a prerequisite after repeated misses.
- Zero answer reveal: answer keys sealed on the server, leak checks in code on hints, diagnose and re-explain.
- Hint ladder (3 hints, fewer when rushing); hint-abuse / rushing detector (habits.ts).
- FSRS spaced review, mixed across courses; mastery from graded answers only.
- Transfer tab, combined cross-field projects, Trace It.
- Mistake-aware Review, More questions and Explain another way (diagnose step).
- Sources: Wikipedia, OpenAlex, Crossref citation check, history timeline checked against Wikipedia; 0.75 relevance filter; web search (Gemini Google Search, Tavily, Brave, Exa) with a quality gate; in-app reader for any public site with hidden-text stripping.
- Several providers with fallback, bring your own key, output caps per call, daily call cap.
- Local-first: browser IndexedDB plus a disk copy in ./data; resume where you left off; installable and offline for saved lessons.
- Calm design: no streaks, points or leaderboards. No camera or emotion detection. No learning styles.
- Security: Origin checks, SSRF guards, CSP, no keys in the browser in local mode, secret redaction in logs.

## Partly built
- Worked-example and drill arithmetic recomputed in code; no units, symbols or algebra equivalence.
- Own-words answers graded by a model; no causal-slot rubric, no copy-paste (n-gram) check.
- Lineage: past-to-present story card; no per-concept "origin, turning points, today, open questions" card.
- Book export: Markdown only; no PDF, LaTeX, Word, .bib.
- Own material: pasted text, .txt, .md; no PDF or slides.
- Source quality: reference / ok / junk; not the A to D tiers; no "No verified source found yet" block.
- Mastery model (mastery.ts) and confidence gap exist in code but are not used on screen (confidence removed by decision).

## Not built
1. Explain-back / teach-a-novice task, and language polish of the learner's own sentence (before/after, never writes it).
2. Short diagnostic at course start that skips what the learner already knows.
3. Implicit credit: success on a harder concept credits its prerequisites (FIRe).
4. Error-DNA: general mistake signatures linked across subjects ("you hit this trap before in another course").
5. Exam-in-days path: deadline on a course, compressed reviews, mixed practice.
6. Three starter cards on Home (topic, drop material, exam).
7. PDF and slide upload turned into concepts (PDF.js).
8. Math rendering (KaTeX) and a function plotter.
9. Wikimedia Commons images with licence line.
10. Typed links between concepts (prerequisite, special case of, contrast, same maths).
11. Zoom-scale slider (everyday to atomic) and discipline profiles per field.
12. A log the learner can open of every AI and search call sent (no content stored server-side).
13. PII scrubber on outgoing requests (names, emails, phone numbers).
14. Exports: PDF, LaTeX, Word, .bib; Zotero/JabRef sync.
15. Passphrase encryption of local data; encrypted sync.
16. Teacher view, study circles, publish a page, bridge packs.
    - Built locally: study pack files (.learnos-pack.json) and a static web page from the Book. Teacher view is not built: it needs a hosted server and a consent design.
17. Jailbreak / leak test suite run before releases; accessibility (axe) check in CI.

## Built differently from the PDFs (decide or keep)
- PDFs: block any fact without a verified source. App: lessons are written by the model, grounded on Wikipedia and web pages, and labelled "AI draft". Blocking would leave many topics empty.
- PDFs: no live web search per learner turn, use pre-built shared concept packs. App: live search per new topic and lesson, cached 24 hours, as the founder asked.
- PDFs: one tutor call per turn plus deterministic engines. App: separate calls per job (lesson, check, diagnose, re-explain, meaning check). The token budget and saver mode cap this.

## Dropped or changed by the founder's decisions in chat
- English only (PDFs: German, Hindi, other scripts, voice for languages).
- Lessons teach first (PDFs: attempt-first / guess first).
- No confidence buttons or "% sure".
- Desktop, laptop, tablet only (PDFs: phone review queue, mobile controls).
- Four depths with Basic = everything needed and Ultra = history to future (PDFs: three).
- Own keys for any provider (PDFs: EU-hosted gateway with zero-retention contracts).
- Reader opens any public site behind a quality check (PDFs: fixed source list).
- Node, TypeScript, Express, AGPL-3.0, 13+ self-declaration, local clone-and-run without login (PDFs: SQLite-WASM, Yjs sync, passkeys, Tauri, 16+ pilots).
- No obfuscation or AI traps.
