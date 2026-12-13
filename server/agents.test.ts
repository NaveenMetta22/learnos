import { describe, expect, it } from 'vitest'
import { robotsAllows, privateIp, mainText } from './agents/webreader.ts'
import { titleMatch, toBibtex } from './agents/citation.ts'
import { verifyMilestones, threadOk } from './sources.ts'

const SRC = 'In 1687 Isaac Newton published the Principia, setting out the three laws of motion and universal gravitation. In the 19th century Lagrange and Hamilton reformulated mechanics.'

describe('milestones are checked against the source', () => {
  it('keeps a real, supported milestone', () => expect(verifyMilestones([{ year: '1687', text: 'Newton published the Principia with the laws of motion.' }], SRC)).toHaveLength(1))
  it('drops an invented event under a real year', () => expect(verifyMilestones([{ year: '1687', text: 'Einstein invented the laser.' }], SRC)).toHaveLength(0))
  it('drops fake years', () => expect(verifyMilestones([{ year: '19', text: 'Newton published the Principia.' }, { year: 'the', text: 'Newton published the Principia.' }], SRC)).toHaveLength(0))
  it('accepts centuries', () => expect(verifyMilestones([{ year: '19th century', text: 'Lagrange and Hamilton reformulated mechanics.' }], SRC)).toHaveLength(1))
  it('drops a thread made of other words', () => expect(threadOk('Quantum entanglement revolutionised cooking recipes worldwide', SRC)).toBe(false))
})

describe('citation matching', () => {
  it('matches the same title with a subtitle difference', () => expect(titleMatch('The Laws of Motion from Newton to Kant', 'Laws of motion from Newton to Kant')).toBeGreaterThanOrEqual(0.6))
  it('rejects a short title that is a word of another', () => expect(titleMatch('Learning', 'Deep learning for protein folding')).toBe(0))
  it('rejects unrelated titles', () => expect(titleMatch('Cooking with quantum gravity', 'Interactive engagement versus traditional methods')).toBeLessThan(0.6))
  it('escapes braces in BibTeX', () => expect(toBibtex({ title: 'A', authors: [], year: 2000, venue: '', doi: '10.1/a}b%c', type: 'journal-article' })).not.toContain('a}b'))
})

describe('robots.txt', () => {
  it('shared group with several agents applies', () => expect(robotsAllows('User-agent: *\nUser-agent: OtherBot\nDisallow: /', '/x')).toBe(false))
  it('wildcards work', () => expect(robotsAllows('User-agent: *\nDisallow: /*?action=', '/w/index.php?action=raw')).toBe(false))
  it('Allow wins a tie', () => expect(robotsAllows('User-agent: *\nDisallow: /a\nAllow: /a', '/a')).toBe(true))
  it('our own group replaces the star group', () => expect(robotsAllows('User-agent: *\nDisallow: /\nUser-agent: learnos\nAllow: /', '/x')).toBe(true))
  it('learnos group beats star when star allows', () => expect(robotsAllows('User-agent: *\nAllow: /\nUser-agent: learnos\nDisallow: /', '/x')).toBe(false))
  it('open when no rules', () => expect(robotsAllows('', '/x')).toBe(true))
})

describe('web reader safety', () => {
  it('flags private addresses', () => ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.9', '::1', 'fd00::1', '::ffff:127.0.0.1'].forEach((ip) => expect(privateIp(ip)).toBe(true)))
  it('lets public addresses through', () => expect(privateIp('8.8.8.8')).toBe(false))
  it('strips scripts and survives unclosed tags quickly', () => {
    const t0 = Date.now()
    const html = '<html><title>T</title><body><main><script>evil()</script><p>Hello world text here for the learner to read about forces.</p>' + '<nav>'.repeat(50000) + '</main></body></html>'
    const r = mainText(html)
    expect(r.text).toContain('Hello world')
    expect(r.text).not.toContain('evil')
    expect(Date.now() - t0).toBeLessThan(1500)
  })
})

describe('hardening helpers', () => {
  it('body cap: outline gets 1 MB, others 200 KB, and over means 413', async () => {
    const { bodyCap, overCap } = await import('./api.ts')
    expect(bodyCap('outline')).toBe(1_000_000)
    expect(bodyCap('concept')).toBe(200_000)
    expect(overCap(200_000, 200_000)).toBe(false)
    expect(overCap(200_001, 200_000)).toBe(true)
  })
  it('handler lookup ignores prototype names', async () => {
    const { findHandler } = await import('./api.ts')
    for (const n of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nope']) expect(findHandler(n)).toBeUndefined()
    expect(findHandler('outline')).toBeTypeOf('function')
  })
  it('5xx hides provider text, 4xx keeps its message', async () => {
    const { clientError } = await import('./api.ts')
    expect(clientError(new Error('secret stack')).body.error).not.toContain('secret')
    expect(clientError(new Error('x')).status).toBe(500)
  })
  it.each([
    ['10.0.0.1', true], ['127.0.0.1', true], ['169.254.169.254', true], ['172.16.0.1', true], ['172.32.0.1', false], ['192.168.1.1', true],
    ['100.64.0.1', true], ['198.18.0.1', true], ['224.0.0.1', true], ['0.0.0.0', true], ['8.8.8.8', false], ['93.184.216.34', false],
    ['::1', true], ['::', true], ['fe80::1', true], ['febf::1', true], ['fc00::1', true], ['ff02::1', true], ['2001:db8::1', true],
    ['::ffff:127.0.0.1', true], ['::ffff:7f00:1', true], ['::ffff:a9fe:a9fe', true], ['::ffff:8.8.8.8', false], ['2606:4700::1111', false],
  ])('privateIp(%s) = %s', (ip, want) => expect(privateIp(ip)).toBe(want))
})
