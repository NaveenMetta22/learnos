export type Stage = 'primary' | 'middle' | 'high' | 'undergrad' | 'postgrad' | 'professional'

export interface Intent {
  level: string
  stage: Stage
  subject: string
  field?: string // the broad shelf, e.g. Robotics; old courses fall back to their subject
  region: string
  place?: string // city, institution, employer or area the learner named, as typed; old courses have none
  topic: string
  goal: string
}

export interface OutlineConcept {
  id: string
  title: string
  oneLine: string
  term?: string // standard encyclopedia name, used to look up real sources
  prereqs: string[]
  links?: ConceptLink[] // optional typed relations to other concepts of the course
  linked?: string // "Course > Concept": already covered in an earlier course of the learner
  motive?: { from: string; limit: string } // why this exists: the earlier concept `from` cannot do `limit`
  extra?: boolean // research extra (history, state of the art, future), kept after the learner's syllabus
  visual?: 'curve' | 'waveform' | 'schematic' // the kind of picture the planner expects to help
  stage?: string // the planner's short stage name; consecutive concepts with the same name form one stage
  earlier?: boolean // kept from the plan before a re-plan
  was?: string // re-plan: id of the earlier-plan concept this one continues
  outcomes?: string[] // ids of the syllabus outcomes this concept covers
  prep?: true // prerequisite the learner lacks, added around a syllabus
}
// A small achievable step of a long course: contiguous concepts, every concept in exactly one stage.
export interface CourseStage { id: string; title: string; conceptIds: string[] }
// A result carried over from an earlier course, shown as "From earlier" on the lesson overview.
export interface EarlierLink { course: string; concept: string; result: string; extends: string; assumes: string[] }
export type LinkKind = 'special-case-of' | 'contrast' | 'same-maths' | 'uses'
export const LINK_KINDS: LinkKind[] = ['special-case-of', 'contrast', 'same-maths', 'uses']
export interface ConceptLink { to: string; kind: LinkKind }

export interface Outline {
  ok: boolean
  clarify: string | null
  options: string[]
  intent: Intent
  title: string
  concepts: OutlineConcept[]
  basis?: Basis[]
  syllabus?: Syllabus // the learner's own course description, as read (only when one was sent)
  examDate?: string // earliest exam date in the description
  asks?: Ask[] // questions the planner needs answered (blocking ones come with no concepts)
  assumed?: { id: string; choice: string }[] // what the planner chose for the questions the learner left to its judgement
}

export interface Basis { title: string; url: string }

import type { Numerical } from './engine/numerical.ts'

export interface FigAxis { label: string; unit?: string }
export interface FigureBase { title?: string; caption?: string; at?: number } // at = 0-based index of the explanation part the figure follows
export type FigMark = { type: 'point' | 'tangent' | 'area' | 'vline' | 'region'; x: number; x2?: number; label?: string } // region = shaded labelled band from x to x2
export interface SchNode { id: string; x: number; y: number; label?: string }
export type SchType = 'wire' | 'box' | 'oneway' | 'switch' | 'source' | 'ctrl'
export interface SchPart { type: SchType; from: string; to: string; ctrl?: string; label: string }
export interface SchPath { label: string; parts: number[] } // a route through the parts (indices), traced by an arrow
// A declarative figure the model supplies; the app validates (engine/figure.ts) and draws it. Never raw HTML.
export interface FigParam { sym: string; label: string; unit?: string; min: number; max: number; step?: number; value: number } // a slider the learner moves; sym is not x, t or e
export type Figure = FigureBase & (
  | { kind: 'function'; x: FigAxis & { min: number; max: number }; y: FigAxis & { min?: number; max?: number }; curves: { expr: string; label: string }[]; marks?: FigMark[]; stack?: boolean; params?: FigParam[] } // stack: one panel per curve on a shared x axis
  | { kind: 'data'; chart: 'scatter' | 'histogram' | 'bar' | 'step' | 'line'; x: FigAxis; y: FigAxis; points: [number | string, number][]; fit?: 'linear' }
  | { kind: 'matrix'; rows: number[][] }
  | { kind: 'vectors'; vectors: { x: number; y: number; label: string }[]; transform?: [[number, number], [number, number]] }
  | { kind: 'schematic'; nodes: SchNode[]; parts: SchPart[]; paths?: SchPath[] } // drawn by the app from typed parts (engine/schematic.ts)
  | { kind: 'svg'; caption: string; svg: string } // svg is the canonical string from engine/svg.ts cleanSvg
)

export type ItemKind = 'core' | 'transfer' | 'why'

export interface Item {
  id: string
  keyId?: string // set when the answer key stays on the server (see server/seal.ts)
  kind: ItemKind
  type: 'mcq' | 'number' | 'text'
  prompt: string
  options?: string[]
  correctIndex?: number
  answerNumber?: number | null
  answerUnit?: string | null
  referenceAnswer: string
  hints: string[]
  genericHints?: boolean[] // true at index i when hints[i] is a canned nudge that replaced a hint leaking the answer
  afterwards: string
  figure?: Figure | null // optional diagram; old stored lessons have none
  optionWhy?: string[] // server-only: per option, the wrong belief that picking it shows ("" for the right one)
  read?: { curve: number; x?: number; y?: number } // server-only: where on a figure the answer is read (x gives y; y gives x)
  skill?: 'predict' | 'why' | 'read' | 'calc' | 'apply' | 'reverse' | 'trace' | 'spot-error' | 'compare' // server-only: what the question practises
  trace?: { path: number } // server-only: the figure path the correct option spells
  regionLabels?: string[] // server-only: real labels of a question figure's shaded regions (the learner sees A, B, C)
}

