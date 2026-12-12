import { describe, expect, it } from 'vitest'
import { sealItem } from './seal.ts'

const mk = (prompt: string, options: string[], correctIndex: number, hints: string[] = ['Think about the direction.']) => ({ kind: 'core', type: 'mcq', prompt, options, correctIndex, hints, afterwards: 'Because.' })

describe('answer-in-prompt check', () => {
  it('keeps an either/or stem that lists the choices', () => {
    expect(sealItem(mk('Does the output go up or go down when the input grows?', ['go up', 'go down', 'stay the same'], 0))).not.toBeNull()
    expect(sealItem(mk('Which is faster: 3 m/s or 5 m/s?', ['5 m/s', '3 m/s', 'they are equal'], 0))).not.toBeNull()
  })
  it('drops a stem that states only the correct answer', () => {
    expect(sealItem(mk('Since the output will go up, what happens to it?', ['go up', 'go down', 'stay the same'], 0))).toBeNull()
  })
  it('matches whole words only', () => {
    expect(sealItem(mk('What does an increased load do to the wire?', ['an increase', 'a decrease', 'no change'], 0))).not.toBeNull()
  })
})
