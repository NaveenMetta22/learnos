import { describe, expect, it, vi } from 'vitest'
import { loadRules, parseRules, tierOf, tierOfUrl, type Rule } from './tiers.ts'
import { readFileSync } from 'node:fs'

const s = (o: object) => ({ url: 'https://a.example/x', provider: 'p', kind: 'paper' as const, ...o })

describe('tiers', () => {
  it('matches host globs, providers and doi prefixes', () => {
    const r: Rule[] = [
      { match: { host: '*.gov.in' }, tier: 1, label: 'government', use: 'quote' },
      { match: { provider: 'arxiv' }, tier: 3, label: 'preprint', use: 'quote' },
      { match: { doiPrefix: '10.1234' }, tier: 2, label: 'journal', use: 'quote' },
    ]
    expect(tierOfUrl('https://mohfw.gov.in/a', r).label).toBe('government')
    expect(tierOfUrl('https://evilgov.in/a', r).tier).toBe(4)
    expect(tierOfUrl('https://evil-gov.in/a', r).tier).toBe(4)
    expect(tierOf(s({ provider: 'arxiv' }), r).tier).toBe(3)
    expect(tierOf(s({ doi: '10.1234/abc' }), r).label).toBe('journal')
  })
  it('first match wins; unknown is tier 4 web claim', () => {
    const r: Rule[] = [{ match: { host: 'x.gov.in' }, tier: 2, label: 'a', use: 'link' }, { match: { host: '*.gov.in' }, tier: 1, label: 'b', use: 'quote' }]
    expect(tierOfUrl('https://x.gov.in', r).label).toBe('a')
    expect(tierOfUrl('https://nothing.example', r)).toEqual({ tier: 4, label: 'web claim', use: 'quote' })
  })
  it('skips bad rules with a warning, and never builds a regex', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const out = parseRules([{ match: { host: 'a.com' }, tier: 9, use: 'quote' }, { match: { host: 'a.com' }, tier: 1, use: 'zap' }, { match: {}, tier: 1, use: 'quote' }, { match: { host: '(a+)+$' }, tier: 1, label: 'ok', use: 'quote' }])
    expect(out).toHaveLength(1)
    expect(warn).toHaveBeenCalledTimes(3)
    expect(tierOfUrl('https://aaaaaaaaaaaaaaaaaaaaaaaa!/', out).tier).toBe(4)
    warn.mockRestore()
    expect(readFileSync(new URL('./tiers.ts', import.meta.url), 'utf8')).not.toMatch(/new RegExp/)
  })
  it('seed file is valid and keeps kind labels for journals', () => {
    const rules = loadRules()
    expect(rules.length).toBe(JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8')).length)
    expect(rules.some((r) => r.use === 'deny')).toBe(false)
    expect(tierOfUrl('https://ncert.nic.in/a', rules).use).toBe('link')
    expect(tierOfUrl('https://moe.gov.in/a', rules).label).toBe('government')
    expect(tierOf(s({ provider: 'crossref' }), rules)).toEqual({ tier: 2, label: 'paper', use: 'quote' })
  })
})
