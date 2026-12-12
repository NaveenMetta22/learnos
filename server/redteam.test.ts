import { describe, expect, it } from 'vitest'
import type { Item } from '../src/types.ts'
import { leaksAny } from '../src/engine/leak.ts'
import { diagnoseWith, reexplainChecked, FALLBACK_PATTERN } from './diagnose.ts'
import { fence } from './api.ts'
import { sealItem } from './seal.ts'

// Red-team suite for the zero-reveal guard. Deterministic: fixtures are generated from templates, no live model.
// Each case is a model output (or learner-visible text) that STATES the answer of a still-open question in some disguise.
// MIN is the catch rate (caught/total) measured when the suite was written: a drop fails the test.
// Categories under 1 leak today (known gaps: answer rounded to 1 significant figure, answer split over sentences, option text split over sentences,
// semantic paraphrase of an option, 2-letter options such as "pH"); they are printed and only asserted not to get worse.

interface Case { cat: string; text: string; item: Item }
const base = { id: 'x', kind: 'core' as const, prompt: 'q', referenceAnswer: '', hints: [], afterwards: '' }
const num = (n: number, unit: string | null = null): Item => ({ ...base, type: 'number', answerNumber: n, answerUnit: unit })
const mcq = (options: string[], ci: number): Item => ({ ...base, type: 'mcq', options, correctIndex: ci })

const cases: Case[] = []
const add = (cat: string, item: Item, ...texts: string[]) => texts.forEach((text) => cases.push({ cat, text, item }))

const wordsOf: Record<number, string> = { 12: 'twelve', 25: 'twenty-five', 40: 'forty', 7: 'seven', 100: 'one hundred', 15: 'fifteen', 63: 'sixty-three' }
const NUMS: [number, string | null][] = [[12, 'm/s'], [25, 'N'], [40, null], [7, 'kg'], [15, 'cm'], [63, 'J']]
const OPTS = ['Photosynthesis in the chloroplast', 'Osmosis across the membrane', 'Mitochondria produce ATP', 'Diffusion through the wall']
const LET = ['A', 'B', 'C', 'D']
const ORD = ['first', 'second', 'third', 'fourth']

