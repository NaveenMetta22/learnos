import { describe, it, expect } from 'vitest'
import { ASK_RULE, CONCEPT_SYSTEM, OUTLINE_SYSTEM, PROMPT_VERSION, SYLLABUS_SYSTEM } from './prompts.ts'

describe('build-up rules (p10)', () => {
  it('concept prompt carries the per-rung build-up rules', () => {
    for (const k of ['starts "Assumes:"', 'name each assumption at the step that uses it', 'compare alternatives side by side', 'worked numerical example with units', 'why the previous concept was not enough']) expect(CONCEPT_SYSTEM).toContain(k)
  })
  it('outline prompt carries the ordering and family rules', () => {
    expect(OUTLINE_SYSTEM).toContain('FIRST-PRINCIPLES ORDER')
    expect(OUTLINE_SYSTEM).toContain('FAMILY OF ALTERNATIVES')
    for (const k of ['<<<ABOUT', 'NOT topics', '"extra": true', '"motive"', '"visual"', 'is a module', 'at least one earlier prereq']) expect(OUTLINE_SYSTEM, k).toContain(k)
    expect(OUTLINE_SYSTEM).toContain('limitation of the previous member')
  })
  it('no subject-specific words in the prompts', () => {
    for (const w of ['diode', 'mosfet', 'brake', 'igbt']) {
      expect(CONCEPT_SYSTEM.toLowerCase()).not.toContain(w)
      expect(OUTLINE_SYSTEM.toLowerCase()).not.toContain(w)
    }
  })
})

describe('concept prompt p10', () => {
  it('has version, story order and taught-only rules', () => {
    expect(PROMPT_VERSION).toBe('p23')
    expect(CONCEPT_SYSTEM).toContain('STORY ORDER')
    expect(CONCEPT_SYSTEM).toContain('then and only then give the name')
    expect(CONCEPT_SYSTEM).toContain('ONLY terms taught in this rung or earlier')
  })
  it('describes inline maths and the figure schema', () => {
    expect(CONCEPT_SYSTEM).toContain('\\begin{bmatrix}')
    for (const k of ['"kind":"function"', '"kind":"data"', '"kind":"matrix"', '"kind":"vectors"', '"figure": null']) expect(CONCEPT_SYSTEM).toContain(k)
    expect(CONCEPT_SYSTEM).not.toContain('circuit')
  })
})

describe('never less teaching, placed figures, LaTeX (p10)', () => {
  it('has no length caps and carries the new rules', () => {
    expect(CONCEPT_SYSTEM).not.toContain('180-320')
    expect(CONCEPT_SYSTEM).not.toMatch(/under 70 words/)
    for (const k of ['never shorten the teaching', 'questions are drawn FROM what was taught', 'LaTeX inside $...$', 'plain calculator syntax', '"figures"', '"at"', 'never add one just to decorate']) expect(CONCEPT_SYSTEM).toContain(k)
  })
})

describe('contracts p17', () => {
  it('ASK_RULE is short and in the three prompts', () => {
    expect(ASK_RULE.split(/\s+/).length).toBeLessThan(80)
    for (const p of [OUTLINE_SYSTEM, SYLLABUS_SYSTEM, CONCEPT_SYSTEM]) expect(p).toContain(ASK_RULE)
    expect(CONCEPT_SYSTEM).toContain('never block')
    expect(ASK_RULE).toContain('<<<ANSWERS')
  })
  it('syllabus prompt uses only the source and names its fence', () => {
    expect(SYLLABUS_SYSTEM).toContain('ONLY text present in the source')
    expect(SYLLABUS_SYSTEM).toContain('never invent')
    expect(SYLLABUS_SYSTEM).toContain('<<<SYLLABUS')
    expect(OUTLINE_SYSTEM).toContain('<<<SYLLABUS')
    expect(OUTLINE_SYSTEM).toContain('"prep":true')
  })
  it('formula rules and neutrality', () => {
    for (const k of ['s1 to sN', '"params"', 'carry units']) expect(CONCEPT_SYSTEM).toContain(k)
    for (const w of ['diode', 'mosfet', 'brake', 'igbt']) for (const p of [SYLLABUS_SYSTEM, ASK_RULE]) expect(p.toLowerCase()).not.toContain(w)
  })
})
