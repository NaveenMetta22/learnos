import { describe, expect, it } from 'vitest'
import { lineEnd } from './line.ts'

const rows = [{ top: 40, height: 20 }, { top: 60, height: 20 }, { top: 80, height: 20 }]
describe('lineEnd', () => {
  it('none passed: only the title block', () => expect(lineEnd(30, rows, [false, false, false], 110)).toBe(30))
  it('Notice passed: reaches its row centre', () => expect(lineEnd(30, rows, [true, false, false], 110)).toBe(50))
  it('Notice and Name passed: reaches Name', () => expect(lineEnd(30, rows, [true, true, false], 110)).toBe(70))
  it('all passed: the whole length', () => expect(lineEnd(30, rows, [true, true, true], 110)).toBe(110))
  it('rows hidden: title block until all are passed', () => expect(lineEnd(30, [], [true, false], 60)).toBe(30))
})
