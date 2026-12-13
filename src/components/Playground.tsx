import { useDeferredValue, useId, useMemo, useState, type ReactNode } from 'react'
import type { Practical } from '../types.ts'
import { parseNumber } from '../engine/grade.ts'
import { formatNumber } from '../engine/numerical.ts'
import { unitMath } from '../engine/latex.ts'
import { modelOrReason, evaluate, propagate, startValues, sliderToValue, valueToSlider, SLIDER_STEPS, type PlayModel } from '../engine/playground.ts'
import { matchesStem, MASK_TEXT } from '../engine/playguard.ts'
import MathText from './MathText.tsx'
import PlotIt from './PlotIt.tsx'
import CarryPanel from './CarryPanel.tsx'

const signed = (n: number) => `${n >= 0 ? '+' : '-'}${formatNumber(Math.abs(Number(n.toFixed(1))))}%`


// Collapsed "try it" playground under the lesson formula. All values come from the engine; nothing is shown when no safe model or start exists.
export default function Playground({ p, stems, hidden }: { p: Practical; stems: string[]; hidden?: boolean }) {
  const built = useMemo(() => modelOrReason(p), [p])
  const model = 'model' in built ? built.model : null
  const start = useMemo(() => (model ? startValues(model) : null), [model]) // teaching: it starts at the worked example's values, never degraded
  if (hidden) return null
  if (!model || !start) return <p className="muted small">No interactive version for this formula: {'reason' in built ? built.reason : 'it cannot be set up safely'}.</p>
  const num = p.numerical
  const carry = num && num.answer !== null && num.steps.every((s) => s.verified) && num.steps.length > 0 ? <CarryPanel steps={num.steps.map((_, i) => i)} compute={(k, f) => propagate(num.steps, num.answer, k, f)} /> : null
  return <FormulaPlay model={model} unit={p.drill?.unit ?? p.numerical?.unit ?? ''} stems={stems} extra={carry} />
}

type Shown = { expr: string; params: (PlayModel['params'][number] & { display?: string })[]; madeUp?: boolean }

// The slider UI on its own: needs only a model (no Practical). Output is masked while the start or any typed value matches a number in an open question.
export function FormulaPlay({ model, unit, stems, extra, summary = 'Try it: change the numbers', intro }: { model: Shown; unit: string; stems: string[]; extra?: ReactNode; summary?: string; intro?: string }) {
  const start = useMemo(() => startValues(model), [model])
  const uid = useId()
  const [values, setValues] = useState(start)
  const [text, setText] = useState(() => Object.fromEntries(Object.entries(start).map(([k, v]) => [k, formatNumber(v)])))
  const [bad, setBad] = useState<Record<string, boolean>>({})
  const [x, setX] = useState(model.params[0].sym)
  const deferred = useDeferredValue(values)
  const drill = useMemo(() => ({ question: '', expr: model.expr, unit, vars: Object.fromEntries(model.params.map((q) => [q.sym, { min: q.min, max: q.max, step: q.step }])) }), [model, unit])
  const anyBad = Object.values(bad).some(Boolean)
  const y = anyBad ? null : evaluate(model, values)
  const masked = matchesStem(values, stems) // an open question uses these numbers: no result and no dot until it is answered
  const y0 = useMemo(() => evaluate(model, start), [model, start])
  const set = (sym: string, v: number) => {
    setValues((o) => ({ ...o, [sym]: v }))
    setText((o) => ({ ...o, [sym]: formatNumber(v) }))
    setBad((o) => ({ ...o, [sym]: false }))
  }
  return (
    <details className="playground">
      <summary>{summary}</summary>
      <p className="muted small">{intro ?? 'Drag a slider or type a number. The result and the graph change straight away, so you can see what each input does. The numbers here are made up for practice and are not the question you are answering.'}</p>
      {model.madeUp && <p className="muted small">Example numbers, not from the lesson</p>}
      {model.params.map((q) => {
        const id = `${uid}-${q.sym}`
        return (
          <div className="pg-row" key={q.sym}>
            <label htmlFor={`${id}-n`}><b>You change: {q.display ?? q.sym}</b>{q.meaning ? `, ${q.meaning}` : ''}{q.unit ? <> (<MathText text={unitMath(q.unit)} />)</> : null}</label>
            <input type="range" aria-label={`${q.display ?? q.sym} slider`} min={0} max={SLIDER_STEPS} step={1} value={Math.round(valueToSlider(model, q.sym, values[q.sym]))}
              onChange={(e) => set(q.sym, Number(sliderToValue(model, q.sym, Number(e.target.value)).toPrecision(4)))} />
            <span className="muted small pg-ends"><span>{formatNumber(q.min)}</span><span>{formatNumber(q.max)}</span></span>
            <input id={`${id}-n`} type="text" inputMode="decimal" value={text[q.sym]} aria-invalid={bad[q.sym] || undefined} aria-describedby={bad[q.sym] ? `${id}-e` : undefined}
              onChange={(e) => {
                const t = e.target.value, v = parseNumber(t)
                setText((o) => ({ ...o, [q.sym]: t }))
                if (v !== null && v >= q.min && v <= q.max) { setValues((o) => ({ ...o, [q.sym]: v })); setBad((o) => ({ ...o, [q.sym]: false })) } else setBad((o) => ({ ...o, [q.sym]: true }))
              }} />
            {bad[q.sym] && <p className="pg-err" id={`${id}-e`}>keep between {formatNumber(q.min)} and {formatNumber(q.max)}</p>}
          </div>
        )
      })}
      <p className="pg-result" aria-live="polite">
        The formula gives: {masked ? MASK_TEXT : anyBad ? 'fix the highlighted value' : y === null ? 'not defined here' : <>{formatNumber(y)}{unit ? <> <MathText text={unitMath(unit)} /></> : null}</>}
      </p>
      {!masked && !anyBad && y !== null && y0 !== null && y !== y0 && <p className="muted small" aria-live="polite">At the start it was {formatNumber(y0)}, so your change moved it by {formatNumber(Number((y - y0).toPrecision(4)))}{y0 !== 0 ? ` (${signed(((y - y0) / Math.abs(y0)) * 100)})` : ''}.</p>}
      <button type="button" className="link" onClick={() => { setValues(start); setText(Object.fromEntries(Object.entries(start).map(([k2, v]) => [k2, formatNumber(v)]))); setBad({}) }}>Reset to the start</button>
      {model.params.length > 1 && (
        <div className="row">
          <label htmlFor={`${uid}-x`}>Graph against</label>
          <select id={`${uid}-x`} value={x} onChange={(e) => setX(e.target.value)}>{model.params.map((q) => <option key={q.sym} value={q.sym}>{q.display ?? q.sym}</option>)}</select>
        </div>
      )}
      <PlotIt drill={drill} held={deferred} point={masked ? {} : values} x={x} />
      <p className="muted small">The line shows the result for every value of {model.params.find((q) => q.sym === x)?.display ?? x}. The dot is where you are now, so move the slider and watch the dot slide along the line.</p>
      {extra}
    </details>
  )
}
