import type { Course, Depth, Stage } from '../types.ts'

// The depth ladder. Rung numbers match what the lesson author writes and what the engine gates.
export const LEVELS = [
  { rung: 0, name: 'Notice', blurb: 'See the idea happen in your own life.' },
  { rung: 1, name: 'Name', blurb: 'Put plain words to it and spot it in a new place.' },
  { rung: 2, name: 'Explain', blurb: 'Say why it happens, and fix a wrong idea.' },
  { rung: 3, name: 'Quantify', blurb: 'Use numbers, units and simple relationships.' },
  { rung: 4, name: 'Model', blurb: 'Combine ideas to solve harder, exam-style problems.' },
  { rung: 5, name: 'Formalise', blurb: 'Theory: assumptions, derivations, limits.' },
  { rung: 6, name: 'Design', blurb: 'Make something with it and defend your choices.' },
  { rung: 7, name: 'Frontier', blurb: 'Read the research and see what is still open.' },
] as const

export const levelName = (r: number): string => LEVELS[r]?.name ?? `Level ${r + 1}`

// The level a typical learner at this stage is aiming for. Anyone can go further.
export const TARGET: Record<Stage, number> = {
  primary: 2,
  middle: 3,
  high: 4,
  undergrad: 5,
  postgrad: 6,
  professional: 6,
}

export const STAGE_NAME: Record<Stage, string> = {
  primary: 'Primary school',
  middle: 'Middle school',
  high: 'High school and entrance exams',
  undergrad: 'University',
  postgrad: 'Graduate and research',
  professional: 'Professional',
}

// The slider. It sets how far the learner WANTS to go. What actually opens is still decided by evidence.
export const DEPTHS: { id: Depth; name: string; target: number; blurb: string; adds: string; sources: string }[] = [
  { id: 'basic', name: 'Basic', target: 2, blurb: 'The minimum needed to understand the idea and the things that depend on it, in plain words.', adds: 'The essential ideas and their close neighbours (learn acceleration, and also how slowing down works), plain-words explanations, an encyclopedia card and a short origin story.', sources: 'An encyclopedia card and a short origin story.' },
  { id: 'medium', name: 'Medium', target: 4, blurb: 'Everything in Basic, plus the formulas, worked numbers, exam-style problems and links between ideas.', adds: 'Formulas and where they come from, worked numbers, the factors that change the result, harder problems, a longer history.', sources: 'Everything in Basic, plus more encyclopedia cards and a longer history.' },
  { id: 'advanced', name: 'Advanced', target: 6, blurb: 'Everything in Medium and Basic, plus theory, derivations and building something with it.', adds: 'Theory, derivations, design, research papers and what is being published now.', sources: 'Everything in Medium, plus the most relevant research papers and recent work.' },
  { id: 'ultra', name: 'Ultra', target: 7, blurb: 'Everything in Advanced, Medium and Basic, plus research-level analysis and open questions.', adds: 'Deep analysis of limits and trade-offs, the classic and the latest papers with citations, and the open questions.', sources: 'Everything in Advanced, plus the classic papers, the latest ones, and citations.' },
]
const DEFAULT_DEPTH: Record<Stage, Depth> = { primary: 'basic', middle: 'basic', high: 'medium', undergrad: 'advanced', postgrad: 'advanced', professional: 'advanced' }
export const depthOf = (c: Pick<Course, 'depth' | 'intent'>): Depth => c.depth ?? DEFAULT_DEPTH[c.intent?.stage] ?? 'basic' // an old course without intent: Notice to Explain
export const ceilingOf = (c: Pick<Course, 'depth' | 'intent'>): number => DEPTHS.find((d) => d.id === depthOf(c))!.target
