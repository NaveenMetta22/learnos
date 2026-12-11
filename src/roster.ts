// Every agent and engine from the research, and where it stands in learnos. Agents are bounded workers that return
// structured results; engines are plain code that holds state and enforces rules. The learner never sees either.
export type Status = 'built' | 'partly' | 'planned'
export interface Part { name: string; kind: 'agent' | 'engine'; job: string; status: Status; where?: string }

export const ROSTER: Part[] = [
  // agents that are built
  { name: 'Planner', kind: 'agent', job: 'Turns one line into a plan of concepts at the chosen depth', status: 'built', where: 'server: outline' },
  { name: 'Depth planner', kind: 'agent', job: 'Adds deeper concepts when you raise the depth', status: 'built', where: 'server: extend' },
  { name: 'Lesson author', kind: 'agent', job: 'Writes a guess, explanation, examples from your life, and questions with hints', status: 'built', where: 'server: concept' },
  { name: 'Answer checker', kind: 'agent', job: 'Judges written answers without giving the answer away', status: 'built', where: 'server: check' },
  { name: 'Re-explainer', kind: 'agent', job: 'Explains again in a different way when you did not get it', status: 'built', where: 'server: reexplain' },
  { name: 'Guess bridge', kind: 'agent', job: 'Starts the explanation from your own first guess (stored mix-ups first, one short call only if none fits)', status: 'built', where: 'server: bridge' },
  { name: 'Explain-back checker', kind: 'agent', job: 'Checks what you wrote for a friend against the key ideas and rewords it without adding ideas', status: 'built', where: 'server: explainback' },
  { name: 'Project idea agent', kind: 'agent', job: 'Suggests small new projects from what you understand', status: 'built', where: 'server: ideas' },
  { name: 'Research agent', kind: 'agent', job: 'Finds encyclopedia cards and research papers from open databases', status: 'built', where: 'server: sources (Wikipedia, OpenAlex)' },
  { name: 'History agent', kind: 'agent', job: 'Builds a past-to-present timeline from the article, every date checked against it', status: 'built', where: 'server: story' },
  { name: 'Citation agent', kind: 'agent', job: 'Verifies a DOI in Crossref, finds who cites it, writes BibTeX', status: 'built', where: 'server/agents/citation' },
  { name: 'Web reader agent', kind: 'agent', job: 'Reads any public web page (https, public hosts only), obeying robots.txt; a quality check flags junk', status: 'built', where: 'server/agents/webreader' },
  { name: 'Trace writer', kind: 'agent', job: 'Follows an everyday thing from raw material to your hand, with the jobs behind each step', status: 'built', where: 'server: trace' },
  { name: 'Course comparer', kind: 'agent', job: 'Compares your course with another outline, finds the gaps and where they fit', status: 'built', where: 'server: compare' },
  { name: 'Source explainer', kind: 'agent', job: 'Restates a paper abstract in plain words', status: 'built', where: 'server: gloss' },
  // agents still to build
  { name: 'Diagnostic probe', kind: 'agent', job: 'Asks one or two gentle questions to find where understanding really starts', status: 'planned' },
  { name: 'Curiosity bridge', kind: 'agent', job: 'Connects a hunch or everyday question to real concepts', status: 'planned' },
  { name: 'Transfer challenge writer', kind: 'agent', job: 'Designs problems that use an idea in a new field', status: 'built', where: 'server: transfer' },
  { name: 'Visual and simulation agent', kind: 'agent', job: 'Draws diagrams and interactive sliders from verified numbers', status: 'planned' },
  { name: 'Material intake', kind: 'agent', job: 'Turns your own notes or slides into compact notes and an outcome', status: 'planned' },
  { name: 'Socratic guide', kind: 'agent', job: 'Short margin questions that lead you to say it yourself', status: 'partly', where: 'hints inside each lesson' },
  { name: 'Root-drop agent', kind: 'agent', job: 'Steps down to a simpler prerequisite when you are stuck', status: 'partly', where: 'step-back after 3 misses' },
  // engines
  { name: 'Zero-reveal gatekeeper', kind: 'engine', job: 'Blocks any hint or feedback that leaks the answer', status: 'built', where: 'engine/leak' },
  { name: 'Depth and goal engine', kind: 'engine', job: 'Decides what opens next from evidence and your chosen depth', status: 'built', where: 'engine/depth' },
  { name: 'Concept and prerequisite map', kind: 'engine', job: 'Keeps what builds on what; draws the Atlas', status: 'partly', where: 'Atlas, prerequisites' },
  { name: 'Mastery engine', kind: 'engine', job: 'Estimates understanding from performance only', status: 'partly', where: 'rule-based, not statistical' },
  { name: 'Spaced memory engine', kind: 'engine', job: 'Brings ideas back as they fade', status: 'partly', where: 'fixed gaps 1, 3, 7, 16, 35 days' },
  { name: 'Wheel-spinning detector', kind: 'engine', job: 'Notices repeated misses and hint spamming', status: 'partly', where: 'protection mode, step-back' },
  { name: 'Transfer ladder', kind: 'engine', job: 'Schedules same-type, new-surface and new-field problems', status: 'partly', where: 'core, new situation, why items' },
  { name: 'Provenance verifier', kind: 'engine', job: 'Checks every date, DOI and source in code', status: 'partly', where: 'dates and DOIs checked' },
  { name: 'Personal book compiler', kind: 'engine', job: 'Assembles your notes and projects into a book', status: 'partly', where: 'Markdown export' },
  { name: 'Prerequisite gate', kind: 'engine', job: 'Keeps fundamentals first: a concept opens when its prerequisites are cleared, by lesson or by a no-hints test-out', status: 'built', where: 'engine/depth: conceptCleared' },
  { name: 'Implicit credit engine', kind: 'engine', job: 'Counts using a basic idea inside a harder problem as review', status: 'planned' },
  { name: 'Misconception engine', kind: 'engine', job: 'Spots the same kind of mistake across subjects', status: 'planned' },
  { name: 'Symbolic and unit checker', kind: 'engine', job: 'Checks maths, units and logic with code, not the model', status: 'partly', where: 'worked examples and number drills are computed in code; no units or symbols yet' },
]
