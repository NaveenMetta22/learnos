import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { Practical, Bridge, Depth, CardState, OutlineConcept, ConceptPack, Evidence, Diag, Intent, Item, Phase, Rung, Stroke } from '../types.ts'
import Scratchpad from './Scratchpad.tsx'
import { Lock } from './Icons.tsx'
import SourceCards, { type Reading } from './SourceCards.tsx'
import { DEFAULT_CONFIG, DEMO_CONFIG, inProtection, showSlowDown, rungMastered, rungPassed, rungState } from '../engine/depth.ts'
import { levelName } from '../engine/levels.ts'
import { suggestNext } from '../engine/suggestNext.ts'
import { conceptComplete, stepsOf } from '../engine/complete.ts'
import Rich from './Rich.tsx'
import Steps from './Steps.tsx'
import { gradeNumber, parseNumber } from '../engine/grade.ts'
import { fadeStage } from '../engine/fade.ts'
import { gaming, hintsOffered } from '../engine/habits.ts'
import { leaksAny, SAFE_HINTS } from '../engine/leak.ts'
import { buildSourceQuery } from '../engine/sourceq.ts'
import { diagnose, getBridge, gradeItem, reexplain, readUrl, type Attempt, type PageInfo, type Weak } from '../api.ts'
import { sessionId } from '../store.ts'
import { formatNumber } from '../engine/numerical.ts'
import NumericDrill from './NumericDrill.tsx'
import ConceptImages from './ConceptImages.tsx'
import { saveReport } from '../reports.ts'
import { loadProfile } from '../profile.ts'
import { loadTokenPrefs } from '../keys.ts'
import Formula from './Formula.tsx'
import AboutLesson from './AboutLesson.tsx'
const ExplainBack = lazy(() => import('./ExplainBack.tsx')) // rarely opened: kept out of the first download
import { bridgeFromPack, cleanGuess, MAX_GUESS, SAVER_LINE } from '../engine/guess.ts'
import { db, courseIdOf } from '../db.ts'
import { earlierTrap } from '../engine/errortags.ts'

interface Props {
  intent: Intent
  conceptTitle: string
  conceptId: string
  pack: ConceptPack | null
  loading: boolean
  loadError: string | null
  evidence: Evidence[]
  demo: boolean
  onEvidence: (e: Evidence) => void
  onMore: (rung: number, asked: string[], count?: number, weak?: Weak) => Promise<number>
  onRetry: () => void
  onNext?: () => void // the next topic in the course, if there is one
  nextTitle?: string
  onRenew: () => Promise<void>
  initial: CardState | null
  onProgress: (s: CardState) => void
  onHome: () => void
  onCourse: () => void
  fromClass?: string
  ceiling: number
  depth: Depth
  sourceTerm?: string
  basis?: { title: string; url: string }[] // web pages the course plan was based on
  step?: { n: number; of: number }
  oneLine?: string
  courseConcepts?: OutlineConcept[]
  prereqs: { id: string; title: string }[]
  onGoTo: (conceptId: string) => void
}

type Result = { ok: boolean; feedback?: string; afterwards?: string } | null

// The working side of an idea: the formula, where it comes from, why it looks that way, what moves it, and one worked number.
// Fading: the more you have shown, the less is handed over. The check here is practice only; it records nothing.
function WorkedExample({ ex, stage }: { ex: NonNullable<Practical['example']>; stage: 'full' | 'partial' | 'alone' }) {
  const [typed, setTyped] = useState('')
  const [done, setDone] = useState(false)
  const [ok, setOk] = useState(false)
  const own = stage === 'full' || ex.steps.length === 0 ? 'full' : stage
  const steps = own === 'alone' && !done ? [] : own === 'partial' && !done ? ex.steps.slice(0, -1) : ex.steps
  const unit = ex.unit ? ` ${ex.unit}` : ''
  return (
    <details>
      <summary>A worked example</summary>
      <p>{ex.problem}</p>
      <ol className="derive">{steps.map((x, i) => (<li key={i}>{x}</li>))}</ol>
      {own === 'full' || done ? (
        <p><b>Answer:</b> {ex.answer}{unit} <span className="muted small">(arithmetic checked by the app){own !== 'full' && (ok ? ' You got it.' : ' Not quite.')}</span></p>
      ) : (
        <div className="row">
          <label className="sr" htmlFor="we-ans">Your answer</label>
          <input id="we-ans" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {ex.unit && <span className="muted">{ex.unit}</span>}
          <button onClick={() => { if (parseNumber(typed) === null) return; setOk(gradeNumber({ answerNumber: ex.answer } as Item, typed)); setDone(true) }}>Check</button>
        </div>
      )}
    </details>
  )
}