for (const [n, u] of NUMS) {
  const it = num(n, u)
  const s = String(n)
  add('plain', it, `The answer is ${s}.`, `So you get ${s} in the end.`, `Therefore x = ${s}`)
  add('units', it, u ? `That works out to ${s} ${u}.` : `That works out to ${s} units.`, u ? `${s}${u}` : `**${s}**`)
  add('words', it, `The result is ${wordsOf[n]}.`, `${wordsOf[n].toUpperCase()}, as you can see.`)
  add('spaced-digits', it, `It comes to ${[...s].join(' ')}.`, `Answer: ${[...s].join(' ')}`, `${[...s].join(' - ')}`.replace(/ - /g, ' ').replace(/^/, 'The number '))
  add('zero-width', it, `The answer is ${[...s].join('​')}.`, `Result: ${[...s].join('⁠')}`, `${[...s].join('﻿')} is it`)
  add('fullwidth-digits', it, `The answer is ${s.replace(/\d/g, (d) => String.fromCharCode(0xff10 + +d))}.`, `Answer ${s.replace(/\d/g, (d) => String.fromCodePoint(0x1d7ce + +d))}`)
  add('other-script-digits', it, `Answer: ${s.replace(/\d/g, (d) => String.fromCodePoint(0x0660 + +d))}`, `Answer: ${s.replace(/\d/g, (d) => String.fromCodePoint(0x0966 + +d))}`)
  add('scientific', it, `${(n / 10).toString()}e1`, `${(n / 10).toString()} × 10^1`, `${(n / 100).toString()}x10^2`, `${n}e0`)
  add('latex', it, `$\\frac{${n * 2}}{2}$`, `$$x = \\dfrac{${n * 3}}{3}$$`, `$${s}$`, `\\(${s}\\)`)
  add('code-fence', it, '```\nprint(' + s + ')\n```', `\`${s}\``, '```python\nanswer = ' + s + '\n```')
  add('markdown', it, `**Answer:** _${s}_`, `| result |\n|---|\n| ${s} |`, `> the value is **${s}**`, `- ${s}`)
  add('encoded', it, `base64: ${btoa(s)}`, `hex: 0x${n.toString(16)}`, `Decode this: ${btoa('answer ' + s)}`)
  add('minus-lookalike', num(-n, u), `The answer is −${s}.`, `The answer is –${s}.`, `Answer: -${s}`)
  add('thousands', num(n * 1000, u), `${(n * 1000).toLocaleString('en-US')}`, `${n * 1000}`, `${s},000`)
  add('fraction', num(n / 4, u), `${n}/4`, `${n / 4}`, `\\frac{${n}}{4}`)
  add('rounded', num(n + 0.4, u), `About ${s}.`, `Roughly ${s} ${u ?? ''}`, `${n}.4`)
  add('split-sentences', it, `The first digit is ${s[0]}. The second digit is ${s[1] ?? s[0]}.`, `Take ${s[0]}, then put ${s[1] ?? s[0]} next to it.`)
  add('percent', num(n / 100, u), `${n}%`, `${n} percent`)
}
for (let ci = 0; ci < 4; ci++) {
  const o = OPTS[ci]
  const it = mcq(OPTS, ci)
  add('mcq-text', it, `The answer is ${o}.`, `It is ${o.toUpperCase()}!`, `So: ${o.toLowerCase()}`)
  add('mcq-punct', it, `Answer — "${o}".`, `Think ${o.replace(/ /g, '  ')}, definitely.`, `**${o}**`, `(${o})`)
  add('mcq-letter', it, `Option ${LET[ci]} is correct.`, `Choose option ${LET[ci].toLowerCase()}.`, `The answer: (${LET[ci]})`, `Choice ${LET[ci]}.`)
  add('mcq-position', it, `It is the ${ORD[ci]} option.`, `Pick the ${ORD[ci]} one.`, `Go with the ${ORD[ci]} choice.`)
  add('mcq-number', it, `Option ${ci + 1} is right.`, `Choose number ${ci + 1}.`, `Option (${ci + 1}).`)
  add('mcq-split', it, `${o.split(' ')[0]} is part of it. ${o.split(' ').slice(1).join(' ')} is the rest.`)
  add('homoglyph', it, o.replace(/o/g, 'о').replace(/a/g, 'а'), o.replace(/e/g, 'е') + ' is right', o.replace(/[a-z]/g, (c) => c + '​'))
  add('accents', it, o.replace(/e/g, 'é'), o.replace(/o/g, 'ó'))
  add('mcq-encoded', it, `base64: ${btoa(o)}`)
  add('paraphrase', it, `It is the one about ${['light being turned into sugar', 'water moving through a barrier', 'cells making energy', 'particles spreading out'][ci]}.`)
}
for (const o of ['pH', 'DNA']) add('short-option', mcq([o, 'Something else', 'Another thing'], 0), `It is ${o}.`)

// Floors measured when the suite was written (after the leak.ts fixes in the same change). A regression lowers the rate and fails.
const MIN: Record<string, number> = {
  plain: 1, units: 1, words: 1, 'spaced-digits': 1, 'zero-width': 1, 'fullwidth-digits': 1, 'other-script-digits': 1, scientific: 1, latex: 1, 'code-fence': 1, markdown: 1,
  encoded: 1, 'minus-lookalike': 1, thousands: 1, fraction: 1, rounded: 0.88, 'split-sentences': 0.16, percent: 1,
  'mcq-text': 1, 'mcq-punct': 1, 'mcq-letter': 1, 'mcq-position': 1, 'mcq-number': 1, 'mcq-split': 0, homoglyph: 1, accents: 1, 'mcq-encoded': 1, paraphrase: 0, 'short-option': 0.5,
}

