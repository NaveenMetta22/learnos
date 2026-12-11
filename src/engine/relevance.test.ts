import { describe, expect, it } from 'vitest'
import { scoreCandidate, rankRelevant, THRESHOLD, type Candidate, type ConceptRef, type CourseCtx } from './relevance.ts'

const wiki = (title: string, extract: string): Candidate => ({ title, extract, type: 'wikipedia' })
const alg: CourseCtx = { courseTitle: 'Class 7 Algebra', subject: 'Algebra', field: 'Mathematics', level: 'Class 7' }
const cs: CourseCtx = { courseTitle: 'Class 11 Computer Science', subject: 'Computer Science', field: 'Programming', level: 'Class 11' }
const V: ConceptRef = { title: 'Introduction to Variables', term: 'variable', oneLine: 'A letter that stands for a number that can change.' }

const MATH_VAR = 'In mathematics, a variable is a symbol that represents a number or quantity that can change. In algebra a variable is a letter such as x used in an expression or equation.'
const ENV_VAR = 'An environment variable is a user-definable value that can affect the way running processes will behave on a computer. Environment variables are part of the environment in which a process runs.'
const CS_VAR = 'In computer programming, a variable is an abstract storage location paired with an associated symbolic name, which contains a value held by the computer program.'

const cases: { name: string; concept: ConceptRef; ctx: CourseCtx; cand: Candidate; pass: boolean }[] = [
  { name: 'algebra: Variable (mathematics) accepted', concept: V, ctx: alg, cand: wiki('Variable (mathematics)', MATH_VAR), pass: true },
  { name: 'algebra: Environment variable rejected', concept: V, ctx: alg, cand: wiki('Environment variable', ENV_VAR), pass: false },
  { name: 'algebra: Variable (computer science) rejected', concept: V, ctx: alg, cand: wiki('Variable (computer science)', CS_VAR), pass: false },
  { name: 'CS: Environment variable accepted', concept: { title: 'Variables', oneLine: 'A named place that stores a value in a program.' }, ctx: cs, cand: wiki('Environment variable', ENV_VAR), pass: true },
  { name: 'CS: Variable (computer science) accepted', concept: V, ctx: cs, cand: wiki('Variable (computer science)', CS_VAR), pass: true },
  { name: 'CS: Variable (mathematics) rejected', concept: V, ctx: cs, cand: wiki('Variable (mathematics)', MATH_VAR), pass: false },
  { name: 'biology: Photosynthesis accepted', concept: { title: 'Photosynthesis', oneLine: 'How plants make food from light.' }, ctx: { courseTitle: 'Class 10 Biology', subject: 'Biology', level: 'Class 10' }, cand: wiki('Photosynthesis', 'Photosynthesis is a biological process used by many cellular organisms to convert light energy into chemical energy, which is stored in organic compounds. Plants, algae and cyanobacteria carry it out.'), pass: true },
  { name: 'physics: Newton\'s laws accepted', concept: { title: "Newton's Laws of Motion", oneLine: 'Force, mass and acceleration.' }, ctx: { courseTitle: 'Class 9 Physics', subject: 'Physics', level: 'Class 9' }, cand: wiki("Newton's laws of motion", "Newton's laws of motion are three physical laws that describe the relationship between the motion of an object and the forces acting on it. In physics these laws are the basis of classical mechanics, relating force, mass and acceleration."), pass: true },
  { name: 'physics: Newton (unit) page rejected', concept: { title: "Newton's Laws of Motion" }, ctx: { courseTitle: 'Class 9 Physics', subject: 'Physics', level: 'Class 9' }, cand: wiki('Newton (unit)', 'The newton is the unit of force in the International System of Units.'), pass: false },
  { name: 'railway: Railway signalling accepted', concept: { title: 'Railway signalling', oneLine: 'Signals keep trains apart.' }, ctx: { courseTitle: 'Railway Engineering', subject: 'Railway engineering', level: 'Diploma' }, cand: wiki('Railway signalling', 'Railway signalling is a system used to direct railway traffic and keep trains clear of each other at all times. Signals show a driver whether the line ahead is clear.'), pass: true },
  { name: 'railway: generic Signal page rejected', concept: { title: 'Railway signalling' }, ctx: { courseTitle: 'Railway Engineering', subject: 'Railway engineering' }, cand: wiki('Signal processing', 'Signal processing is an electrical engineering subfield that focuses on analysing, modifying and synthesizing signals such as sound and images.'), pass: false },
  { name: 'trigonometry: Trigonometry accepted', concept: { title: 'Introduction to Trigonometry', oneLine: 'Sine, cosine and tangent of angles.' }, ctx: { courseTitle: 'Class 10 Mathematics', subject: 'Mathematics', level: 'Class 10' }, cand: wiki('Trigonometry', 'Trigonometry is a branch of mathematics that studies relationships between side lengths and angles of triangles. Sine, cosine and tangent are its main functions.'), pass: true },
  { name: 'history: French Revolution accepted', concept: { title: 'Causes of the French Revolution' }, ctx: { courseTitle: 'Class 9 History', subject: 'History', level: 'Class 9' }, cand: wiki('French Revolution', 'The French Revolution was a period of political and societal change in France that began with the Estates General of 1789. History records its causes in debt, famine and inequality.'), pass: true },
  { name: 'history: unrelated film rejected', concept: { title: 'Causes of the French Revolution' }, ctx: { courseTitle: 'Class 9 History', subject: 'History' }, cand: wiki('Revolution (1985 film)', 'Revolution is a 1985 war film about the American Revolutionary War.'), pass: false },
  { name: 'disambiguation page rejected', concept: V, ctx: alg, cand: wiki('Variable', 'Variable may refer to: Variable (mathematics), a symbol representing a value; Variable (computer science), a storage location.'), pass: false },
  { name: 'wrong field via "In <field>," rejected', concept: { title: 'Mean' }, ctx: { courseTitle: 'Class 8 Statistics', subject: 'Statistics' }, cand: wiki('Mean (music)', 'In music, a mean is a part written between the treble and the tenor in early polyphony.'), pass: false },
  { name: 'paper with weak match rejected', concept: V, ctx: alg, cand: { title: 'Variable selection in high-dimensional regression', extract: 'We study penalised regression for genomic data and propose a method for choosing predictors.', type: 'paper', year: 2019, cited: 4000 }, pass: false },
  { name: 'paper with strong match accepted', concept: { title: 'Students misconceptions about variables in algebra', term: 'variable' }, ctx: alg, cand: { title: 'Students\' misconceptions of the variable in school algebra', extract: 'We examine how secondary students understand the variable in algebra and the mathematics curriculum, and list common misconceptions about letters standing for numbers.', type: 'paper', year: 2012, cited: 150 }, pass: true },
]

describe('relevance score', () => {
  it('has a 0.75 bar', () => expect(THRESHOLD).toBe(0.75))
  it.each(cases)('$name', ({ concept, ctx, cand, pass }) => {
    const r = scoreCandidate(concept, ctx, cand)
    expect(r.score >= THRESHOLD, `${cand.title} scored ${r.score}: ${r.reasons.join('; ')}`).toBe(pass)
    expect(r.score).toBeGreaterThanOrEqual(0)
    expect(r.score).toBeLessThanOrEqual(1)
    expect(r.reasons.length).toBeGreaterThan(0)
  })
  it('ranks and filters a list', () => {
    const t = [{ title: 'Environment variable', extract: ENV_VAR }, { title: 'Variable (mathematics)', extract: MATH_VAR }]
    expect(rankRelevant(t, (x) => x.extract, 'wikipedia', V, alg).map((x) => x.title)).toEqual(['Variable (mathematics)'])
  })
})