export interface Practical {
  formula: string // plain text, always present (the app recomputes with it)
  latex?: string // the same formula in LaTeX, drawn only when it passes cleanLatex
  assumptions?: string[] // Advanced and Ultra
  limits?: string[] // when the formula stops being valid
  consider?: string[] // what a practitioner must also consider
  numerical?: Numerical // multi-step worked problem; every step recomputed in code
  symbols: { sym: string; meaning: string; unit: string }[]
  why: string
  derivation: string[]
  factors: { name: string; effect: string }[]
  drill?: { question: string; expr: string; vars: Record<string, { min: number; max: number; step: number }>; unit: string; units?: Record<string, string>; unitCheck?: 'ok' | 'unchecked' } // numbers are drawn and answered in code
  example?: { problem: string; steps: string[]; answer: number; unit: string; calc: string } // only kept when the arithmetic checks out in code
}

// A fully worked solution: every step with its why, then the final answer written the way an exam expects.
export interface Worked { problem: string; figure?: Figure | null; steps: { do: string; why: string; expr?: string; result?: number; unit?: string; unchecked?: boolean }[]; answer: string; writeAs: string; calc?: string; unit?: string } // step expr: plain calculator syntax, s1, s2... = earlier step results; kept only when code recomputes result

export interface Rung {
  practical?: Practical
  rung: number
  label: string
  predict: string // curiosity hook
  situation?: string // optional "If you X, what happens to Y?": a prediction about a situation, shown in place of the generic guess prompt
  why?: string // why this matters to the learner
  explanation: string
  terms?: { term: string; plain: string }[] // technical words used in the explanation, in plain words
  example: string
  worked?: Worked[] // fully worked solutions (every step with why, then how to write it); the first supersedes practical.example
  figure?: Figure | null
  figures?: Figure[] // up to 3, each placed after explanation part `at`
  thin?: boolean // the server found fewer than 2 grounded questions
  items: Item[]
}

export interface Syllabus {
  institution?: string; code?: string; name?: string; level?: string; term?: string
  topics: { title: string; number?: string; parent?: number; sub?: true }[] // sub: a subtopic whose parent topic the source did not say
  outcomes: { id: string; text: string; conceptIds: string[] }[]
  assessment?: { format?: string; date?: string; weights?: string } // date YYYY-MM-DD
  books: { title: string; author?: string; edition?: string }[]
  sources: { url?: string; fileName?: string; confirmed: boolean }[]
}
export interface Ask { id: string; ask: string; why: string; options?: string[]; freeText: boolean; step: 'outline' | 'syllabus' | 'lesson'; source: 'model' | 'code'; blocking: boolean; conceptId?: string }
export interface Clarification { askId: string; step: Ask['step']; ask: string; answer: string | null; assumed: boolean; at: number; conceptId?: string }

// Open-source finder types (copied from server/find/types.ts)
export type SourceKind = 'textbook' | 'oa-book' | 'paper' | 'course-page' | 'encyclopedia' | 'book-record'
export type LicenceCode = 'CC0' | 'PD' | 'CC BY' | 'CC BY-SA' | 'CC BY-NC' | 'CC BY-NC-SA' | 'CC BY-ND' | 'publisher' | 'unknown'
export interface Source {
  id: string // S1..
  key: string // provider:nativeId
  provider: string
  kind: SourceKind
  title: string
  authors: string[]
  year?: number
  publisher?: string
  url: string
  pdfUrl?: string
  section?: string
  licence: { code: LicenceCode; url?: string }
  extract?: string // <=600 chars, only when the licence allows display; publisher/unknown: one sentence
  score: number
  fetched: string // ISO date
  doi?: string // additive: used for de-duplication only
  isbn?: string // additive: used for de-duplication only
  tier?: number; badge?: string
}
export interface PartCite {
  part: string // r2.e3 explanation part, r2.w0 worked, r2.k1 formula, r2.f0 figure, r2.x example
  ids: string[]
  how: 'writer' | 'matched'
  quote?: string
  score: number
}

export interface ConceptPack {
  id: string
  title: string
  context: string
  needsFirst: string[]
  buildsOn?: string[] // titles of things the learner already understands that this lesson builds on
  links?: EarlierLink[] // results from earlier courses this lesson extends (max 2)
  rungs: Rung[]
  misconceptions: { wrong: string; fix: string }[]
  meetAgain?: string[] // other fields where the same idea returns
  wonder: string
  readNext: string[]
  assumptions?: string[] // what the writer assumed instead of guessing silently
  asks?: Ask[] // questions the writer would like answered (the lesson is returned anyway)
  grounding?: { title: string; url: string }[] // pages the lesson was reframed from
  web?: { title: string; url: string; fetched: string }[] // live web search results given to the lesson writer, with the date they were fetched (YYYY-MM-DD)
  meta?: { promptVersion?: string; model?: string; at?: number }
  sources?: Source[] // real open sources found for this lesson
  cites?: PartCite[] // which part is supported by which source
  grounded?: { parts: number; cited: number } // teaching parts, and how many have a verified cite
  matchedAt?: number // when the background source matching last ran for this lesson
}

