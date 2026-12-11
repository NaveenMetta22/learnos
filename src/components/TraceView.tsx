import { useState } from 'react'
import { gradeItem, getTrace } from '../api.ts'
import type { Trace } from '../api.ts'

// Follow an everyday thing from raw material to your hand. Guess first, then walk the stages and meet the people and jobs behind it,
// then check what stuck. Each stage can start a real course on the science behind it. One idea per screen keeps it quick to grasp.
type Step = 'ask' | 'guess' | 'result' | 'stage' | 'check' | 'end'

export default function TraceView({ level, region, place, onLearn, onHome }: { level: string; region: string; place?: string; onLearn: (topic: string) => Promise<void>; onHome: () => void }) {
  const [thing, setThing] = useState('')
  const [t, setT] = useState<Trace | null>(null)
  const [step, setStep] = useState<Step>('ask')
  const [guess, setGuess] = useState<Set<number>>(new Set())
  const [at, setAt] = useState(0)
  const [ci, setCi] = useState(0)
  const [choice, setChoice] = useState<number | null>(null)
  const [fb, setFb] = useState<{ ok: boolean; text: string } | null>(null)
  const [right, setRight] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function start(what: string) {
    const w = what.trim()
    if (!w) return
    setBusy(true); setMsg('')
    try {
      const r = await getTrace(w, level, region, place)
      if ('clarify' in r) return setMsg(r.clarify)
      setT(r); setThing(w); setGuess(new Set()); setAt(0); setCi(0); setRight(0); setChoice(null); setFb(null); setStep('guess')
    } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  async function learn(q: string) {
    setBusy(true); setMsg('')
    try { await onLearn(q) } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  async function answer() {
    const item = t!.checks[ci]
    if (choice === null) return
    setBusy(true)
    try {
      const g = await gradeItem(item, { choice })
      setFb({ ok: g.ok, text: g.afterwards || (g.ok ? 'Yes.' : 'Not quite.') })
      if (g.ok) setRight((n) => n + 1)
    } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }

  const bar = t && step !== 'ask' && (
    <ol className="tracebar" aria-label="Where you are">
      {t.stages.map((s, i) => (<li key={i} className={step === 'stage' ? (i === at ? 'on' : i < at ? 'done' : '') : step === 'check' || step === 'end' ? 'done' : ''}>{s.label}</li>))}
    </ol>
  )

  return (
    <div className="wrap trace">
      <div className="band"><p className="crumb"><button className="link" onClick={onHome}>Home</button> › Trace</p><h1>{t && step !== 'ask' ? t.title : 'Trace an everyday thing'}</h1></div>
      <div className="panel">
        {bar}
        {step === 'ask' && (
          <form onSubmit={(e) => { e.preventDefault(); start(thing) }}>
            <p className="lead">Pick something you use every day. We follow it from the ground to your hand and meet the people behind it.</p>
            <label htmlFor="thing" className="lbl">What should we trace?</label>
            <div className="inputrow">
              <input id="thing" className="big" placeholder="Any everyday thing you can name" value={thing} maxLength={80} onChange={(e) => setThing(e.target.value)} disabled={busy} autoComplete="off" />
              <button className="primary" disabled={busy || !thing.trim()}>{busy ? 'Tracing…' : 'Trace it'}</button>
            </div>
          </form>
        )}
        {t && step === 'guess' && (
          <>
            <p className="eyebrow">A mystery to start</p>
            <h2>{t.question}</h2>
            {t.contrast.length > 0 && <div className="contrast">{t.contrast.map((c, i) => (<div key={i}><b>{c.label}</b><span>{c.detail}</span></div>))}</div>}
            <p className="muted">Guess first. Tick every reason you think is true.</p>
            <ul className="plain">
              {t.options.map((o, i) => (<li key={i}><label><input type="checkbox" checked={guess.has(i)} onChange={(e) => setGuess((g) => { const n = new Set(g); if (e.target.checked) n.add(i); else n.delete(i); return n })} /> {o.text}</label></li>))}
            </ul>
            <button className="primary" disabled={guess.size === 0} onClick={() => setStep('stage')}>Lock my guess and start the trace</button>
          </>
        )}
        {t && step === 'stage' && (() => {
          const s = t.stages[at]
          return (
            <>
              <p className="eyebrow">Step {at + 1} of {t.stages.length}</p>
              <h2>{s.label}</h2>
              <p className="muted">{s.q}</p>
              <p>{s.story}</p>
              {s.jobs.length > 0 && (
                <>
                  <h3>Who makes this happen</h3>
                  <ul className="jobs">{s.jobs.map((j, i) => (<li key={i}><b>{j.name}</b>. {j.does}{j.uses ? <span className="muted small"> Uses: {j.uses}.</span> : null}</li>))}</ul>
                </>
              )}
              <div className="row">
                {s.learn && <button onClick={() => learn(s.learn)} disabled={busy}>Learn the idea behind this</button>}
                {at > 0 && <button className="link" onClick={() => setAt(at - 1)}>Back</button>}
                <button className="primary" onClick={() => (at + 1 < t.stages.length ? setAt(at + 1) : setStep('result'))}>{at + 1 < t.stages.length ? 'Next step' : 'Back to the mystery'}</button>
              </div>
            </>
          )
        })()}
        {t && step === 'result' && (
          <>
            <p className="eyebrow">Back to the mystery</p>
            <h2>So, {t.question.charAt(0).toLowerCase() + t.question.slice(1)}</h2>
            <ul className="plain">
              {t.options.map((o, i) => (
                <li key={i} className={o.isTrue ? 'yes' : 'no'}>
                  <b>{o.isTrue ? 'True' : 'Not really'}: {o.text}</b>{guess.has(i) ? <span className="small"> (you picked this)</span> : null}
                  <span className="muted small"> {o.why}</span>
                </li>
              ))}
            </ul>
            <p className="lead">{t.summary}</p>
            <p className="muted small">You picked {t.options.filter((o, i) => guess.has(i) && o.isTrue).length} of {t.options.filter((o) => o.isTrue).length} true reasons{t.options.some((o, i) => guess.has(i) && !o.isTrue) ? ` and ${t.options.filter((o, i) => guess.has(i) && !o.isTrue).length} that were not.` : '.'}</p>
            <button className="primary" onClick={() => setStep(t.checks.length ? 'check' : 'end')}>{t.checks.length ? 'Check what stuck' : 'Done'}</button>
          </>
        )}
        {t && step === 'check' && (() => {
          const item = t.checks[ci]
          return (
            <>
              <p className="eyebrow">Question {ci + 1} of {t.checks.length}</p>
              <h2>{item.prompt}</h2>
              <fieldset><legend className="sr">Choose one</legend>
                {item.options?.map((o, k) => (<label key={k} className="opt"><input type="radio" name={`tc${ci}`} checked={choice === k} disabled={!!fb} onChange={() => setChoice(k)} /> {o}</label>))}
              </fieldset>
              {fb && <p role="status"><b>{fb.ok ? 'Right. ' : ''}</b>{fb.text}</p>}
              <div className="row">
                {!fb ? <button className="primary" onClick={answer} disabled={busy || choice === null}>Check</button>
                  : <button className="primary" onClick={() => { setFb(null); setChoice(null); if (ci + 1 < t.checks.length) setCi(ci + 1); else setStep('end') }}>{ci + 1 < t.checks.length ? 'Next' : 'Finish'}</button>}
              </div>
            </>
          )
        })()}
        {t && step === 'end' && (
          <>
            <p className="eyebrow">Your turn</p>
            <h2>{t.checks.length ? `You got ${right} of ${t.checks.length}.` : 'That is the trace.'} Now trace something else.</h2>
            <div className="row">{t.next.map((n) => (<button key={n} onClick={() => start(n)} disabled={busy}>{n}</button>))}</div>
            <p className="row"><button className="link" onClick={() => { setStep('ask'); setThing('') }}>Trace anything else</button></p>
          </>
        )}
        {msg && <p className="err" role="alert">{msg}</p>}
        <p className="muted small">Job names and descriptions are written by the AI and are not yet checked against an official list such as ESCO or ILO ISCO-08. Treat them as a starting point.</p>
      </div>
    </div>
  )
}
