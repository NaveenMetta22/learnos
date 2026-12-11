import { describe, expect, it } from 'vitest'
import { groundedShare, keepGrounded } from './grounded.ts'

const lesson = 'Friction is a force between surfaces that slows sliding. Rough surfaces make more friction.'
const it_ = (prompt: string, basedOn = 'Why it happens', kind = 'core') => ({ prompt, basedOn, kind })

describe('grounded questions', () => {
  it('scores the share of key words found in the lesson', () => {
    expect(groundedShare('Why do rough surfaces make more friction?', lesson)).toBe(1)
    expect(groundedShare('Which planet orbits closest to the sun?', lesson)).toBe(0)
  })
  it('drops an off-topic item from the 4 asked for, down to 3, never below', () => {
    const good = [1, 2, 3, 4].map(() => it_('How does friction slow sliding surfaces?'))
    const out = keepGrounded([...good, it_('Which planet orbits the sun?'), it_('How does friction slow sliding?', '')], lesson)
    expect(out).toHaveLength(4)
    expect(keepGrounded([...good.slice(0, 3), it_('Which planet orbits the sun?')], lesson)).toHaveLength(3) // exactly 4 asked: the bad one goes
    expect(keepGrounded([...good.slice(0, 2), it_('Which planet orbits the sun?'), it_('Another planet question here?')], lesson)).toHaveLength(3) // floor 3
  })
  it('never empties a rung and spares transfer items', () => {
    expect(keepGrounded([it_('Which planet orbits the sun?'), it_('Another planet question here?')], lesson)).toHaveLength(2)
    expect(keepGrounded([...[1, 2, 3, 4].map(() => it_('friction sliding surfaces')), it_('A new setting entirely: bicycles', 'What it is', 'transfer')], lesson)).toHaveLength(5)
  })
})
