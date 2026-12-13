// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import axe from 'axe-core'
import { readFileSync } from 'node:fs'
import Playground, { FormulaPlay } from './Playground.tsx'
import { inlineModel } from '../engine/formulaplay.ts'
import { evalWith } from '../engine/calc.ts'
import { MASK_TEXT } from '../engine/playguard.ts'
import type { Practical } from '../types.ts'
import { buildModel, evaluate, propagate, sliderToValue, valueToSlider } from '../engine/playground.ts'
import { formatNumber } from '../engine/numerical.ts'

afterEach(cleanup)
const steps = [
  { text: 'a', expr: '2*3', result: 6, unit: '', verified: true },
  { text: 'b', expr: 's1*0.7', result: 4.2, unit: '', verified: true },
]
const base = (over: Partial<Practical> = {}): Practical => ({
  formula: 'E = m v', symbols: [{ sym: 'm', meaning: 'mass', unit: 'kg' }, { sym: 'v', meaning: 'speed', unit: 'm/s' }], why: '', derivation: [], factors: [],
  drill: { question: 'q', expr: 'm*v', vars: { m: { min: 1, max: 1000, step: 1 }, v: { min: 1, max: 10, step: 1 } }, unit: 'J' },
  numerical: { problem: 'p', steps, answer: 4.2, unit: '', sensitivity: [] },
  ...over,
})
const p = base()
const model = buildModel(p)!
const result = () => screen.getByText(/^The formula gives:/).textContent!
const slider = (s: string) => screen.getByLabelText(`${s} slider`) as HTMLInputElement
const box = (s: string) => screen.getByLabelText(new RegExp(`^You change: ${s}`)) as HTMLInputElement
const open = () => render(<Playground p={p} stems={['a mass of 7 kg']} />)

describe('Playground', () => {
  it('slider and box agree with the engine', () => {
    open()
    fireEvent.change(box('m'), { target: { value: '20' } })
    fireEvent.change(box('v'), { target: { value: '3' } })
    expect(result()).toContain(formatNumber(evaluate(model, { m: 20, v: 3 })!))
    fireEvent.change(slider('v'), { target: { value: '0' } })
    expect(box('v').value).toBe('1')
    expect(result()).toContain(formatNumber(evaluate(model, { m: 20, v: 1 })!))
  })
  it('renders nothing when hidden, and a short muted note when there is no model', () => {
    const a = render(<Playground p={p} stems={[]} hidden />); expect(a.container.innerHTML).toBe('')
    const b = render(<Playground p={base({ drill: undefined, numerical: undefined })} stems={[]} />); expect(b.container.textContent).toMatch(/^No interactive version for this formula: .+\.$/)
  })
  it('stays a teaching tool: it starts at the worked-example values and masks only while an open item uses the same numbers', () => {
    const s0 = Object.fromEntries(model.params.map((q) => [q.sym, q.start])) // the start values the engine builds (the worked example's when it has a model)
    const { rerender } = render(<Playground p={p} stems={[]} />)
    expect(box('m').value).toBe(formatNumber(s0.m)); expect(box('v').value).toBe(formatNumber(s0.v))
    expect(result()).not.toContain('Answer the question below first')
    rerender(<Playground p={p} stems={[`A mass of ${s0.m} kg moves at ${s0.v} m/s.`]} />)
    expect(result()).toContain('Answer the question below first')
    expect(document.querySelector('.plot circle')).toBeNull() // no dot while masked
    fireEvent.change(box('m'), { target: { value: '20' } })
    expect(result()).toContain('Answer the question below first') // v still matches the question
    fireEvent.change(box('v'), { target: { value: '9' } })
    expect(result()).toContain(formatNumber(evaluate(model, { m: 20, v: 9 })!)) // other numbers: live again
    fireEvent.change(box('m'), { target: { value: String(s0.m * 1.005) } })
    fireEvent.change(box('v'), { target: { value: String(s0.v) } })
    expect(result()).toContain('Answer the question below first') // within 1%
    rerender(<Playground p={p} stems={[]} />) // the item was answered: it unmasks
    expect(result()).not.toContain('Answer the question below first')
  })
  it('out-of-range box shows the message and computes nothing', () => {
    open()
    fireEvent.change(box('m'), { target: { value: '5000' } })
    expect(screen.getByText('keep between 1 and 1000')).toBeTruthy()
    expect(result()).not.toMatch(/\d/)
    fireEvent.change(box('m'), { target: { value: '10' } })
    expect(screen.queryByText(/keep between/)).toBeNull()
  })
  it('keyboard changes the value and the live region updates', () => {
    open()
    const before = result(), s = slider('v')
    s.focus()
    fireEvent.keyDown(s, { key: 'ArrowRight' })
    fireEvent.change(s, { target: { value: String(Number(s.value) + 1) } })
    expect(result()).not.toBe(before)
    expect(screen.getByText(/^The formula gives:/).getAttribute('aria-live')).toBe('polite')
  })
  it('log slider round trips through the component', () => {
    open()
    fireEvent.change(slider('m'), { target: { value: '100' } })
    const v = sliderToValue(model, 'm', 100)
    expect(Number(box('m').value)).toBeCloseTo(Number(v.toPrecision(4)), 6)
    expect(Math.round(valueToSlider(model, 'm', Number(box('m').value)))).toBe(100)
    expect(slider('m').value).toBe('100')
  })
  it('what-if shows engine propagate numbers', () => {
    open()
    const r = propagate(steps, 4.2, 0, 0.1) as Exclude<ReturnType<typeof propagate>, string | null>
    expect(screen.getByText(new RegExp(`Final answer: ${formatNumber(r.final.before)} becomes ${formatNumber(r.final.after)}`))).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Wrong step'), { target: { value: '1' } })
    expect(screen.getByText(/Not reused later/)).toBeTruthy()
  })
  it('graph shows the current point', () => {
    const { container } = open()
    expect(container.querySelector('svg[aria-label*="marked point"]')).toBeTruthy()
  })
  it('passes axe', async () => {
    const { container } = open()
    container.querySelector('details')!.open = true
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
    expect(res.violations.map((v) => v.id)).toEqual([])
  })
  it('never evaluates text itself', () => {
    const src = readFileSync('src/components/Playground.tsx', 'utf8')
    expect(src).not.toMatch(/eval\(|new Function\(/)
  })
})

describe('FormulaPlay', () => {
  const fm = inlineModel('F = m a')!
  const res = () => screen.getByText(/^The formula gives:/).textContent!
  it('matches evalWith and flags example numbers', () => {
    render(<FormulaPlay model={fm} unit="" stems={[]} summary="Try it" />)
    expect(screen.getByText('Example numbers, not from the lesson')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^You change: m/), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText(/^You change: a/), { target: { value: '3' } })
    expect(res()).toContain(formatNumber(evalWith(fm.expr, { a: 4, b: 3 })!))
  })
  it('masks the output when the start equals a number in an open question', () => {
    render(<FormulaPlay model={fm} unit="" stems={['A body of 1 kg']} />)
    expect(res()).toContain(MASK_TEXT)
  })
})