export interface Evidence {
  itemId: string
  conceptId: string
  rung: number
  kind: ItemKind
  correct: boolean
  hintsUsed: number
  session: string
  at: number
  ms?: number // time taken to answer
  answer?: string // what the learner answered on this first try (option text, number or words; at most 400 characters). Absent on older records.
  source?: 'testout' // answered in a test-out or placement check, not in the lesson: never counts as "started"
}

export type Depth = 'basic' | 'medium' | 'advanced' | 'ultra'

export interface Topic { title: string; extract: string; url: string; thumb?: string; note: string; relevance?: { score: number; reasons: string[] } }
export interface Paper { title: string; authors: string[]; year: number | null; cited: number; venue: string; abstract: string; url: string; open: boolean; group: 'foundational' | 'recent' | 'relevant'; relevance?: { score: number; reasons: string[] } }
export interface Sources { topics: Topic[]; papers: Paper[]; problems: string[] }

export interface Course {
  sources?: Source[] // sources used across the course's lessons
  syllabus?: Syllabus // read from the learner's own course description
  clarifications?: Clarification[] // questions asked and answered (or assumed)
  pendingAsks?: Ask[] // questions waiting for the learner
  id: string
  basis?: Basis[] // web pages the plan was based on (curricula, module handbooks)
  subject: string
  field?: string
  query: string
  title: string
  intent: Intent
  concepts: OutlineConcept[]
  previous?: { at: number; query: string; concepts: OutlineConcept[]; title?: string; intent?: Intent } // plan before the last re-plan
  rebuiltAt?: number
  addedFromClass: Record<string, string> // conceptId -> ISO date the teacher taught it
  createdAt: number
  lastActiveAt: number
  lastConceptId?: string
  archived?: boolean
  plannedDepth?: Depth // the depth the concept list was planned for
  examDate?: string // optional exam day (YYYY-MM-DD); while it is ahead, review intervals are compressed to fit
  depth?: Depth // how far the learner wants to go; default comes from their stage
  stages?: CourseStage[] // written only by Rebuild course; otherwise computed from the concepts at render time (src/engine/stages.ts)
}

export type Phase = 'overview' | 'predict' | 'explain' | 'practice' | 'done'

// Everything a card needs to restore exactly where the learner stopped.
export interface CardState {
  rung: number | null
  phase: Phase
  guess: string
  explainShown: { style: string; text: string } | null
  tried: string[]
  idx: number
  batchStart: number
  hints: number
  answerDraft: string
  choice: number | null
  result: { ok: boolean; feedback?: string } | null
  wrongs: number
  dismissed: number[]
  note?: string // the learner's own words about this concept
  ink?: Record<string, Stroke[]> // handwriting per question id
  diag?: Diag | null // the last "where it went wrong" for the rung
  bridge?: Bridge | null // what the lesson said about the learner's first guess on this rung
}

// "From your guess": from a stored misconception (no call), from one short model call, or the saver-mode line.
export interface Bridge { text: string; from: 'pack' | 'ai' | 'saver'; wrong?: string }

export interface Diag { pattern: string; reteach: string; focus: string[]; tag?: string; beliefs?: string[]; breaks?: string; method?: string; methodRepeated?: boolean; taughtThrough?: string[] } // taughtThrough: open question ids whose answer the reteach itself explained (closed without credit)

export interface Stroke {
  w: number // line width
  pts: [number, number][] // normalised 0..1 so it scales with the pad
}

// Small new projects suggested from what the learner already knows. Conceptual = worked out on paper (a design,
// model, argument, analysis); technical = built, coded, measured or simulated.
export type ProjectKind = 'conceptual' | 'technical'
export interface Idea {
  id: string
  title: string
  kind: ProjectKind
  pitch: string
  uses: string[] // concept ids the learner already understands
  needsToLearn: string[] // at most two new things
  steps: string[]
  deliverable: string
}
export interface ProjectStep { text: string; done: boolean }
export interface Project {
  id: string
  courseId: string
  title: string
  kind: ProjectKind
  pitch: string
  uses: string[] // concept titles at the time it was started
  needsToLearn: string[]
  steps: ProjectStep[]
  deliverable: string
  notes: string // findings
  plan?: string
  how?: string
  why?: string
  ink: Stroke[]
  status: 'active' | 'done'
  createdAt: number
  updatedAt: number
}

export interface Milestone { year: string; text: string }
export interface Story { title: string; url: string; note: string; milestones: Milestone[]; thread: string; historyText: string; now: Paper[]; problems: string[] }

export const fieldOf = (c: { field?: string; subject: string }) => c.field || c.subject
