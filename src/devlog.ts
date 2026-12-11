// Newest first. Updated as the build progresses so you can follow along on /#/log.
export interface LogEntry {
  when: string
  title: string
  notes: string[]
  status: 'done' | 'in progress' | 'next'
}

export const DEVLOG: LogEntry[] = [
  {
    when: '2026-12-11',
    title: 'The learning flow: Learn, Understand, Apply, Transfer',
    status: 'done',
    notes: [
      'Tabs now follow the flow. Apply starts with a short application in a new situation, then this course\'s projects. Transfer takes what you cleared in ALL your fields and suggests projects that combine two or more of them (for example a robot built from sustainable materials with a web page to control it). Anything the project needs that you have not learned comes as a small boost: one button starts a Basic course on it.',
      'A suggested project is kept only if it really uses concepts from at least two of your fields; the field and concept names are checked against what you cleared.',
      'The course page can no longer open blank: an unknown tab falls back to Learn.',
      'Not yet: a suggested combined project cannot be saved into a workspace with plan, findings and notes; it is shown as an idea only.',
    ],
  },
  {
    when: '2026-12-11',
    title: 'Trace It, server-side answer keys, plain icons',
    status: 'done',
    notes: [
      'Trace It: type any everyday thing. The model writes one curious puzzle (for example why two pens cost very different amounts), you guess first, then walk 6 to 9 stages from raw material to your hand, meeting the jobs behind each stage. Each stage can start a real course on the idea behind it. A short check of three questions follows, then three more things to trace. Nothing is hardcoded: every trace is written live. Job names are marked as not yet checked against ESCO / ILO ISCO-08.',
      'Answer keys stay on the server: questions leave it as prompt, options and hints only. Right answers, numeric answers and the explanation after an answer are held server-side (kept in .learnos-keys.json) and come back from /api/grade; the explanation is released only after a right answer or two misses counted on the server. Lessons saved before this change still grade locally. Limit: the learner still owns the device, so stored progress can be edited locally.',
      'Locks in the contents list are now a plain one-colour line padlock instead of an emoji.',
      'Fixed: a course page opened blank until a tab was clicked (stale default tab name).',
      'Not verified live: Gemini quota was used up, so Trace It, the transfer challenge and number drills were only checked with stubbed answers and tests. The sealed-answer change has no independent review yet.',
    ],
  },
  {
    when: '2026-12-11',
    title: 'Transfer tab, and fixes from review',
    status: 'done',
    notes: [
      'Transfer tab: pick one to three concepts you have cleared (from this course or others in the same field) and get a new real-life situation that needs them together. You answer in your own words; hints are two nudges that never state the answer, and the answer key shows only after a good answer. It gives no mastery credit, so it cannot be used to open locked concepts.',
      'Fixes after review: a test-out now counts only if the whole check is passed, a failed check cannot be retaken, the lesson loads right after a test-out unlocks it, number drills reject hidden implicit multiplication and ignore typos, the backup provider also covers bad keys and cooling-down models, and the material fence ignores letter case.',
      'Not verified live: Gemini quota ran out, so no model-written challenge or drill has been seen in the app yet.',
    ],
  },
  {
    when: '2026-12-11',
    title: 'Number drills, test-out, backup provider, your own material',
    status: 'done',
    notes: [
      'Number drills: the model writes a template (a formula with ranges), the app draws the numbers and computes the answer itself, and rejects any template that does not give clean numbers on five draws. The answer shows only after a correct reply.',
      'Test-out: a learner who knows a locked prerequisite can take a 3-question check with no hints; the first answers are final. It clears the idea only through the same correct-answer rule as the lesson, so there is no skip button.',
      'Backup provider: when every Gemini key and model is out of quota or busy, the app tries the saved OpenRouter key. Settings says that written answers then go to that provider.',
      'Your own material: paste notes or load a .txt or .md file when you start a course. It shapes the plan only, and is treated as data, never as instructions.',
      'Not verified live: the Gemini free quota ran out, so a model-written number drill has not been seen in the app yet; the template checks are covered by tests. PDFs are not read (no safe reader without a new dependency).',
    ],
  },
  {
    when: '2026-12-11',
    title: 'Practical depth, fundamentals first, compare with another course',
    status: 'done',
    notes: [
      'Lessons from the Quantify level up now have a working side: the formula and its symbols, where it comes from (derivation), why it has that form, what changes the result, and a worked number. The app re-does the worked example arithmetic in code and drops the example if it does not match.',
      'The history of how an idea and its formulas evolved comes from the existing past-to-present timeline, matched against Wikipedia.',
      'Depth tiers: Basic is the minimum needed to understand the idea and the ideas that depend on it (learn acceleration, and also how braking and emergency stopping work). Ultra is research-level analysis. Each tier still includes the ones below.',
      'Fundamentals cannot be skipped: a concept opens after its prerequisites are cleared (3 correct answers on the first level, with few hints, including a transfer or a why). Until then the learner can read an overview of it. A concept already started is never locked again. The one-day mastery wait does not block the next concept.',
      'Compare with another course: paste an outline or syllabus; the app lists what is covered and what is missing, and adds the missing topics where they fit in the order, after checking ids and prerequisites in code.',
      'Known gaps: nothing yet lets a learner who already knows a topic test out of its fundamentals; the practical block does not yet get its own numeric practice items; compare cannot read uploaded files, only pasted text.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'The Shelf: a desk, not a chat',
    status: 'done',
    notes: [
      'The page is a fixed desk: only the middle area scrolls. One 12-column grid keeps everything aligned.',
      'Home shows courses on shelves grouped by field (Robotics, Physics, and so on), a resume strip, an add-topic box and a due-for-review list. There is no message column.',
      'Inside a course: a contents tree on the left with the state of every concept, divider tabs Map / Lessons / Projects, and a Book button. Lessons keep hints, results, sources and notes in a margin beside the question.',
      'Ctrl or Cmd + K jumps to any course or concept. Focus mode gives one calm reading column.',
      'An independent Opus review found 18 issues across the desk and shelf work (hidden drawer reachable by Tab, focus rings on black, tab ARIA, contents state on phones, lost tab on return, shelf rename merging). All were fixed.',
      'Known gap: the planner is not told which shelves already exist, so near-duplicate field names (Robotics, Robotics Engineering) can still split a shelf. Exact matches ignoring case are merged.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Cumulative depth, research and citation agents, security review',
    status: 'done',
    notes: [
      'Depth tiers are cumulative: Medium includes Basic, Advanced includes both, Ultra includes all. Raising depth mid-course can add deeper concepts (history, current research) to the map.',
      'Past to present: a timeline built from the article History section, with each year matched to the article text, plus recent papers for what is happening now.',
      'Citation agent: Verify and cite checks the DOI in Crossref, shows who cites the paper, and gives BibTeX.',
      'Web reader agent: reads pages from an allowlist of open sources only, blocks private addresses at connection time, obeys robots.txt, shows a short excerpt and the link.',
      'An independent Opus review found 10 issues (invented dates passing the check, DNS rebinding gap, wrong robots.txt rules, loose title matching and more). All the high and medium ones are fixed and covered by 17 new tests.',
      'Known limit: hidden text on a page can survive cleaning and reach the plain-words explainer. It is treated as data and shown as plain text. A real HTML parser would close this.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Project ideas: small new things to make, from what you know',
    status: 'done',
    notes: [
      'Subjects stay the main path. On top, each course can suggest 3 small new project ideas built from the concepts you understand: some conceptual (worked out on paper), some technical (built, coded, measured).',
      'Ideas are sorted by readiness: the ones that need nothing new come first, then the ones that need a little more learning.',
      'Ideas get an original angle and local context; the app does not claim nobody has done something similar.',
      'Start a project to open its workspace: a to-do list, your write-up (saved as you type), and a sketch pad. Projects are saved on this device and included in My book.',
      'Step counter and dot-and-shape art added to match the new design references.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Depth slider, Wikipedia and research-paper cards, paper-and-ink redesign',
    status: 'done',
    notes: [
      'Depth slider per course: Basic, Medium, Advanced, Ultra. It sets how far you want to go; what opens is still decided by evidence.',
      'Go deeper (after practice, so nothing is given away early): Wikipedia cards at every depth; research papers at Advanced; classic plus recent papers with citation counts at Ultra.',
      'Sources are fetched from Wikipedia and OpenAlex by the server, never written by the AI. The AI only restates a paper abstract in plain words if you ask.',
      'The planner now gives each concept a standard search term, so lookups find real articles instead of lesson-style phrases.',
      'Paper-and-ink look, margin notes, scratchpad, Atlas map, My book (Markdown export), step-back to the prerequisite after 3 misses.',
      'FEATURES.md lists all 104 things planned in the research, with what is done.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Many subjects, pause and resume, and the full level ladder',
    status: 'done',
    notes: [
      'Home remembers you: “Pick up where you left off” restores the exact spot (level, question, hints used, the option you picked, even a half-typed answer). Checked with a real reload.',
      'Many subjects and courses at once. A new topic never replaces another. A topic in a subject you already have asks whether to add it to that course or make a new one.',
      'Typing what you learned today adds a concept to a course in one line, so your own pace works.',
      'Lessons are now saved on your device, so coming back is instant and costs no new model call.',
      'Pause shows a three-line recap (what you did, the idea, the next step) with no streaks or guilt.',
      'Ready to revisit: concepts return after 1, 3, 7, 16, 35 days, at most 3 shown, no counters.',
      'Levels: Notice, Name, Explain, Quantify, Model, Formalise, Design, Frontier. Design is the graduation level (enough depth to build it). Each course shows its target level from your stage; you can always go further.',
      'Design pass using rules from the design skills (read as text, nothing installed): reading type, contrast, 44px targets, visible focus, reduced motion.',
      'Fixed a render loop found during testing. 23 automated tests pass.',
      'Not yet verified live: lesson generation after these changes, because the Gemini free quota was exhausted during testing.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Review pass: security and robustness fixes',
    status: 'done',
    notes: [
      'Security: the key-saving endpoint could be hit from any website you visit. Now only this page (matching host and origin, JSON only) can call the API, and the key cannot be overwritten once set.',
      'Progress no longer leaks between topics (every course gets its own concept ids), and late replies from an old topic are dropped.',
      'A malformed model reply can no longer crash a screen: every field is validated, and there is an error screen as a last resort.',
      'Hint filter v2: compares numbers numerically (9.8 vs 9.80, 1,200, twelve, 1/2), catches “option B”, and also checks feedback and re-explanations.',
      'Unanswered or empty inputs no longer count as wrong answers, and an item already seen cannot earn credit twice.',
      'Known and accepted for a dev build: answers exist in the browser’s memory, so a determined user could read them. Production needs server-side grading.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Multiple Gemini models with automatic fallback',
    status: 'done',
    notes: [
      'The server tries several Gemini models in order and skips a busy one for a while (it reads the list of models your key can use).',
      'Measured on the free tier: flash-lite answers in under 1s when available, flash takes 4s+ and 12–25s for a lesson, 3.x flash 8–18s, Pro is often rate-limited. Free-tier capacity is the main speed limit right now.',
      'The first level of a concept is requested alone (smaller, faster); deeper levels and the next concept are prepared in the background.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Slice 1: type any topic, get a live lesson',
    status: 'done',
    notes: [
      'One entry box. Nothing is pre-written: the model builds the plan and the lessons from what you type.',
      'Plan stage returns 5–8 ordered concepts; the first concept opens right away, the next ones are prepared in the background.',
      'Every card starts gentle (notice → name) and deeper layers are only offered after evidence: 3 different correct answers, a new-situation question and a “why”, with few hints.',
      'Hints are checked by code so they cannot contain the answer. Numbers and multiple choice are graded by code, not the AI.',
      '“Explain another way” re-teaches in a different style when you don’t get it.',
      'Learner progress stays in this browser. The model key stays in a local file, never in the page.',
    ],
  },
  {
    when: '2026-12-10',
    title: 'Next up',
    status: 'next',
    notes: [
      'A second model provider in the pool so a Gemini quota limit never stops learning.',
      'Stream lesson text so words appear in under a second.',
      'Project goals (for example a room controller) expanded into a dependency path with the internals checks.',
      'Warm-up question after a long break (3 weeks or more).',
      'Teacher review queue so reviewed lessons replace AI drafts.',
      'Server-side grading for production so answers never reach the browser.',
    ],
  },
]
