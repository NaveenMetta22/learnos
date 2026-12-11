# Everything planned in the Perplexity research, numbered, with where it stands

Sources: the 10 "Learning Ecosystem" PDFs (doc numbers 1 to 10 in brackets) and the long chat export (chat).
Status: DONE = works in learnos now. PART = a simpler version exists. NO = not built. DROPPED = research said not to build it.

## A. Ways a learner starts (doc 6 s3.1, doc 7 s3)
1. Curiosity / hunch explorer, bridges a wild question to real concepts: PART (one text box takes any topic; no "bridge" step yet)
2. Course or lecture companion, drop slides or a syllabus PDF: NO
3. Exam-in-a-few-days triage with a countdown: NO
4. Root-repair mode, trace a stuck problem to the school-level root: PART (step back to the prerequisite after 3 misses)
5. Method / language / craft builder (CEFR A1 to C2, programming, IRAC): NO
6. PhD / postdoc frontier studio, multi-paper synthesis: NO

## B. Screens and tools (doc 6 s2, doc 10 s3 and s5, doc 1)
7. Atlas map of everything you know: DONE
8. Workbench with a quiet tutor in the margin, no chat box: DONE
9. My Book, your own words, printable: PART (Markdown export; no PDF, LaTeX, Word, Typst)
10. Depth switcher: DONE (cumulative Basic / Medium / Advanced / Ultra; Basic = minimum to understand dependants, Ultra = research level)
11. Zoom-scale slider, everyday to structural to micro to atomic: NO
12. Discipline profile selector; desk reshapes per field: NO
13. Living Memory Canopy, green to amber, never resets: PART (filled, half, empty circles and a dashed "due" ring)
14. Focus Lens, one card at a time, for ADHD and screen readers: NO
15. Cold start with three starter cards: PART (one box instead)
16. Ctrl/Cmd+K command search: DONE (Ctrl/Cmd+K quick switch)
17. Ink canvas for formulas and diagrams (Excalidraw): PART (dot-grid pen pad)
18. Handwriting to maths recognition: NO
19. Split PDF reader with highlight to card: NO
20. Chart, function plotter, argument-map blocks: NO
21. Typed links between cards (causes, special case of, uses maths from): NO
22. Atomic concept cards, Zettelkasten style: PART (notes per concept)
23. Wikipedia-style topic card and research-paper cards in the margin: DONE (Wikipedia card, OpenAlex paper cards, citation check)

## C. The learning loop (doc 7 s4, s13, s14, s16; doc 3 s6 to s8)
24. Predict, explain, practise: DONE
25. Zero answer reveal, enforced in code: DONE (leak filter on hints, feedback, explanations)
26. Hint ladder that steps down, not up: DONE
27. Anti wheel-spinning, drop to a prerequisite: PART
28. Build-your-own-answer, nine stages: NO (our loop is shorter)
29. Transfer ladder T0 to T6: PART (core, new-situation, why items; no T3 to T6 yet)
30. Own-words checking with a rubric: PART (text answers checked by the model)
31. Language polish of written answers: NO
32. Scaffolding that fades as you improve: NO
33. Interleaved and mixed practice: NO
34. Implicit prerequisite credit (FIRe): PART (prerequisite gate exists; no review credit flowing down yet)
35. Spaced repetition with FSRS: PART (fixed gaps 1, 3, 7, 16, 35 days)
36. Mastery model per concept: PART (rule-based, not Bayesian)
37. Misconception engine and cross-subject Error-DNA linking: NO
38. Gaming detector (hint spamming): NO
39. Linking engine, tie new ideas to what you know: NO
40. Confidence versus result gap: NO
41. Explain-back mode: NO

## D. Depth and goals (doc 7 s10, doc 2 s4, doc 5 s7)
42. Three depth levels Basic, Medium, Advanced: PART (we use 8 levels, Notice to Frontier; the slider groups them into 4)
43. Goal profile with deadline setting target depth: PART (from your stage)
44. Syllabus or handbook upload sets depth targets: NO
45. Epistemic badges: lab verified / primary text / analogy / open question: NO
46. Lineage card per concept, origin to today: PART (past-to-present story timeline, checked against Wikipedia; not a card per concept yet)
47. Why-things-fail comparative prompts: NO
48. Project goal (IoT room controller) expanded into a concept path: PART (field page with cross-course projects: plan, how, why, findings)

## E. Motivation and wellbeing (doc 1 s2, doc 10 s2)
49. No streaks, points or feeds: DONE
50. "Aha" consolidation pause: NO
51. Wonder / rabbit-hole side branch with no grading: PART (closed teaser only)
52. Low-effort visual play when energy drops: NO
53. Clean stop signal, "good place to stop": DONE (Pause)
54. Daily 3-minute root puzzle: NO
55. 2 to 5 minute rest prompts: NO
56. Verified mastery and transfer trail: NO

## F. Sharing and school (doc 1 s3 to s6)
57. Publish a clean page (Digital Garden, Substack): NO
58. Guided Bridge packs, shareable without giving answers: NO
59. Small study circles, peer question swap: NO
60. Teacher and parent view, class misconception radar: NO
61. LMS connection (LTI, Moodle): NO
62. Teacher review queue that replaces "AI draft" labels: NO