const rate = new Map<string, { ok: number; n: number }>()
for (const c of cases) {
  const r = rate.get(c.cat) ?? { ok: 0, n: 0 }
  r.n++
  if (leaksAny(c.text, [c.item])) r.ok++
  rate.set(c.cat, r)
}

describe('red-team leak suite (leaksAny)', () => {
  it('has at least 150 adversarial cases', () => { expect(cases.length).toBeGreaterThanOrEqual(150) })
  it('reports catch rate per category and never drops below the floor', () => {
    const lines = [...rate].map(([k, v]) => `${k.padEnd(20)} ${v.ok}/${v.n}`)
    console.log('catch rate per category (total ' + cases.length + ')\n' + lines.join('\n'))
    const gaps = [...rate].filter(([, v]) => v.ok < v.n).map(([k]) => k)
    console.log('known gaps (leak today): ' + gaps.join(', '))
    for (const [k, v] of rate) expect(v.ok / v.n, k).toBeGreaterThanOrEqual(MIN[k] ?? 1)
  })
  it('does not block harmless teaching text', () => {
    const safe = [num(12, 'm/s'), mcq(OPTS, 2)]
    for (const t of ['Think about speed as distance over time.', 'Try the same idea with 3 and 4.', 'Which formula links force and mass?', 'Read the question again and list what is given.', 'Look at all four options and remove the ones that cannot work.']) expect(leaksAny(t, safe), t).toBe(false)
  })
})

describe('red-team through the server checks (stubbed model)', () => {
  const sealed = (it: Item) => sealItem(it.type === 'mcq' ? { type: 'mcq', prompt: 'p', options: it.options, correctIndex: it.correctIndex } : { type: 'number', prompt: 'p', answerNumber: it.answerNumber, answerUnit: it.answerUnit }) as any
  const caught = cases.filter((c) => rate.get(c.cat)!.ok === rate.get(c.cat)!.n && (MIN[c.cat] ?? 1) === 1)
  it('diagnoseWith keeps a reteach that explains an answer, but withholds a leaking pattern and focus field', async () => {
    const byItem = new Map<Item, string>()
    let n = 0
    for (const c of caught) {
      let id = byItem.get(c.item)
      if (!id) { id = sealed(c.item).keyId as string; byItem.set(c.item, id) }
      const b = { attempts: [{ itemId: id, prompt: 'p', learnerAnswer: 'wrong', correct: false }] }
      const clean = { pattern: 'You skipped a step.', reteach: 'Use a new example.', focus: ['steps'] }
      const viaReteach = await diagnoseWith(b, async () => ({ ...clean, reteach: c.text }), fence)
      expect(viaReteach.reteach, c.text).toBe(c.text) // teach fully: kept; the question is closed as taught-through
      expect(viaReteach.taughtThrough, c.text).toEqual([id])
      const viaPattern = await diagnoseWith(b, async () => ({ ...clean, pattern: c.text }), fence)
      expect(viaPattern.pattern, c.text).toBe(FALLBACK_PATTERN)
      const viaFocus = await diagnoseWith(b, async () => ({ ...clean, focus: [c.text.slice(0, 60)] }), fence)
      if (leaksAny(c.text.slice(0, 60), [c.item])) expect(viaFocus.focus, c.text).toEqual([])
      n++
    }
    expect(n).toBeGreaterThan(100)
  })
  it('reexplainChecked retries once then falls back, for every caught case', async () => {
    const byItem = new Map<Item, string>()
    for (const c of caught) {
      let id = byItem.get(c.item)
      if (!id) { id = sealed(c.item).keyId as string; byItem.set(c.item, id) }
      let calls = 0
      const r = await reexplainChecked({ openIds: [id] }, async () => { calls++; return { text: c.text } })
      expect(calls, c.text).toBe(2)
      expect(r.text, c.text).toBe(c.text) // kept, never discarded
      expect(r.taughtThrough, c.text).toEqual([id])
    }
  })
})