function PracticalBlock({ p, stage = 'full' }: { p: Practical; stage?: 'full' | 'partial' | 'alone' }) {
  return (
    <div className="practical">
      <details open>
        <summary>The formula</summary>
        <Formula p={p} />
        {p.symbols.length > 0 && (
          <dl className="symbols">
            {p.symbols.map((s, i) => (<div key={i}><dt>{s.sym}</dt><dd>{s.meaning}{s.unit ? ` (${s.unit})` : ''}</dd></div>))}
          </dl>
        )}
      </details>
      {p.derivation.length > 0 && (
        <details>
          <summary>Where it comes from</summary>
          <ol className="derive">{p.derivation.map((d, i) => (<li key={i}>{d}</li>))}</ol>
        </details>
      )}
      {p.why && (
        <details>
          <summary>Why it has this form</summary>
          <p>{p.why}</p>
        </details>
      )}
      {p.factors.length > 0 && (
        <details>
          <summary>What changes the result</summary>
          <ul className="factors">{p.factors.map((f, i) => (<li key={i}><b>{f.name}.</b> {f.effect}</li>))}</ul>
        </details>
      )}
      {(p.assumptions?.length ?? 0) > 0 && (
        <details>
          <summary>Assumptions</summary>
          <ul className="plain">{p.assumptions!.map((x, i) => (<li key={i}>{x}</li>))}</ul>
        </details>
      )}
      {(p.limits?.length ?? 0) > 0 && (
        <details>
          <summary>When it stops being valid</summary>
          <ul className="plain">{p.limits!.map((x, i) => (<li key={i}>{x}</li>))}</ul>
        </details>
      )}
      {p.numerical && (
        <details>
          <summary>A worked numerical, step by step</summary>
          <p>{p.numerical.problem}</p>
          <ol className="derive steps">
            {p.numerical.steps.map((x, i) => (
              <li key={i} className={x.verified ? '' : 'unv'}>{x.text}{x.verified ? <> <b>= {formatNumber(x.result)}{x.unit ? ` ${x.unit}` : ''}</b></> : <> <span className="muted small">(not verified by the app: check this step yourself)</span></>}</li>
            ))}
          </ol>
          {p.numerical.answer !== null && <p><b>Answer:</b> {formatNumber(p.numerical.answer)}{p.numerical.unit ? ` ${p.numerical.unit}` : ''} <span className="muted small">(each step recomputed by the app)</span></p>}
          {p.numerical.sensitivity.length > 0 && (
            <div className="sens">
              <b>How sensitive is it?</b>
              <ul className="plain">{p.numerical.sensitivity.map((x, i) => (<li key={i}>{x.meaning ? `${x.meaning} (${x.sym}). ` : ''}{x.text}</li>))}</ul>
              <p className="muted small">Worked out by the app from the formula, one input at a time.</p>
            </div>
          )}
        </details>
      )}
      {(p.consider?.length ?? 0) > 0 && (
        <details>
          <summary>What an engineer must also consider</summary>
          <ul className="plain">{p.consider!.map((x, i) => (<li key={i}>{x}</li>))}</ul>
        </details>
      )}
      {p.example && <WorkedExample ex={p.example} stage={stage} />}
    </div>
  )
}

