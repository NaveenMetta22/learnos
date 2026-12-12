import { describe, expect, it } from 'vitest'
import { effTier, conceptTier, lessonCall, type Tier } from './tokens.ts'
import { geminiChain, hostedEnv } from './api.ts'

// What askJson finally runs on: the requested tier, demoted by saver unless keepStrong (the same rule askJson applies).
const final = (saver: boolean, c: { tier: Tier; keepStrong: boolean }): Tier => effTier(saver, c.tier, c.keepStrong)
const kinds: Record<string, (saver: boolean, best: boolean) => Tier> = {
  'first write R0': (s, b) => conceptTier(s, [0, 1], 0, b),
  'first write R2-3': (s, b) => conceptTier(s, [2, 3], 0, b),
  'first write R5': (s, b) => conceptTier(s, [5], 0, b),
  'more questions R5': (s, b) => conceptTier(s, [5], 3, b),
  outline: (s, b) => final(s, lessonCall(b)),
  reexplain: (s, b) => final(s, lessonCall(b)),
  diagnose: (s) => final(s, { tier: 'strong', keepStrong: true }),
  judge: (s) => final(s, { tier: 'fast', keepStrong: false }),
  projects: (s) => final(s, { tier: 'strong', keepStrong: false }),
}
// [saver, best] -> expected tier per kind
const table: [boolean, boolean, Record<string, Tier>][] = [
  [true, true, { 'first write R0': 'strong', 'first write R2-3': 'strong', 'first write R5': 'strong', 'more questions R5': 'fast', outline: 'strong', reexplain: 'strong', diagnose: 'strong', judge: 'fast', projects: 'fast' }],
  [false, true, { 'first write R0': 'strong', 'first write R2-3': 'strong', 'first write R5': 'strong', 'more questions R5': 'fast', outline: 'strong', reexplain: 'strong', diagnose: 'strong', judge: 'fast', projects: 'strong' }],
  [true, false, { 'first write R0': 'fast', 'first write R2-3': 'fast', 'first write R5': 'strong', 'more questions R5': 'fast', outline: 'fast', reexplain: 'fast', diagnose: 'strong', judge: 'fast', projects: 'fast' }],
  [false, false, { 'first write R0': 'fast', 'first write R2-3': 'strong', 'first write R5': 'strong', 'more questions R5': 'strong', outline: 'fast', reexplain: 'fast', diagnose: 'strong', judge: 'fast', projects: 'strong' }],
]
describe('tier table', () => {
  it.each(table)('saver=%s bestLessons=%s', (saver, best, want) => {
    for (const [k, f] of Object.entries(kinds)) expect(f(saver, best), k).toBe(want[k])
  })
})

describe('gemini lessons model', () => {
  const key = 'AIzaTESTKEY0123456789abc'
  it('a valid header goes first in the strong chain only', () => {
    const env = hostedEnv({ 'x-learnos-gemini': key, 'x-learnos-gemini-strong-model': 'gemini-pro-latest' }).env
    expect(geminiChain(env, 'strong', [])[0]).toBe('gemini-pro-latest')
    const list = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest']
    expect(geminiChain(env, 'strong', list)[0]).toBe('gemini-pro-latest')
    expect(geminiChain(env, 'strong', list)).toContain('gemini-flash-latest')
    expect(geminiChain(env, 'fast', list)[0]).toBe('gemini-flash-lite-latest')
  })
  it('a bad value is ignored; default is unchanged', () => {
    for (const bad of ['a b', 'x,y', 'ab', '../../x?']) {
      const env = hostedEnv({ 'x-learnos-gemini': key, 'x-learnos-gemini-strong-model': bad }).env
      expect(env.GEMINI_STRONG_MODEL).toBeUndefined()
      expect(geminiChain(env, 'strong', [])[0]).toBe('gemini-flash-latest') // last resort, only when the model list is empty
    }
  })
  it('hosted mode passes the best-lessons header through', () => {
    expect(hostedEnv({ 'x-learnos-best-lessons': '0' }).bestLessons).toBe(false)
    expect(hostedEnv({}).bestLessons).toBe(true)
  })
})
