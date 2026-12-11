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
}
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
}

export interface Basis { title: string; url: string }

import type { Numerical } from './engine/numerical.ts'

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
}

export interface Practical {
  formula: string // plain text, always present (the app recomputes with it)
  latex?: string // the same formula in LaTeX, drawn only when it passes cleanLatex
  assumptions?: string[] // Advanced and Ultra
  limits?: string[] // when the formula stops being valid
  consider?: string[] // what an engineer must also consider
  numerical?: Numerical // multi-step worked problem; every step recomputed in code
  symbols: { sym: string; meaning: string; unit: string }[]
  why: string
  derivation: string[]
  factors: { name: string; effect: string }[]
  drill?: { question: string; expr: string; vars: Record<string, { min: number; max: number; step: number }>; unit: string; units?: Record<string, string>; unitCheck?: 'ok' | 'unchecked' } // numbers are drawn and answered in code
  example?: { problem: string; steps: string[]; answer: number; unit: string; calc: string } // only kept when the arithmetic checks out in code
}

export interface Rung {
  practical?: Practical
  rung: number
  label: string
  predict: string // curiosity hook
  why?: string // why this matters to the learner
  explanation: string
  terms?: { term: string; plain: string }[] // technical words used in the explanation, in plain words
  example: string
  items: Item[]
}

export interface ConceptPack {
  id: string
  title: string
  context: string
  needsFirst: string[]
  buildsOn?: string[] // titles of things the learner already understands that this lesson builds on
  rungs: Rung[]
  misconceptions: { wrong: string; fix: string }[]
  meetAgain?: string[] // other fields where the same idea returns
  wonder: string
  readNext: string[]
  grounding?: { title: string; url: string }[] // pages the lesson was reframed from
  web?: { title: string; url: string; fetched: string }[] // live web search results given to the lesson writer, with the date they were fetched (YYYY-MM-DD)
  meta?: { promptVersion?: string; model?: string; at?: number }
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
  confidence?: 1 | 2 | 3 // how sure the learner felt before checking
}

export type Depth = 'basic' | 'medium' | 'advanced' | 'ultra'

export interface Topic { title: string; extract: string; url: string; thumb?: string; note: string; relevance?: { score: number; reasons: string[] } }
export interface Paper { title: string; authors: string[]; year: number | null; cited: number; venue: string; abstract: string; url: string; open: boolean; group: 'foundational' | 'recent' | 'relevant'; relevance?: { score: number; reasons: string[] } }
export interface Sources { topics: Topic[]; papers: Paper[]; problems: string[] }

export interface Course {
  id: string
  basis?: Basis[] // web pages the plan was based on (curricula, module handbooks)
  subject: string
  field?: string
  query: string
  title: string
  intent: Intent
  concepts: OutlineConcept[]
  addedFromClass: Record<string, string> // conceptId -> ISO date the teacher taught it
  createdAt: number
  lastActiveAt: number
  lastConceptId?: string
  archived?: boolean
  plannedDepth?: Depth // the depth the concept list was planned for
  examDate?: string // optional exam day (YYYY-MM-DD); while it is ahead, review intervals are compressed to fit
  depth?: Depth // how far the learner wants to go; default comes from their stage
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

export interface Diag { pattern: string; reteach: string; focus: string[]; tag?: string }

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