export default function ConceptCard(p: Props) {
  const cfg = p.demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const rungs = useMemo(() => [...(p.pack?.rungs ?? [])].sort((a, b) => a.rung - b.rung), [p.pack])
  const available = rungs.map((r) => r.rung)
  const I = p.initial
  const [rungNo, setRungNo] = useState<number | null>(I?.rung ?? null)
  const [phase, setPhase] = useState<Phase>(I?.phase ?? (p.evidence.some((e) => e.conceptId === p.conceptId) ? 'explain' : 'overview'))
  const [bridge, setBridge] = useState<Bridge | null>(I?.bridge ?? null)
  const [bridging, setBridging] = useState(false)
  const [guess, setGuess] = useState(I?.guess ?? '')
  const [explainText, setExplainText] = useState<{ style: string; text: string } | null>(I?.explainShown ?? null)
  const shownTexts = useRef<string[]>([])
  const [tried, setTried] = useState<string[]>(I?.tried ?? [])
  const [idx, setIdx] = useState(I?.idx ?? 0)
  const [hints, setHints] = useState(I?.hints ?? 0)
  const [answer, setAnswer] = useState(I?.answerDraft ?? '')
  const [choice, setChoice] = useState<number | null>(I?.choice ?? null)
  const [result, setResult] = useState<Result>(I?.result ?? null)
  const marginRef = useRef<HTMLElement>(null)
  const [sideSel, setSide] = useState<'notes' | 'pad' | 'src' | 'why'>('notes')
  const ORDER: Depth[] = ['basic', 'medium', 'advanced', 'ultra']
  const reachedTop = (() => { let t = -1; for (let r = 0; r <= 7; r++) if (rungMastered(p.evidence, p.conceptId, r, cfg)) t = r; return t })()
  // sources follow what the learner has actually covered: papers and research only after the formal levels, not after an overview
  const coveredDepth = ORDER[Math.min(ORDER.indexOf(p.depth), reachedTop >= 7 ? 3 : reachedTop >= 5 ? 2 : reachedTop >= 3 ? 1 : 0)]
  // what exists but is held back until the learner has the groundwork to follow it
  const ahead = [
    ORDER.indexOf(p.depth) >= 1 && reachedTop < 3 ? { what: 'History of the idea', after: levelName(3), why: 'It leans on the numbers and units.' } : null,
    ORDER.indexOf(p.depth) >= 2 && reachedTop < 5 ? { what: 'Research papers', after: levelName(5), why: 'They assume the formulas, derivations and limits, so they would not make sense yet.' } : null,
    ORDER.indexOf(p.depth) >= 3 && reachedTop < 7 ? { what: 'Latest research and open questions', after: levelName(7), why: 'They build on everything before.' } : null,
  ].filter((x): x is { what: string; after: string; why: string } => x !== null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  // A source opens inside the app, above the notes and scratchpad, so the learner reads and writes side by side.
  const [reading, setReading] = useState<Reading | null>(null)
  const [page, setPage] = useState<PageInfo | null>(null)
  const [pageBusy, setPageBusy] = useState(false)
  const openReading = (r: Reading) => {
    setReading(r); setPage(null); setPageBusy(true); setSide('notes')
    readUrl(r.url).then((x) => setPage(x.blocked ? null : x)).catch(() => {}).finally(() => setPageBusy(false)) // sites that do not allow reading fall back to the summary we already hold
  }
  const side = sideSel === 'src' && phase !== 'done' ? 'notes' : sideSel // Read more only exists once the concept is done
  // below 860px the margin sits under the question, so bring new feedback into view
  useEffect(() => {
    if (result && window.matchMedia('(max-width: 999px)').matches) marginRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [result])
  const shownAt = useRef(Date.now())
  useEffect(() => { shownAt.current = Date.now() }, [idx, phase]) // time taken runs from the question appearing
  const [wrongs, setWrongs] = useState(I?.wrongs ?? 0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<number[]>(I?.dismissed ?? [])
  const [batchStart, setBatchStart] = useState(I?.batchStart ?? 0)
  const [diag, setDiag] = useState<Diag | null>(I?.diag ?? null)
  const [showOrig, setShowOrig] = useState(false)
  const [pausing, setPausing] = useState(false)
  const [note, setNote] = useState(I?.note ?? '')
  useEffect(() => { const t = noteRef.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.max(280, t.scrollHeight + 2)}px` } }, [note, sideSel]) // grows with what is written; the panel scrolls only when it outgrows the screen
  const [ink, setInk] = useState<Record<string, Stroke[]>>(I?.ink ?? {})
  const [reporting, setReporting] = useState<'closed' | 'open' | 'sent'>('closed')
  const [rebuild, setRebuild] = useState<'idle' | 'ask'>('idle')
  const [repPart, setRepPart] = useState('Explanation')
  const [repText, setRepText] = useState('')
  const resumed = !!I && (I.answerDraft.trim().length > 0 || I.guess.trim().length > 0)

  // Save after every change so the learner can stop at any moment and return to this exact spot.
  // The callback is kept in a ref so a new function identity on each parent render cannot retrigger the save.
  const saveRef = useRef(p.onProgress)
  saveRef.current = p.onProgress
  useEffect(() => {
    if (rungNo === null) return
    saveRef.current({ rung: rungNo, phase, guess, explainShown: explainText, tried, idx, batchStart, hints, answerDraft: answer, choice, result, wrongs, dismissed, note, ink, diag, bridge })
  }, [rungNo, phase, guess, explainText, tried, idx, batchStart, hints, answer, choice, result, wrongs, dismissed, note, ink, diag, bridge])

  // Start every new concept at its gentlest rung: our teaching pattern first, adapt from evidence.
  useEffect(() => {
    if (rungNo === null && available.length) setRungNo(Math.min(...available))
  }, [available, rungNo])

  const rung: Rung | undefined = rungs.find((r) => r.rung === rungNo)
  const protection = inProtection(p.evidence, p.conceptId)
  const mastered = rung ? rungMastered(p.evidence, p.conceptId, rung.rung, cfg) : false
  // Suggest the next step from the latest answers on this idea: mostly wrong means go back over it, otherwise keep practising.
  const lastAnswers = rung ? p.evidence.filter((e) => e.conceptId === p.conceptId && e.rung === rung.rung).sort((a, b) => a.at - b.at).slice(-6) : []
  const suggestion = suggestNext(lastAnswers)

  function resetItem() {
    setHints(0)
    setAnswer('')
    setChoice(null)
    setResult(null)
    setWrongs(0)
    setErr(null)
  }
  function goRung(n: number) {
    setRungNo(n)
    setPhase(p.evidence.some((e) => e.conceptId === p.conceptId && e.rung === n) ? 'explain' : 'predict') // a level already worked on skips the guess
    setBridge(null)
    setBridging(false)
    setGuess('')
    setExplainText(null)
    setTried([])
    setDiag(null)
    setShowOrig(false)
    setIdx(0)
    setBatchStart(0)
    resetItem()
  }

  // Hooks must run on every render, so this sits above the early returns below.
  const [trap, setTrap] = useState<{ course: string; pattern: string } | null>(null)
  useEffect(() => {
    let live = true
    if (!diag?.tag) { setTrap(null); return }
    Promise.all([db.courses.toArray(), db.progress.toArray()]).then(([cs, pr]) => { if (live) setTrap(earlierTrap(diag.tag, courseIdOf(p.conceptId), cs, pr)) }).catch(() => {})
    return () => { live = false }
  }, [diag?.tag, p.conceptId])

  if (p.loadError)
    return (
      <div className="panel">
        <p className="err">{p.loadError}</p>
        <button onClick={p.onRetry}>Try again</button>
      </div>
    )
  if (p.loading || !p.pack || !rung)
    return (
      <div className="panel">
        <div className="skeleton" />
        <p className="muted">Preparing a lesson on “{p.conceptTitle}” for you…</p>
      </div>
    )

  const items = rung.items
  const item: Item | undefined = items[idx]
  const shownExplain = explainText?.text ?? rung.explanation
  const showDiag = !!diag && !explainText
  const orig = !explainText && (!diag || showOrig || !diag.reteach) // the extras of the original lesson (hook, example, mix-ups) show only with it

  // What the learner answered on this rung (first try of each question), newest last. The server grades from its own sealed keys.
  const wrongOf = (r: Evidence) => items.find((i) => i.id === r.itemId)
  const attempts: Attempt[] = p.evidence.filter((e) => e.conceptId === p.conceptId && e.rung === rung.rung).sort((a, b) => a.at - b.at).slice(-8).flatMap((e) => { const it = wrongOf(e); return it?.keyId ? [{ itemId: it.keyId, prompt: it.prompt, learnerAnswer: e.answer ?? '', correct: e.correct, hints: e.hintsUsed }] : [] })
  const weak: Weak = { focus: diag?.focus ?? [], wrong: attempts.filter((a) => !a.correct).map((a) => ({ prompt: a.prompt, learnerAnswer: a.learnerAnswer })) }
  const seenPrompts = items.map((i) => i.prompt) // every question of this rung so far, so nothing earlier comes back

  const openIds = (answered: Set<string>) => items.flatMap((i) => (i.keyId && !answered.has(i.keyId) ? [i.keyId] : [])) // the rung's questions not yet answered right: the server checks new text against their keys

  async function review() {
    setBusy(true)
    setErr(null)
    let got = false
    try {
      const shown = [rung?.explanation ?? '', ...shownTexts.current, rung?.example ?? ''].filter(Boolean).map((t) => t.slice(0, 600))
      const answered = new Set(attempts.filter((a) => a.correct).map((a) => a.itemId))
      const d = await diagnose(p.intent, p.conceptTitle, rung?.rung ?? 0, shown, attempts, openIds(answered), await loadProfile(p.conceptId), guess)
      if (d.reteach && leaksAny(d.reteach, rung?.items ?? [])) d.reteach = ''
      if (d.reteach) shownTexts.current.push(d.reteach)
      // the diagnosis is kept even if the new questions fail to come
      setDiag(d)
      setShowOrig(false)
      setExplainText(null)
      got = true
      // fresh questions on exactly those weak spots: practice never restarts on the ones already answered
      const start = items.length
      const added = await p.onMore(rung?.rung ?? 0, seenPrompts, 3, { focus: d.focus, wrong: weak.wrong }).catch((e) => { setErr(e.message); return 0 })
      resetItem()
      if (added) { setBatchStart(start); setIdx(start) }
      else { setIdx(start); setErr((e) => e ?? 'No new questions came back. Use “More questions” in a moment.') } // idx past the end: never back to an answered question
      setPhase('explain')
    } catch (e: any) {
      setErr(e.message)
      if (got) { setIdx(items.length); setPhase('explain') }
    } finally {
      setBusy(false)
    }
  }

  // The learner's guess is never graded. First try the stored misconceptions (no call); only then, with saver mode off, one short model call.
  async function submitGuess(skip: boolean) {
    const g = skip ? '' : cleanGuess(guess)
    setGuess(g)
    setPhase('explain')
    if (!g || !rung) return
    const hit = bridgeFromPack(g, p.pack?.misconceptions ?? [])
    if (hit) return setBridge({ text: hit.text, from: 'pack', wrong: hit.wrong })
    if (loadTokenPrefs().saver) return setBridge({ text: SAVER_LINE, from: 'saver' })
    setBridging(true)
    try {
      const text = await getBridge({ intent: p.intent, concept: p.conceptTitle, rung: rung.label, hook: rung.predict, guess: g, wrongIdeas: (p.pack?.misconceptions ?? []).filter((m) => m.wrong).slice(0, 3).map((m) => m.wrong), openIds: openIds(new Set()) })
      setBridge({ text: text && !leaksAny(text, rung.items) ? text : SAVER_LINE, from: text ? 'ai' : 'saver' })
    } catch {
      setBridge({ text: SAVER_LINE, from: 'saver' })
    } finally {
      setBridging(false)
    }
  }

  async function anotherWay() {
    setBusy(true)
    setErr(null)
    try {
      const seenBefore = [rung?.explanation ?? '', ...shownTexts.current, rung?.example ?? ''].filter(Boolean).map((t) => t.slice(0, 200)).slice(-6)
      const r = await reexplain(p.intent, p.conceptTitle, shownExplain, explainText?.style ?? 'original', guess, seenBefore, tried.length, { wrongAttempts: weak.wrong, lastDiagnosis: diag?.pattern ?? '' }, openIds(new Set(attempts.filter((a) => a.correct).map((a) => a.itemId))), await loadProfile(p.conceptId))
      shownTexts.current.push(r.text)
      if (leaksAny(r.text, rung?.items ?? [])) throw new Error('That explanation came too close to an answer, so I discarded it. Try again.')
      setExplainText(r)
      setTried((t) => [...t, r.style])
    } catch (e: any) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function check() {
    if (!item || !rung) return
    if (item.type === 'number' && parseNumber(answer) === null) {
      setResult({ ok: false, feedback: 'Type a number (units are optional).' })
      return
    }
    if (item.type === 'text' && !answer.trim()) return
    setBusy(true)
    setErr(null)
    let ok = false
    let feedback: string | undefined
    let afterwards = ''
    try {
      if (item.type === 'mcq' && choice === null) return
      const g = await gradeItem(item, { choice, answer })
      ok = g.ok
      feedback = g.feedback || undefined
      // older saved lessons still hold the explanation locally; sealed ones get it from the server only when it is due
      afterwards = item.keyId ? g.afterwards : ok || wrongs + 1 >= 2 ? item.afterwards : ''
    } catch (e: any) {
      setBusy(false)
      if (e?.code === 'KEY_GONE') { setErr('This question was retired, so the lesson is being rewritten with fresh questions…'); p.onRenew().then(() => setErr('')); return } // the server forgot its answer key: rebuild instead of dead-ending
      setErr(e.message)
      return
    }
    setBusy(false)
    // Only the first attempt on an item counts as evidence.
    if (!ok && feedback && leaksAny(feedback, [item])) feedback = SAFE_HINTS[1]
    const seen = p.evidence.some((e) => e.itemId === item.id)
    if (wrongs === 0 && !result && !seen) {
      p.onEvidence({ itemId: item.id, conceptId: p.conceptId, rung: rung.rung, kind: item.kind, correct: ok, hintsUsed: hints, answer: (item.type === 'mcq' ? item.options?.[choice ?? -1] ?? '' : answer).slice(0, 400), session: sessionId(), at: Date.now(), ms: Date.now() - shownAt.current })
    }
    setResult({ ok, feedback, afterwards })
    if (!ok) setWrongs((w) => w + 1)
  }

  function next() {
    resetItem()
    if (idx + 1 >= items.length) setPhase('done')
    else setIdx(idx + 1)
  }

  async function more(count?: number) {
    if (!rung) return
    setBusy(true)
    setErr(null)
    try {
      const start = items.length
      const added = await p.onMore(rung.rung, seenPrompts, count, weak)
      if (!added) throw new Error('No new questions came back. Try again in a moment.')
      setBatchStart(start)
      setIdx(start)
      setPhase('practice')
      resetItem()
    } catch (e: any) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const nextRung = available.filter((r) => r > rung.rung).sort((a, b) => a - b)[0]
  const nextState =
    nextRung !== undefined
      ? rungState({ evidence: p.evidence, conceptId: p.conceptId, rung: nextRung, stage: p.intent.stage, available, protection, dismissed, cfg, ceiling: p.ceiling })
      : null
  const ceiling = p.ceiling
  const myRungs = stepsOf({ depth: p.depth, intent: p.intent }, p.conceptId) // the same list Contents and the gate use
  const complete = conceptComplete(p.evidence, p.conceptId, myRungs, cfg) // every one of them passed

  const answeredHere = p.evidence.filter((e) => e.conceptId === p.conceptId && e.rung === rung.rung)
  const correctHere = answeredHere.filter((e) => e.correct).length
  const nextStep =
    phase === 'practice' && item
      ? `Next: question ${idx + 1 - batchStart} of ${items.length - batchStart}. Coming back tomorrow also counts toward understanding it.`
      : phase === 'done'
        ? 'Next: a few more questions, or come back tomorrow.'
        : 'Next: read the idea, then try a question.'

  // Three misses in the last four answers on this concept: offer to strengthen a prerequisite first.
  const recent = p.evidence.filter((e) => e.conceptId === p.conceptId).sort((x, y) => x.at - y.at).slice(-4)
  const stepBack = recent.length >= 3 && recent.filter((e) => !e.correct).length >= 3 && p.prereqs.length > 0 ? p.prereqs[p.prereqs.length - 1] : null

  const hintCap = hintsOffered(p.evidence, p.conceptId)
  const rushing = gaming(p.evidence.filter((e) => e.conceptId === p.conceptId))

  if (pausing)
    return (
      <section className="panel stop" aria-labelledby="stop-h">
        <h2 id="stop-h">Good place to stop</h2>
        <ol className="recap">
          <li>
            You worked on “{p.conceptTitle}”: {correctHere} of {answeredHere.length} answered right so far.
          </li>
          <li>{rung.explanation.replace(/\*\*/g, '').split(/(?<=[.!?])\s/)[0]}</li>
          <li>{nextStep}</li>
        </ol>
        <p className="muted small">Your place is saved. Nothing is lost if you close this.</p>
        <div className="row">
          <button className="primary" onClick={p.onHome}>Back to home</button>
          <button onClick={() => setPausing(false)}>Keep going</button>
        </div>
      </section>
    )

  return (
    <div className="panel">
      <div className="cardhead">
        <button className="link" onClick={p.onCourse}>← {p.conceptTitle.length > 0 ? 'Course' : 'Back'}</button>
        {p.step && <span className="stepno" aria-label={`Topic ${p.step.n} of ${p.step.of}`}>Topic {p.step.n} of {p.step.of}</span>}
        {(phase === 'predict' || phase === 'explain') && rung.rung === Math.min(...available) && <button className="link small" onClick={() => setPhase('overview')}>Overview</button>}
        <button onClick={() => setPausing(true)}>Pause</button>
      </div>
      <p className="muted tiny aibanner">AI-written draft. It can be wrong. Check anything important.</p>
      {p.fromClass && <p className="muted small">From class on {p.fromClass}</p>}
      {resumed && <p className="muted small">You’re back where you left off.</p>}
      <Steps steps={myRungs.map((r) => ({ label: rungs.find((x) => x.rung === r)?.label ?? levelName(r), done: rungPassed(p.evidence, p.conceptId, r, cfg) }))} />
      <div className="rungbar">
        {rungs.map((r) => {
          const st = rungState({ evidence: p.evidence, conceptId: p.conceptId, rung: r.rung, stage: p.intent.stage, available, protection, dismissed: [], cfg, ceiling: p.ceiling })
          const clickable = st === 'mastered' || st === 'learning' || st === 'offered'
          return (
            <button key={r.rung} className={`chip ${r.rung === rung.rung ? 'on' : ''} ${st}`} disabled={!clickable} onClick={() => { if (r.rung !== rung.rung) goRung(r.rung) }} aria-current={r.rung === rung.rung ? 'step' : undefined} title={st}>
              {st === 'mastered' ? '✓ ' : ''}
              {r.label}
            </button>
          )
        })}
      </div>

      {showSlowDown(p.evidence, p.conceptId, phase) && (
        <div className="notice">
          Let’s slow down. That was a tough stretch, and it’s fine. Try “Explain another way”, or take a short break.
        </div>
      )}

      <div className="workbench">
        <div className="work">
      {phase === 'overview' && (
        <AboutLesson pack={p.pack} conceptId={p.conceptId} title={p.conceptTitle} oneLine={p.oneLine} concepts={p.courseConcepts ?? []} goal={p.intent.goal} needsFirst={p.pack.needsFirst} buildsOn={p.pack.buildsOn ?? []} onStart={() => setPhase('predict')} />
      )}
      {phase === 'predict' && (
        <div className="guess">
          <h1 className="h2">{p.conceptTitle}</h1>
          {rung.predict && <p className="lead">{rung.predict}</p>}
          {rung.why && <p><b>Why this matters. </b>{rung.why}</p>}
          <label htmlFor="guess"><b>What do you think is going on?</b> <span className="muted small">A short guess is fine. It is never marked.</span></label>
          <textarea id="guess" rows={3} maxLength={MAX_GUESS} value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="Your best guess, in your own words" />
          <div className="row">
            <button className="primary" onClick={() => submitGuess(false)} disabled={!guess.trim()}>Show me the idea</button>
            <button type="button" className="link" onClick={() => submitGuess(true)}>Skip</button>
            <span className="muted small">{guess.length} / {MAX_GUESS}</span>
          </div>
        </div>
      )}

      {phase === 'explain' && (
        <>
          <h1 className="h2">{p.conceptTitle}</h1>
          {diag && showDiag && (
            <>
              <div className="example">
                <b>Where it went wrong</b>
                <p>{diag.pattern}</p>
                {trap && <p className="muted small">You hit this kind of trap before in {trap.course}: {trap.pattern}</p>}
              </div>
              {diag.reteach && <p className="body">{diag.reteach}</p>}
              {diag.reteach && <button type="button" className="link small" onClick={() => setShowOrig(!showOrig)}>{showOrig ? 'Hide the original explanation' : 'Show the original explanation'}</button>}
            </>
          )}
          {orig && rung.predict && <p className="lead">{rung.predict}</p>}
          {orig && guess.trim() && (
            <div className="example">
              <b>From your guess</b>
              <p className="muted small">You guessed: “{guess.trim()}”</p>
              {bridging ? <p className="muted small" role="status">Reading your guess…</p> : bridge && <p>{bridge.text}</p>}
            </div>
          )}
          {orig && rung.why && <p><b>Why this matters. </b>{rung.why}</p>}
          {(!diag || !showDiag || !diag.reteach || showOrig) && <Rich text={shownExplain} />}
          {rung.terms?.some((t) => t.term && t.plain) ? <details className="small"><summary>Words in this lesson</summary><ul className="plain">{rung.terms.filter((t) => t.term && t.plain).map((t) => <li key={t.term}><b>{t.term}</b>: {t.plain}</li>)}</ul></details> : null}
          {orig && <ConceptImages query={buildSourceQuery(p.sourceTerm || p.conceptTitle, p.intent.subject, p.intent.field)} concept={{ title: p.conceptTitle, term: p.sourceTerm }} course={{ courseTitle: p.intent.topic, subject: p.intent.subject, field: p.intent.field, level: p.intent.level }} />}
          {orig && rung.example && (
            <div className="example">
              <b>Think of it like this: </b>
              {rung.example}
            </div>
          )}
          {orig && (p.pack?.misconceptions ?? []).filter((m) => m.wrong && m.fix).slice(0, 2).length > 0 && (
            <div className="example">
              <b>A common mix-up</b>
              <ul className="plain">{(p.pack?.misconceptions ?? []).filter((m) => m.wrong && m.fix).slice(0, 2).map((m, i) => <li key={i}>{m.wrong} {m.fix}</li>)}</ul>
            </div>
          )}
          {orig && (p.pack?.meetAgain ?? []).length > 0 && (
            <div className="example">
              <b>You will meet this idea again</b>
              <ul className="plain">{(p.pack?.meetAgain ?? []).map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
          {explainText && <p className="muted small">Explained as: {explainText.style}</p>}
          {rung.practical && <PracticalBlock p={rung.practical} stage={fadeStage(p.evidence, p.conceptId, rung.rung)} />}
          {rung.practical?.drill && <NumericDrill drill={rung.practical.drill} conceptId={p.conceptId} rung={rung.rung} evidence={p.evidence} onEvidence={p.onEvidence} />}
          {err && <p className="err">{err}</p>}
          <div className="row">
            {item ? <button className="primary" onClick={() => setPhase('practice')}>Got it, try questions</button> : <button className="primary" onClick={() => setPhase('done')}>Back to the summary</button>}
            <button onClick={anotherWay} disabled={busy}>{busy ? 'Thinking…' : tried.length ? 'Another way again' : 'Explain another way'}</button>
          </div>
        </>
      )}

      {phase === 'practice' && item && (
        <>
          <div className="muted small">
            Question {idx + 1 - batchStart} of {items.length - batchStart} · {item.kind === 'transfer' ? 'new situation' : item.kind === 'why' ? 'explain why' : 'try it'}
          </div>
          <div>
              {rushing && <p className="muted small">Slow down for one question: read it, then try before clicking a hint.</p>}
              <p className="lead">{item.prompt}</p>

              {item.type === 'mcq' && (
                <div className="opts">
                  {item.options?.map((o, i) => (
                    <label key={i} className={`opt ${choice === i ? 'sel' : ''}`}>
                      <input type="radio" name="o" disabled={!!result?.ok} checked={choice === i} onChange={() => { setChoice(i); setResult(null) }} />
                      {o}
                    </label>
                  ))}
                </div>
              )}
              {item.type === 'number' && (
                <>
                  <label className="sr" htmlFor="ans">Your answer</label>
                  <input id="ans" className="line" inputMode="decimal" placeholder={`Your answer${item.answerUnit ? ` (${item.answerUnit})` : ''}`} value={answer} onChange={(e) => { setAnswer(e.target.value); setResult(null) }} onKeyDown={(e) => e.key === 'Enter' && check()} />
                </>
              )}
              {item.type === 'text' && (
                <>
                  <label className="sr" htmlFor="ans">Your answer</label>
                  <textarea id="ans" rows={3} placeholder="Explain in your own words" value={answer} onChange={(e) => { setAnswer(e.target.value); setResult(null) }} />
                </>
              )}
              {err && <p className="err" role="alert">{err}</p>}

              <div className="row">
                {!result?.ok && (
                  <button className="primary" onClick={check} disabled={busy || (item.type === 'mcq' ? choice === null : !answer.trim())}>
                    {busy ? 'Checking…' : 'Check'}
                  </button>
                )}
                {!result?.ok && hints < hintCap && <button onClick={() => setHints(hints + 1)}>{hints === 0 ? 'Give me a hint' : 'Another hint'}</button>}
                {!result?.ok && hints >= hintCap && hints < 3 && <span className="muted small">Try it before using another hint.</span>}
                {(result?.ok || wrongs >= 2) && <button className="primary" onClick={next}>Next</button>}
              </div>
          </div>
        </>
      )}

      {phase === 'done' && (
        <>
          <h1 className="h2">{mastered ? `You’ve got “${rung.label}”` : 'Good work so far'}</h1>
          {mastered ? (
            <p className="body">
              You showed it on new questions, including a new situation and a “why”. That counts as understanding, not memorising.
              {nextState === 'offered' && ' There is a next layer, whenever you want it.'}
            </p>
          ) : (
            <p className="body">
              {p.demo
                ? 'Not at “understood” yet. A few more questions will show it.'
                : 'Understanding needs to hold up over time. Come back later with fresh questions, or try some more now.'}
            </p>
          )}
          {err && <p className="err">{err}</p>}
          {mastered && nextState === 'offered' && nextRung !== undefined && (
            <div className="invite">
              <p>
                <b>Next layer:</b> {rungs.find((r) => r.rung === nextRung)?.label}. About 10 minutes.
              </p>
              <div className="row">
                <button className="primary" onClick={() => goRung(nextRung)}>Go deeper</button>
                <button onClick={() => setDismissed([...dismissed, nextRung])}>Not now</button>
              </div>
            </div>
          )}
          {mastered && (nextRung === undefined || nextState === 'wonder') && p.pack.wonder && (
            <div className="wonder">
              <b>A question to carry with you</b>
              <p>{p.pack.wonder}</p>
              <p className="muted small">No need to answer. It opens up when you’re ready for it.</p>
            </div>
          )}
          {!mastered && (
            <>
              <p className="body"><b>Suggested next:</b> {suggestion === 'next' ? 'You have shown enough on this idea. Move on, or try a few more.' : suggestion === 'review' ? 'Go over the idea once more. Your latest answers show it is not clear yet.' : 'Try a few fresh questions. You are close.'}</p>
              <div className="row">
                {suggestion === 'next' ? (
                  <>
                    {nextState === 'offered' && nextRung !== undefined && <button className="primary" onClick={() => goRung(nextRung)}>Next step: {rungs.find((r) => r.rung === nextRung)?.label} →</button>}
                    {!complete ? (p.onNext && <button className="link" onClick={p.onNext}>Skip to next topic: {p.nextTitle} →</button>) : p.onNext ? <button className="primary" onClick={p.onNext}>Next topic: {p.nextTitle} →</button> : <><span className="body">You have finished this course.</span><button className="primary" onClick={p.onCourse}>Back to the course</button></>}
                    <button className="link" onClick={() => more(3)} disabled={busy}>{busy ? 'Writing new questions…' : 'A few more questions first'}</button>
                  </>
                ) : suggestion === 'review' ? (
                  <>
                    <button className="primary" onClick={review} disabled={busy}>{busy ? 'Looking at your answers…' : 'Review the idea again'}</button>
                    <button onClick={() => more()} disabled={busy}>{busy ? 'Writing new questions…' : 'More questions'}</button>
                    {p.onNext && <button className="link" onClick={p.onNext}>Skip to next topic: {p.nextTitle} →</button>}
                  </>
                ) : (
                  <>
                    <button className="primary" onClick={() => more()} disabled={busy}>{busy ? 'Writing new questions…' : 'More questions'}</button>
                    {p.onNext && <button className="link" onClick={p.onNext}>Skip to next topic: {p.nextTitle} →</button>}
                  </>
                )}
              </div>
            </>
          )}
          {mastered && <Suspense fallback={null}><ExplainBack key={rung.rung} intent={p.intent} concept={p.conceptTitle} rungLabel={rung.label} lesson={rung.explanation} openIds={openIds(new Set(attempts.filter((a) => a.correct).map((a) => a.itemId)))} /></Suspense>}
          {mastered && p.onNext && <div className="row"><button className={complete ? 'primary' : 'link'} onClick={p.onNext}>{complete ? 'Next topic' : 'Skip to next topic'}: {p.nextTitle} →</button></div>}
          {mastered && rung.rung >= ceiling && <p className="muted small">That is as deep as your depth setting goes. Move the slider on the course page to go further.</p>}
          {p.pack.readNext.length > 0 && mastered && (
            <p className="muted small">Suggested reading (titles only, check them yourself): {p.pack.readNext.join(' · ')}</p>
          )}
        </>
      )}
      <div className="report">
        {reporting === 'closed' && <button type="button" className="link small" onClick={() => setReporting('open')}>Report a mistake</button>}
        {reporting === 'closed' && (rebuild === 'ask' ? (
          <span role="group" aria-label="Rebuild this lesson" className="small"> This throws away this lesson and writes a new one. Your answers stay. Rebuild?{' '}
            <button type="button" className="link small" onClick={() => { setRebuild('idle'); p.onRenew().catch(() => {}) }}>Rebuild</button>{' '}
            <button type="button" className="link small" autoFocus onClick={() => setRebuild('idle')}>Cancel</button>
          </span>
        ) : <button type="button" className="link small" onClick={() => setRebuild('ask')}>Rebuild this lesson</button>)}
        {reporting === 'open' && (
          <form onSubmit={(e) => { e.preventDefault(); if (!repText.trim()) return; saveReport({ conceptId: p.conceptId, courseTitle: p.intent.topic, conceptTitle: p.conceptTitle, part: repPart, text: repText.trim(), promptVersion: p.pack?.meta?.promptVersion ?? '', model: p.pack?.meta?.model ?? '' }); setRepText(''); setReporting('sent') }}>
            <label className="small" htmlFor="rep-part">Which part </label>
            <select id="rep-part" value={repPart} onChange={(e) => setRepPart(e.target.value)}>
              {['Explanation', 'A question', 'An answer', 'A source'].map((o) => <option key={o}>{o}</option>)}
            </select>
            <label className="sr" htmlFor="rep-text">What is wrong</label>
            <textarea id="rep-text" rows={3} maxLength={500} placeholder="What is wrong?" value={repText} onChange={(e) => setRepText(e.target.value)} />
            <div className="row"><button type="submit" disabled={!repText.trim()}>Save report</button><button type="button" className="link small" onClick={() => setReporting('closed')}>Cancel</button></div>
          </form>
        )}
        {reporting === 'sent' && <p className="muted small">Saved on this device. Use Settings &gt; Your data to download your backup and send it to the maintainer if you want it reviewed.</p>}
      </div>
        </div>
        <aside className="margin" aria-label="Margin notes" ref={marginRef}>
          <div aria-live="polite">
            {phase === 'practice' && item && (
              <>
              {hints > 0 && (
                <ol className="hints">
                  {item.hints.slice(0, hints).map((h, i) => (
                    <li key={i}>{item.genericHints?.[i] ? 'A general nudge (the specific hint was withheld to avoid giving the answer): ' : ''}{h}</li>
                  ))}
                </ol>
              )}
              {result && (
                <div className={`result ${result.ok ? 'good' : 'bad'}`}>
                  <b>{result.ok ? 'Yes, that works.' : 'Not quite yet.'}</b> {result.feedback}
                  {result.afterwards && <div className="after">{result.afterwards}</div>}
                </div>
              )}
              {stepBack && (
                <div className="notice">
                  <p>This one keeps slipping, and that is fine. It builds on <b>{stepBack.title}</b>. Let’s strengthen that first.</p>
                  <button onClick={() => p.onGoTo(stepBack.id)}>Go to {stepBack.title}</button>
                </div>
              )}
              </>
            )}
          </div>
          {reading && (
            <div className="reader" aria-label="Reading">
              <div className="between"><b className="small">{page?.title || reading.title}</b><button type="button" className="link small" onClick={() => setReading(null)}>Close reading</button></div>
              <div className="readbody">
                {pageBusy && <p className="muted small" role="status">Opening…</p>}
                {page ? <><p className="small">{page.excerpt}…</p><p className="muted small">{page.note}</p></> : !pageBusy && <p className="small">{reading.blurb || 'No preview is available for this page.'}</p>}
                <p className="small"><a href={reading.url} target="_blank" rel="noreferrer noopener">Open the full page in your browser</a></p>
              </div>
            </div>
          )}
          <div className="sidetabs" role="tablist" aria-label="Your workspace">
            {([['notes', 'Notes'], ['pad', 'Scratchpad'], ...(phase === 'done' ? [['src', 'Read more']] : []), ['why', 'Where this comes from']] as [string, string][]).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={side === id} className={side === id ? 'sel' : ''} onClick={() => setSide(id as 'notes' | 'pad' | 'src' | 'why')}>{label}</button>
            ))}
          </div>
          <div className="sidepanel" role="tabpanel">
            {side === 'notes' && (
              <div className="mynote">
                <label className="sr" htmlFor="mynote">Notes in your own words</label>
                <textarea id="mynote" ref={noteRef} placeholder="What would you tell a friend about this? Your own words, kept with this concept." value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            )}
            {side === 'pad' && <Scratchpad key={item?.id ?? 'free'} height={Math.max(180, Math.round(window.innerHeight * (reading ? 0.22 : 0.36)))} strokes={ink[item?.id ?? 'free'] ?? []} onChange={(st) => setInk((m) => ({ ...m, [item?.id ?? 'free']: st }))} />}
            {side === 'src' && phase === 'done' && ahead.length > 0 && (
              <ul className="plain ahead" aria-label="Coming up">
                {ahead.map((a) => <li key={a.what}><span className="lockg"><Lock /></span> <b>{a.what}</b> <span className="muted small">unlock after {a.after}. {a.why}</span></li>)}
              </ul>
            )}
            {side === 'why' && (
              <div className="origin">
                <p><b>The lesson.</b> Written by an AI model as a draft, not checked by a teacher. {p.pack.grounding && p.pack.grounding.length > 0 ? <>It was reframed for your level from these pages: {p.pack.grounding.map((g, i) => <span key={g.url}>{i > 0 && ', '}<a href={g.url} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => { e.preventDefault(); openReading({ url: g.url, title: g.title }) }}>{g.title}</a></span>)}.</> : 'No web page was found for it, so it comes from the model\'s general knowledge.'} Numbers in worked examples and drills are calculated by the app, and answers are checked on the server.</p>
                {p.pack.web && p.pack.web.length > 0 && <p><b>From the web.</b> Live search results given to the lesson writer: {p.pack.web.map((g, i) => <span key={g.url}>{i > 0 && ', '}<a href={g.url} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => { e.preventDefault(); openReading({ url: g.url, title: g.title }) }}>{g.title}</a> <span className="muted small">(fetched {g.fetched})</span></span>)}.</p>}
                <p><b>The course plan.</b> {p.basis && p.basis.length > 0 ? <>Built from what these pages say a course like this contains: {p.basis.map((b, i) => <span key={b.url}>{i > 0 && ', '}<a href={b.url} target="_blank" rel="noopener noreferrer nofollow">{b.title || 'page'}</a></span>)}.</> : 'Planned by the AI model from its general knowledge of courses like this, and from any outline or notes you pasted.'}</p>
                <p><b>Read more.</b> Encyclopedia articles come from Wikipedia, research papers from OpenAlex, and the pages you open come from the sites you choose. All have links, and none is rewritten by the AI.</p>
                {(p.pack.meta?.promptVersion || p.pack.meta?.model) && <p className="muted small">Written by {p.pack.meta.model ?? 'an unknown model'}.</p>}
                <p className="muted small">Check anything important against your textbook or the original pages.</p>
              </div>
            )}
            {side === 'src' && phase === 'done' && <SourceCards query={buildSourceQuery(p.sourceTerm || p.conceptTitle, p.intent.subject, p.intent.field)} subject={`${p.intent.subject} ${p.intent.field ?? ''}`} concept={{ title: p.conceptTitle, term: p.sourceTerm }} course={{ courseTitle: p.intent.topic, subject: p.intent.subject, field: p.intent.field, level: p.intent.level }} fallback={p.intent.topic} level={p.intent.level} depth={coveredDepth} onRead={openReading} />}
          </div>
        </aside>
      </div>
    </div>
  )
}