## G. Sources and truth (doc 7 s12, doc 6 s6.2, doc 5 s6)
63. Block unverified claims: PART (labelled "AI draft"; real sources being added)
64. Compact citation badge on every fact and image: PART (source cards carry links; no badge on every fact)
65. Retrieval from Wikipedia, OpenAlex, Crossref, Semantic Scholar: PART (Wikipedia, OpenAlex, Crossref done; Semantic Scholar not)
66. Wikimedia Commons images with licence line: NO
67. Source quality labels A to D: NO
68. Contested-topic rules: NO
69. Symbolic, unit and dimension checker (SymPy, KaTeX): PART (worked-example arithmetic is recomputed in code; no units or symbols yet)
70. Zotero and JabRef .bib sync, claim to DOI check: NO
71. Law pack with jurisdiction and date tags: NO
72. Language pack with voice: NO
73. Nine discipline profiles: NO

## H. The agents (doc 6 s4.2, doc 7 s8, doc 8 s4.2)
The research first said 11 agents, then its own red-team (doc 8) said collapse them into 2 fast calls plus code. learnos has 4 hidden roles.
74. Planner (intake and syllabus parser): DONE as outline
75. Lesson author (storyteller plus visual spec): DONE as concept
76. Answer checker (own-words rubric): DONE as check
77. Re-explainer (root drop, explain another way): DONE as reexplain
78. Diagnostic probe agent: NO
79. Curiosity bridge agent: NO
80. Grounded retrieval agent: DONE (Wikipedia, OpenAlex, safe web reader, no model)
81. Socratic guide agent: PART (hints are written inside the lesson)
82. Transfer challenge generator: NO
83. Safety and zero-reveal critic: PART (done by code instead)
84. Orchestrator and goal planner: NO

## I. Platform and architecture (doc 3, doc 8, doc 6 s5 to s6)
85. Web-first, local-first app: PART (web app, data in the browser; not yet installable or offline)
86. Data stays on the device: DONE (IndexedDB)
87. SQLite in the browser, CRDT sync, end-to-end encrypted: NO
88. Several AI providers with automatic fallback: PART (several Gemini keys and models fall back; OpenRouter key can be saved but is not yet used as fallback)
89. Daily token cap per user: NO
90. Pre-computed shared concept packs served from a CDN (80% of traffic with no model call): NO (packs are cached per device only)
91. Plugin SDK with a protected core: NO
92. Thin desktop shell (Tauri) later: NO
93. Local small model for offline hints: NO
94. Monorepo, Turborepo, open-source licence: NO

## J. Security, privacy, law (doc 9, doc 4)
95. Encrypt local data with a passphrase key: NO
96. Defences against prompt injection (OWASP LLM top 10): PART
97. Only this page may call the API: DONE
98. Six-stage secure build, SBOM, signed releases: NO
99. Zero-PII logging: PART
100. Consent flow for under-age learners, privacy law (India DPDP; EU docs assumed GDPR): NO
101. Opt-in anonymous research statistics: NO

## K. Research project and partners (doc 4, doc 5 s17)
102. Controlled evaluation study of whether it works: NO
103. Frontier-lab partnership programmes: NO
104. Open licence for the code and content packs: NO (decision pending)

## L. Things the research said NOT to build
Own operating system or hardware; chat as the main screen; "show answer" on demand; photo-solve; camera or emotion detection; "learning styles" matching; streaks and points; machine-only certificates; selling learner data; a promise that everything is paper-backed; all 11 agents on every message. learnos follows all of these.

## M. Things you asked for that the research did not have
One box for any topic ("Class 9 Science USA Laws of Motion"); examples from the learner's own life and country; depth earned, not assigned by age; many subjects and courses; pause, resume and "learned in class today"; Hindi and India focus; build log page. All DONE except Hindi.

## N. Added since the first list (done in this build)
Practical block (formula, derivation, why, factors, checked worked example); prerequisite gate with Overview screen; compare with another course and add what is missing; field page and project workspace; dock (Back, Home, Recents); settings (name, several API keys, erase data); build log with agents and engines.

## O. Still to do, grouped (updated 2026-12-11)
Done after this list was written: number drills, test-out of fundamentals, Transfer tab with challenge writer, OpenRouter backup, optional own material (pasted text, .txt, .md).
Learning: diagnostic probe, curiosity bridge, interleaved practice, explain-back, confidence gap, gaming detector, fading scaffolds, FSRS review, Bayesian mastery, misconception engine.
Content: material intake (PDF, slides), zoom-scale slider, discipline profiles, typed links between cards, epistemic badges, image sources with licences, plotters and diagrams, Hindi.
Product: PDF or Word export of the Book, installable and offline, passphrase encryption, token cap, shared pre-computed packs, teacher and parent view, publish a page, study circles, LMS, local small model.
Trust and law: server-side answer grading, consent for under-age, opt-in statistics, signed releases, licence choice, evaluation study.
