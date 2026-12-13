import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { fieldOf } from './types.ts'
import { buildStages } from './engine/stages.ts'
import type { Ask, CardState, Clarification, ConceptPack, Course, Evidence, Outline, OutlineConcept, Depth } from './types.ts'
import { loadProfile } from './profile.ts'
import { ApiError, OPEN_CONCEPT_EVENT, getConcept, getStatus, saveKey, extendOutline, readUrl, type Status } from './api.ts'
import { NO_SOURCE_ASK_ID } from './engine/nosourceAsk.ts'
import { takePickedFile, LINK_PREFIX, FILE_PREFIX } from './components/AskPanel.tsx'
import { compactForPlan } from './engine/compact.ts'
import { courseConcepts } from './courseConcepts.ts'
import { debugOn, loadDemo, saveDemo } from './store.ts'
import {
  addEvidence, askPersist, engineReady, getResume, type Resume, putResume, courseIdOf, getCursor, dropPack, getPack, getProgress, listCourses, loadAllEvidence, listArchived, deleteCourse,
  migrateOnce, markTried, putCourse, putPack, putProgress, setCursor, touchCourse,
} from './db.ts'
import { ceilingOf, depthOf } from './engine/levels.ts'
import { DEFAULT_CONFIG, DEMO_CONFIG, unmetPrereqs as gate } from './engine/depth.ts'
import { setWriting, wasTried } from './engine/complete.ts'
const Overview = lazy(() => import('./components/Overview.tsx'))
import DiskNotice from './components/DiskNotice.tsx'
import SharedView, { GuestBar } from './components/SharedView.tsx'
const MixedReview = lazy(() => import('./components/MixedReview.tsx'))
import type { Missing, Reteach, Weak } from './api.ts'
import { getTeach, putTeach } from './db.ts'
import { markRenewFailed, rebuildLesson, renewFailedAt, staleLesson } from './rebuild.ts'
import ConceptCard from './components/ConceptCard.tsx'
const CourseView = lazy(() => import('./components/CourseView.tsx'))
import Home from './components/Home.tsx'
const Book = lazy(() => import('./components/Book.tsx'))
const DevLog = lazy(() => import('./components/DevLog.tsx'))
import QuickSwitch from './components/QuickSwitch.tsx'
import Contents from './components/Contents.tsx'
import { OnlineBadge, ServerBanner, UpdateNotice } from './components/NetStatus.tsx'
import Dock from './components/Dock.tsx'
import type { Recent } from './components/Dock.tsx'
const Settings = lazy(() => import('./components/Settings.tsx'))
import ArchiveDialog from './components/ArchiveDialog.tsx'
import Legal, { AgeGate } from './components/Legal.tsx'
const FieldView = lazy(() => import('./components/FieldView.tsx'))
import { HOSTED, apiHeaders } from './keys.ts'
import { setCrashView } from './crash.ts'
import NotFound from './components/NotFound.tsx'
import { pageNotFound, resolveView } from './route.ts'
import { notePatch, restoreFromDisk, startAutosave, syncOnStart } from './localdata.ts'
import { EXAM_DATE_ASK_ID } from './engine/intakeasks.ts'
import { parseDate } from './engine/intake.ts'
import { mergeGrounding, wantsBookAsk, bookAsk, BOOK_ASK_ID, groundedOf } from './engine/grounding.ts'
import type { ConceptPack as Pack, PartCite, Source } from './types.ts'
import { cardLoaded, newerRow, pendingAsksOf, pickResume, prepareResume } from './resume.ts'
import { replanCourse } from './replan.ts'
import { answersOf, mergeClarifications, toClarifications } from './engine/syllabusmap.ts'
import { stripMath } from './engine/latex.ts'
import { buildTaught } from './engine/taught.ts'
import { syncNow } from './clock.ts'
import { deleteCourseDocs } from './engine/docstore.ts'
import { normTitle, repairCourse } from '../server/outline.ts'

type View = { name: 'home' } | { name: 'mixed' } | { name: 'field'; field: string } | { name: 'course'; courseId: string } | { name: 'book'; courseId: string } | { name: 'card'; courseId: string; conceptId: string }

const loading = <p className="muted" role="status">Loading…</p>

export default function App() {
  const [status, setStatus] = useState<Status | null>(null)
  const [ready, setReady] = useState(false)
  const [courses, setCourses] = useState<Course[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [demo, setDemo] = useState(loadDemo())
  const [view, setView] = useState<View>({ name: 'home' })
  const [packs, setPacks] = useState<Record<string, ConceptPack>>({})
  const [initial, setInitial] = useState<Record<string, CardState | null>>({})
  const [cursor, setCur] = useState<{ courseId: string; conceptId: string } | null>(null)
  const [cursorState, setCursorState] = useState<CardState | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [loadErr, setLoadErr] = useState<Record<string, string>>({})
  const [showLog, setShowLog] = useState(location.hash === '#/log')
  const [showLegal, setShowLegal] = useState(location.hash === '#/privacy')
  const [showShared, setShowShared] = useState(location.hash === '#/shared')
  const [adult, setAdult] = useState(() => localStorage.getItem('learnos.age13') === '1')
  const [dbOk, setDbOk] = useState(true)
  const [lost, setLost] = useState(() => pageNotFound(location.pathname, location.hash))
  const coursesRef = useRef<Course[]>([])
  coursesRef.current = courses
  // The one way to change the course list: the ref moves first, so a following read in the same tick sees it.
  const commitCourses = (next: Course[] | ((cs: Course[]) => Course[])) => { coursesRef.current = typeof next === 'function' ? next(coursesRef.current) : next; setCourses(coursesRef.current) }
  const paneRef = useRef<HTMLElement>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [tabs, setTabs] = useState<Record<string, 'learn' | 'understand' | 'transfer' | 'apply'>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsSeen, setSettingsSeen] = useState(false) // Settings is loaded the first time it is opened, then kept
  useEffect(() => { if (settingsOpen) setSettingsSeen(true) }, [settingsOpen])
  const [recentOpen, setRecentOpen] = useState(false)
  const [name, setName] = useState(() => localStorage.getItem('learnos.name') ?? '')
  const [recent, setRecent] = useState<{ courseId: string; conceptId?: string; field?: string }[]>(() => { try { return JSON.parse(localStorage.getItem('learnos.recent') ?? '[]') } catch { return [] } })
  const hist = useRef<View[]>([])
  const prev = useRef<View>({ name: 'home' })
  const goingBack = useRef(false)
  const [canBack, setCanBack] = useState(false)
  useEffect(() => {
    localStorage.setItem('learnos.name', name)
  }, [name])
  useEffect(() => {
    // remember where we were (for Back) and where we have been (for Recents)
    if (goingBack.current) goingBack.current = false
    else if (JSON.stringify(prev.current) !== JSON.stringify(view)) { hist.current.push(prev.current); hist.current = hist.current.slice(-30) }
    prev.current = view
    setCanBack(hist.current.length > 0)
    if (view.name === 'home' || view.name === 'mixed') return
    const e = view.name === 'field' ? { courseId: '', field: view.field } : view.name === 'card' ? { courseId: view.courseId, conceptId: view.conceptId } : { courseId: view.courseId }
    setRecent((r) => {
      const next = [e, ...r.filter((x) => !(x.courseId === e.courseId && x.conceptId === e.conceptId && x.field === e.field))].slice(0, 8)
      localStorage.setItem('learnos.recent', JSON.stringify(next))
      return next
    })
  }, [view])
  useEffect(() => {
    // Save the exact view on every change, Home included: reload reopens here. Not before boot has restored the saved view, or it would overwrite it with Home.
    if (!ready) return
    const e: Omit<Resume, 'at'> = view.name === 'home' || view.name === 'mixed' ? { view: 'home' } : view.name === 'field' ? { field: view.field } : view.name === 'book' ? { view: 'book', courseId: view.courseId } : view.name === 'card' ? { courseId: view.courseId, conceptId: view.conceptId } : { courseId: view.courseId, ...(tabs[view.courseId] ? { tab: tabs[view.courseId] } : {}) }
    if (settingsOpen) e.settings = true
    try { localStorage.setItem('learnos.resume', JSON.stringify({ ...e, at: Date.now() })) } catch { /* ignore */ }
    putResume(e).then((rec) => notePatch({ resume: rec })).catch(() => {})
  }, [view, tabs, settingsOpen, ready])
  const [focus, setFocus] = useState(false) // full screen cannot survive a reload, so neither does focus
  useEffect(() => {
    paneRef.current?.scrollTo(0, 0)
  }, [view])
  useEffect(() => {
    localStorage.setItem('learnos.focus', focus ? '1' : '0')
  }, [focus])
  // Focus is real full screen (like F11). Browsers only allow it from a click, so it is entered by the button, never on reload.
  const toggleFocus = () => {
    const next = !focus
    setFocus(next)
    if (next) document.documentElement.requestFullscreen?.().catch(() => {}) // still a calm one-column page if the browser refuses
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement) setFocus(false) } // Esc or F11 leaves focus too
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true) }
      // Esc leaves focus, but an open dialog gets the key first
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { setFocus(false); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const inflight = useRef(new Set<string>())
  const mergeQ = useRef(new Map<string, Promise<unknown>>())
  const serial = (id: string, fn: () => Promise<void>) => { const run = (mergeQ.current.get(id) ?? Promise.resolve()).catch(() => {}).then(fn); mergeQ.current.set(id, run); return run.finally(() => { if (mergeQ.current.get(id) === run) mergeQ.current.delete(id) }) }
  const attempted = useRef(new Set<string>()) // next-topic first steps already prepared this session
  const retries = useRef(new Map<string, number>()) // failed writes per concept:step, capped at 2 a session
  const [steppedBack, setSteppedBack] = useState<{ conceptId: string; from: string; title: string } | null>(null) // sent to a prerequisite by the 3-strike breaker
  const unmetPrereqs = gate // fundamentals cannot be skipped: no way past the lock
  const timer = useRef<number | null>(null)
  const latest = useRef<{ id: string; s: CardState } | null>(null)

  const refreshStatus = useCallback(() => getStatus().then((s) => { try { localStorage.setItem('learnos.status', JSON.stringify(s)) } catch { /* ignore */ } setStatus(s) }).catch(() => {
    // Any failure (offline, server error, odd reply): keep the last good setup so saved lessons open instead of the setup screen. A failed reply is never saved.
    let last: Status | null = null
    try { last = JSON.parse(localStorage.getItem('learnos.status') ?? 'null') } catch { /* ignore */ }
    setStatus(last?.configured === true ? last : { configured: false, provider: null, model: null })
  }), [])
  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])
  useEffect(() => {
    const f = () => { setShowLog(location.hash === '#/log'); setShowLegal(location.hash === '#/privacy'); setShowShared(location.hash === '#/shared'); setLost(pageNotFound(location.pathname, location.hash)) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])

  // Boot: open the on-device database, migrate older data once, load everything.
  useEffect(() => {
    let stopSave = () => {}
    let gone = false
    ;(async () => {
      try {
        if (await restoreFromDisk()) return // a saved copy on this computer is being restored; the page reloads
        if (await syncOnStart()) return // the other device saved newer progress: it was taken or merged, and the page reloads at that position
        await migrateOnce()
        const [cs, ev, cur] = await Promise.all([listCourses(), loadAllEvidence(), getCursor(), engineReady()])
        commitCourses(cs)
        // Pick up where the learner left off: the most recent course, lesson or field.
        let local: Resume | undefined
        try { local = JSON.parse(localStorage.getItem('learnos.resume') ?? 'null') ?? undefined } catch { /* ignore */ }
        const r0 = pickResume(newerRow(await getResume(), local), recent) // the position saved in the database (it travels to the other device), else this browser's list
        if (r0 && location.hash !== '#/log' && location.hash !== '#/privacy') {
          const t = await prepareResume(r0, cs, getProgress) // a lesson's saved rung, guess and draft are loaded BEFORE its card is drawn
          if (t) { const ini = t.initial; if (ini) setInitial((m) => ({ ...m, [ini[0]]: ini[1] })); setView(t.view); if (r0.tab && t.view.name === 'course' && /^[a-z]+$/.test(r0.tab)) { const cid = t.view.courseId; setTabs((m) => ({ ...m, [cid]: r0.tab as 'learn' })) }; if (r0.settings) setSettingsOpen(true) }
          else setRecent((r) => { const next = r.slice(1); try { localStorage.setItem('learnos.recent', JSON.stringify(next)) } catch { /* ignore */ } return next }) // stale: drop it and stay on Home
        }
        listArchived().then(setArchived).catch(() => {})
        setEvidence(ev)
        setCur(cur)
        if (cur) setCursorState(await getProgress(cur.conceptId))
        askPersist()
        stopSave = startAutosave()
      } catch {
        setDbOk(false)
      }
      if (gone) stopSave()
      setReady(true)
    })()
    return () => { gone = true; stopSave() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flush = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    const l = latest.current
    if (l) {
      latest.current = null
      putProgress(l.id, l.s).then((rec) => notePatch({ progress: rec })).catch(() => {})
      notePatch({ progress: { conceptId: l.id, courseId: courseIdOf(l.id), state: l.s, updatedAt: syncNow() } as { conceptId: string } })
    }
  }, [])
  useEffect(() => {
    const f = () => flush()
    window.addEventListener('pagehide', f)
    document.addEventListener('visibilitychange', f)
    return () => {
      window.removeEventListener('pagehide', f)
      document.removeEventListener('visibilitychange', f)
    }
  }, [flush])

  const onProgress = useCallback(
    (conceptId: string, s: CardState) => {
      latest.current = { id: conceptId, s }
      setCursorState(s)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 350)
    },
    [flush],
  )

  const [archived, setArchived] = useState<Course[]>([])
  const findCourse = (id: string) => courses.find((c) => c.id === id)

  // Fetch (or extend) a concept's lesson and keep it on the device. Returns how many practice items were added.
  const ensure = useCallback(
    async (course: Course, c: OutlineConcept, rungs: number[], force = false, asked: string[] = [], itemCount?: number, weak?: Weak, reteach?: Reteach): Promise<number> => {
      const key = `${c.id}:${rungs.join(',')}`
      if (!force && inflight.current.has(key)) return 0
      inflight.current.add(key)
      setWriting(c.id, rungs, true)
      try {
        const idx = course.concepts.findIndex((x) => x.id === c.id)
        // More questions: send what the learner read on this rung, so new items are checked against it (no answers inside).
        const held = asked.length > 0 && !reteach && rungs.length === 1 ? await getPack(c.id) : null
        const read = held?.rungs.find((r) => r.rung === rungs[0])
        const taught = held && read ? buildTaught(read, held, weak?.wrong.map((w) => w.learnerAnswer).filter(Boolean)) : undefined
        // Teach-before-ask: the server drops questions that use a later concept's term, or one an earlier concept did not teach (it never sends these lists to the model).
        const later = course.concepts.slice(idx + 1).flatMap((x) => [x.title, x.term ?? '']).filter(Boolean)
        const earlierTerms = (await Promise.all(course.concepts.slice(0, idx).map((x) => getPack(x.id).catch(() => null)))).flatMap((pk) => (pk?.rungs ?? []).flatMap((r) => (r.terms ?? []).map((t) => t.term))).slice(0, 40)
        const outcomes = (course.syllabus?.outcomes ?? []).filter((o) => c.outcomes?.includes(o.id)).map((o) => o.text)
        const answers = answersOf(course.clarifications)
        const fresh = await getConcept(course.intent, course.title, c, course.concepts.slice(0, idx), rungs, asked, itemCount, weak, await loadProfile(c.id), depthOf(course), reteach, taught, { later, earlierTerms, outcomes, answers })
        if (fresh.asks?.length) { // the lesson is here anyway; its questions wait in "Check these" and survive a reload
          const cur = coursesRef.current.find((x) => x.id === course.id)
          const known = new Set([...(cur?.pendingAsks ?? []).map((a) => a.id + (a.conceptId ?? '')), ...(cur?.clarifications ?? []).map((x) => x.askId + (x.conceptId ?? ''))])
          const add = fresh.asks.filter((a) => !known.has(a.id + (a.conceptId ?? '')))
          if (cur && add.length) { const nx: Course = { ...cur, pendingAsks: [...(cur.pendingAsks ?? []), ...add].slice(0, 9) }; commitCourses((cs) => cs.map((x) => (x.id === nx.id ? nx : x))); await putCourse(nx).catch(() => {}) }
        }
        delete fresh.asks
        const wanted = fresh.rungs.filter((r) => rungs.includes(r.rung))
        const added = wanted.reduce((n, r) => n + r.items.length, 0)
        await serial(c.id, async () => { // read-merge-write per concept in turn, so two lessons finishing together never overwrite each other
          const old = (await getPack(c.id)) ?? null
          let merged: ConceptPack
          if (!old) merged = { ...fresh, rungs: wanted }
          else {
            const by = new Map(old.rungs.map((r) => [r.rung, r]))
            for (const r of wanted) {
              const have = by.get(r.rung)
              by.set(r.rung, have ? { ...have, items: [...have.items, ...r.items] } : r)
            }
            merged = { ...old, rungs: [...by.values()].sort((a, b) => a.rung - b.rung), buildsOn: [...new Set([...(old.buildsOn ?? []), ...(fresh.buildsOn ?? [])])].slice(0, 3), ...(old.assumptions || fresh.assumptions ? { assumptions: old.assumptions ?? fresh.assumptions } : {}), ...(fresh.grounded ? { ...mergeGrounding(old, fresh, wanted.map((r) => r.rung)), grounded: old.grounded ?? fresh.grounded } : {}) }
            if (merged.grounded) merged.grounded = groundedOf(merged)
          }
          await putPack(merged).catch(() => {})
          setPacks((prev) => ({ ...prev, [c.id]: merged }))
        })
        await markTried(c.id, rungs) // asked once: a step the writer left out is not asked for again
        setLoadErr((e) => {
          const { [c.id]: _g, ...rest } = e
          return rest
        })
        return added
      } catch (e: any) {
        if (rungs.includes(0) && !force) setLoadErr((prev) => ({ ...prev, [c.id]: e.message }))
        throw e
      } finally {
        setWriting(c.id, rungs, false)
        inflight.current.delete(key)
      }
    },
    [],
  )

  // The background source match finished for a lesson: keep it, and (in code, once per course) ask for a course book when few parts could be matched.
  const saveGrounding = useCallback(async (course: Course, conceptId: string, got: { cites: PartCite[]; sources: Source[] } | null) => {
    await serial(conceptId, async () => {
      const old = await getPack(conceptId)
      if (!old) return
      const merged: Pack = { ...old, ...(got ? { cites: got.cites, sources: got.sources } : {}), matchedAt: Date.now() }
      if (merged.grounded) merged.grounded = groundedOf(merged)
      await putPack(merged).catch(() => {})
      setPacks((prev) => ({ ...prev, [conceptId]: merged }))
      const cur = coursesRef.current.find((x) => x.id === course.id)
      if (cur && wantsBookAsk(merged) && ![...(cur.pendingAsks ?? []), ...(cur.clarifications ?? []).map((x) => ({ id: x.askId }))].some((a) => a.id === BOOK_ASK_ID)) {
        const nx: Course = { ...cur, pendingAsks: [...(cur.pendingAsks ?? []), bookAsk(conceptId)].slice(0, 9) }
        commitCourses((cs) => cs.map((x) => (x.id === nx.id ? nx : x))); await putCourse(nx).catch(() => {})
      }
    })
  }, [])

  // Answers to "Check these": stored on the course, then the step is run again with them (the plan for outline questions, the lesson for lesson questions).
  async function answerAsks(c0: Course, asks: Ask[], answers: Record<string, string>) {
    const c = coursesRef.current.find((x) => x.id === c0.id) ?? c0
    const cl = toClarifications(asks, answers)
    let next: Course = { ...c, clarifications: mergeClarifications(c.clarifications, cl), pendingAsks: (c.pendingAsks ?? []).filter((a) => !asks.some((x) => x.id === a.id && (x.conceptId ?? '') === (a.conceptId ?? ''))) }
    if (!next.pendingAsks?.length) delete next.pendingAsks
    const put = async (n: Course) => { commitCourses((cs) => cs.map((x) => (x.id === n.id ? n : x))); await putCourse(n).catch(() => setDbOk(false)) }
    // "I will paste a link" / "I will upload a file": the source is added to the course first (an error leaves the question open); "Continue without" rebuilds nothing.
    const ns = answers[NO_SOURCE_ASK_ID] ?? ''
    let gotSource = false
    if (asks.some((a) => a.id === NO_SOURCE_ASK_ID)) {
      if (ns.startsWith(LINK_PREFIX)) {
        const url = ns.slice(LINK_PREFIX.length).trim()
        const page = await readUrl(url).catch(() => { throw new Error('That link could not be read. Check it, or upload a file instead.') })
        if (page.blocked) throw new Error('That site does not allow reading. Upload a file instead.')
        const b = { title: (page.title || page.host || url).slice(0, 120), url: url.slice(0, 2000) }
        const basis = [...(next.basis ?? []).filter((x) => x.url !== b.url), b].slice(-10)
        const syllabus = next.syllabus ? { ...next.syllabus, sources: [...next.syllabus.sources.filter((x) => x.url !== b.url), { url: b.url, confirmed: true }].slice(-10) } : undefined
        next = { ...next, basis, ...(syllabus ? { syllabus } : {}) }
        gotSource = true
      } else if (ns.startsWith(FILE_PREFIX)) {
        const f = takePickedFile(NO_SOURCE_ASK_ID)
        if (!f) throw new Error('Choose the file again.')
        const r = await compactForPlan([f], { courseId: next.id }).catch(() => null)
        if (!r || !r.text) throw new Error('No text was found in that file. Try another file or a link.')
        gotSource = true
      }
    }
    await put(next)
    const dateAns = answers[EXAM_DATE_ASK_ID] && parseDate(answers[EXAM_DATE_ASK_ID]) // an unparseable answer stays as text only
    if (dateAns) { next = { ...next, examDate: dateAns }; await put(next) }
    if (asks.some((a) => a.step !== 'lesson' && a.id !== EXAM_DATE_ASK_ID)) {
      const r = await replanCourse(next, evidence, next.query)
      if ('error' in r) throw new Error(r.error)
      if ('course' in r) { next = r.course; await put(next) }
    }
    for (const id of new Set(asks.filter((a) => a.step === 'lesson' && a.conceptId && (a.id !== NO_SOURCE_ASK_ID || gotSource)).map((a) => a.conceptId!))) {
      const k = next.concepts.find((x) => x.id === id)
      if (k) await renewConcept(next, k).catch(() => {})
    }
  }
  const changeAssumption = (c: Course, cl: Clarification, answer: string) =>
    answerAsks(c, [{ id: cl.askId, ask: cl.ask, why: '', freeText: true, step: cl.step, source: 'model', blocking: false, ...(cl.conceptId ? { conceptId: cl.conceptId } : {}) }], { [cl.askId]: answer }).catch(() => {})

  // One lesson rebuilt in place (used by the card and by Rebuild this course); the old lesson comes back if the rewrite fails.
  const renewConcept = (course: Course, k: OutlineConcept) => {
    const id = k.id
    return (async () => rebuildLesson({
      id, evidence, getTeach, putTeach,
      old: packs[id] ?? (await getPack(id)) ?? null,
      drop: async () => { await dropPack(id); setPacks((m) => { const { [id]: _x, ...rest } = m; return rest }) },
      write: (rungs, reteach) => ensure(course, k, rungs, true, [], undefined, undefined, reteach),
      restore: async (o) => { await putPack(o).catch(() => {}); setPacks((m) => ({ ...m, [id]: o })) }, // nothing is lost when the rewrite fails
      read: () => getPack(id),
    }))()
  }

  const navSeq = useRef(0)
  async function openConcept(courseId: string, conceptId: string, back?: { id: string; title: string }) {
    flush()
    navSeq.current++
    const course = findCourse(courseId)
    const concept = course?.concepts.find((k) => k.id === conceptId)
    if (!course || !concept) return
    setSteppedBack(back ? { conceptId, from: back.id, title: back.title } : null)
    if (unmetPrereqs(evidence, course, conceptId, demo ? DEMO_CONFIG : DEFAULT_CONFIG).length > 0) { setView({ name: 'card', courseId, conceptId }); return } // locked: show the overview, write no lesson
    const seq = ++navSeq.current
    const prog = await getProgress(conceptId)
    if (seq !== navSeq.current) return // the learner went somewhere else meanwhile
    setInitial((m) => ({ ...m, [conceptId]: prog }))
    setView({ name: 'card', courseId, conceptId })
    setCur({ courseId, conceptId })
    setCursorState(prog)
    setCursor(courseId, conceptId).catch(() => {})
    touchCourse(courseId, conceptId).catch(() => {})
    commitCourses((cs) => cs.map((c) => (c.id === courseId ? { ...c, lastActiveAt: Date.now(), lastConceptId: conceptId } : c)))
    const stored = packs[conceptId] ?? (await getPack(conceptId))
    if (stored) {
      setPacks((p) => ({ ...p, [conceptId]: stored }))
      if (staleLesson(course, concept, stored, await renewFailedAt(conceptId))) { // written before the re-plan: rewrite it now; renewConcept puts the old lesson back if that fails
        setLoadingId(conceptId)
        try { await renewConcept(course, concept) } catch { if (course.rebuiltAt) void markRenewFailed(conceptId, course.rebuiltAt) /* the old lesson is back on screen; not retried on every open */ } finally { setLoadingId(null) }
      }
      return
    }
    setLoadingId(conceptId)
    try {
      await ensure(course, concept, [0])
    } catch {
      /* shown through loadErr */
    } finally {
      setLoadingId(null)
    }
  }

  // The overview's "From earlier" buttons ask to open a concept of another course.
  useEffect(() => {
    const f = (e: Event) => { const d = (e as CustomEvent).detail; if (d && typeof d.courseId === 'string' && typeof d.conceptId === 'string') void openConcept(d.courseId, d.conceptId) }
    window.addEventListener(OPEN_CONCEPT_EVENT, f)
    return () => window.removeEventListener(OPEN_CONCEPT_EVENT, f)
  })

  // A test-out can unlock the open concept while its overview is on screen: load the lesson then.
  useEffect(() => {
    if (view.name !== 'card') return
    const c = findCourse(view.courseId)
    if (!c || packs[view.conceptId] || loadErr[view.conceptId] || loadingId === view.conceptId || unmetPrereqs(evidence, c, view.conceptId, demo ? DEMO_CONFIG : DEFAULT_CONFIG).length > 0) return
    openConcept(view.courseId, view.conceptId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evidence, view])

  // Background: deeper levels up to the stage ceiling, then the next concept's first level.
  useEffect(() => {
    if (view.name !== 'card') return
    const course = findCourse(view.courseId)
    const pack = packs[view.conceptId]
    if (!course || !pack) return
    const c = course.concepts.find((x) => x.id === view.conceptId)
    if (!c) return
    if (unmetPrereqs(evidence, course, c.id, demo ? DEMO_CONFIG : DEFAULT_CONFIG).length > 0) return // no paid writing for a concept that cannot be opened
    const have = new Set(pack.rungs.map((r) => r.rung))
    const want = Array.from({ length: ceilingOf(course) }, (_, i) => i + 1).filter((r) => !have.has(r) && !wasTried(c.id, r) && (retries.current.get(`${c.id}:${r}`) ?? 0) < 2).slice(0, 2)
    if (want.length) ensure(course, c, want).catch(() => want.forEach((r) => retries.current.set(`${c.id}:${r}`, (retries.current.get(`${c.id}:${r}`) ?? 0) + 1)))
    const i = course.concepts.findIndex((x) => x.id === view.conceptId)
    const nx = course.concepts[i + 1]
    if (nx && !attempted.current.has(`${nx.id}:0`) && unmetPrereqs(evidence, course, nx.id, demo ? DEMO_CONFIG : DEFAULT_CONFIG).length === 0) {
      attempted.current.add(`${nx.id}:0`)
      getPack(nx.id).then((p) => {
        if (!p) ensure(course, nx, [0]).catch(() => {})
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, packs, courses])

  async function newCourse(query: string, o: Outline, depth?: Depth, extra?: { clarifications?: Clarification[] }) {
    const id = courseIdOf(o.concepts[0].id)
    const course: Course = {
      id,
      subject: o.intent.subject || 'General',
      ...(o.intent.field ? { field: courses.map(fieldOf).find((f) => f.toLowerCase() === o.intent.field!.toLowerCase()) ?? o.intent.field } : {}),
      query,
      title: o.title,
      intent: o.intent,
      concepts: o.concepts,
      ...(o.basis?.length ? { basis: o.basis } : {}),
      ...(o.syllabus ? { syllabus: o.syllabus } : {}),
      ...(o.syllabus && o.examDate ? { examDate: o.examDate } : {}),
      ...(extra?.clarifications?.length ? { clarifications: extra.clarifications } : {}),
      ...(o.asks?.length ? { pendingAsks: o.asks.slice(0, 3).map((a) => ({ ...a, blocking: false })) } : {}),
      ...(depth ? { depth } : {}),
      plannedDepth: depth ?? depthOf({ intent: o.intent }),
      addedFromClass: {},
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    }
    commitCourses((cs) => [course, ...cs]) // in the ref before anything is awaited
    await putCourse(course).catch(() => setDbOk(false))
    setView({ name: 'course', courseId: id })
  }

  async function addMany(c0: Course, titles: string[]) {
    const course = coursesRef.current.find((x) => x.id === c0.id) ?? c0 // the latest copy
    const stamp = Date.now().toString(36)
    const day = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    const fresh: OutlineConcept[] = titles.filter((t, i) => !sameTitle(course, t) && titles.findIndex((u) => sameKey(u) === sameKey(t)) === i).slice(0, 60).map((t, i) => ({ id: `${course.id}.t${stamp}${i}`, title: t.slice(0, 120), oneLine: 'Added by you', prereqs: ((prev) => (prev ? [prev] : []))(i ? `${course.id}.t${stamp}${i - 1}` : course.concepts[course.concepts.length - 1]?.id) }))
    const updated: Course = { ...course, concepts: [...course.concepts, ...fresh], addedFromClass: { ...course.addedFromClass, ...Object.fromEntries(fresh.map((c) => [c.id, day])) }, lastActiveAt: Date.now() }
    coursesRef.current = coursesRef.current.map((c) => (c.id === course.id ? updated : c))
    commitCourses(coursesRef.current)
    await putCourse(updated).catch(() => setDbOk(false))
  }
  const sameKey = (t: string) => normTitle(t) || t.trim().toLowerCase() // plural-insensitive: "Derivative" is "Derivatives"
  const sameTitle = (course: Course, title: string) => course.concepts.find((k) => sameKey(k.title) === sameKey(title))
  async function addToCourse(c0: Course, title: string) {
    const course = coursesRef.current.find((x) => x.id === c0.id) ?? c0 // the latest copy: another add or a compare may have changed it meanwhile
    const dup = sameTitle(course, title)
    if (dup) return openConcept(course.id, dup.id) // already in the course: go through its lock, never a fresh unlocked copy
    const id = `${course.id}.t${Date.now().toString(36)}`
    const concept: OutlineConcept = { id, title: title.slice(0, 120), oneLine: 'Added by you', prereqs: course.concepts.length ? [course.concepts[course.concepts.length - 1].id] : [] } // always behind the one before it
    const updated: Course = {
      ...course,
      concepts: [...course.concepts, concept],
      addedFromClass: { ...course.addedFromClass, [id]: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) },
      lastActiveAt: Date.now(),
    }
    coursesRef.current = coursesRef.current.map((c) => (c.id === course.id ? updated : c)) // visible to the next add before the next render
    commitCourses(coursesRef.current)
    await putCourse(updated).catch(() => setDbOk(false))
    // open it straight away: the first level is generated while the learner reads the heading
    setInitial((m) => ({ ...m, [id]: null }))
    setView({ name: 'card', courseId: course.id, conceptId: id })
    setLoadingId(id)
    try {
      await ensure(updated, concept, [0])
    } catch {
      /* shown through loadErr */
    } finally {
      setLoadingId(null)
    }
  }

  const deepen = async (c0: Course) => {
    const depth = depthOf(c0)
    const more = await extendOutline(c0, depth)
    const c = coursesRef.current.find((x) => x.id === c0.id) ?? c0 // the latest copy: a compare may have added topics meanwhile
    const next: Course = { ...c, concepts: ((all: OutlineConcept[]) => { more.forEach((m) => { const ok = m.prereqs.filter((p) => all.some((k) => k.id === p)); all.push({ ...m, prereqs: ok.length || !all.length ? ok : [all[all.length - 1].id] }) }); return all })([...c.concepts]), plannedDepth: depth }
    coursesRef.current = coursesRef.current.map((x) => (x.id === c.id ? next : x))
    commitCourses(coursesRef.current)
    await putCourse(next).catch(() => setDbOk(false))
    return more.length
  }
  // Only from Rebuild this course: saved plans are never changed on load.
  const repairPlan = async (c0: Course, keep: Set<string>) => {
    const c = coursesRef.current.find((x) => x.id === c0.id) ?? c0
    const concepts = repairCourse(c.concepts, c.title, keep)
    const stages = buildStages(concepts) // Rebuild course is the only place stages are stored
    if (JSON.stringify(concepts) === JSON.stringify(c.concepts) && JSON.stringify(stages) === JSON.stringify(c.stages)) return
    const next: Course = { ...c, concepts, stages }
    coursesRef.current = coursesRef.current.map((x) => (x.id === c.id ? next : x))
    commitCourses(coursesRef.current)
    await putCourse(next).catch(() => setDbOk(false))
  }
  const addMissing = async (c0: Course, picks: Missing[]) => {
    const c = coursesRef.current.find((x) => x.id === c0.id) ?? c0
    const stamp = Date.now().toString(36)
    const concepts = [...c.concepts]
    const added = new Set<string>()
    picks.forEach((m, i) => {
      const at = concepts.findIndex((k) => k.id === m.afterId)
      let pos = (at < 0 ? concepts.length - 1 : at) + 1
      while (pos < concepts.length && added.has(concepts[pos].id)) pos++ // keep several picks after the same concept in order
      const id = `${c.id}.m${stamp}${i}`
      added.add(id)
      concepts.splice(pos, 0, { id, title: m.title, oneLine: m.oneLine || 'Added from another course', ...(m.term ? { term: m.term } : {}), prereqs: ((ok) => (ok.length || pos <= 0 ? ok : [concepts[pos - 1].id]))(m.prereqs.filter((p) => concepts.findIndex((k) => k.id === p) >= 0 && concepts.findIndex((k) => k.id === p) < pos)) })
    })
    const next: Course = { ...c, concepts, lastActiveAt: Date.now() }
    coursesRef.current = coursesRef.current.map((x) => (x.id === c.id ? next : x))
    commitCourses(coursesRef.current)
    await putCourse(next).catch(() => setDbOk(false))
  }
  const setDepth = async (c: Course, depth: Depth) => {
    const next = { ...c, depth }
    commitCourses((cs) => cs.map((x) => (x.id === c.id ? next : x)))
    await putCourse(next).catch(() => setDbOk(false))
  }
  const setExam = async (c: Course, date: string | null) => {
    const { examDate: _x, ...rest } = c
    const next: Course = date ? { ...rest, examDate: date } : rest
    commitCourses((cs) => cs.map((x) => (x.id === c.id ? next : x)))
    await putCourse(next).catch(() => setDbOk(false))
  }
  const rename = async (field: string, to: string) => {
    if (courses.some((c) => fieldOf(c).toLowerCase() === to.toLowerCase() && fieldOf(c) !== field) && !confirm(`There is already a shelf called “${to}”. Put these courses on it?`)) return
    const next = courses.map((c) => (fieldOf(c) === field ? { ...c, field: to } : c))
    commitCourses(next)
    await Promise.all(next.filter((c) => fieldOf(c) === to).map((c) => putCourse(c))).catch(() => setDbOk(false))
  }
  const archive = async (id: string) => {
    commitCourses((cs) => cs.filter((c) => c.id !== id))
    const c = findCourse(id)
    if (c) {
      const a = { ...c, archived: true, archivedAt: Date.now() } as Course
      setArchived((x) => [a, ...x])
      await putCourse(a).catch(() => {})
    }
  }
  const restore = async (id: string) => {
    const c = archived.find((x) => x.id === id)
    if (!c) return
    const { archivedAt: _a, ...rest } = c as Course & { archivedAt?: number }
    const back = { ...rest, archived: false } as Course
    setArchived((x) => x.filter((y) => y.id !== id))
    commitCourses((cs) => [back, ...cs])
    await putCourse(back).catch(() => {})
  }
  const removeForever = async (id: string) => {
    await deleteCourse(id).catch(() => setDbOk(false))
    void deleteCourseDocs(id).catch(() => {}) // uploaded files read for this course (local only)
    setArchived((x) => x.filter((y) => y.id !== id))
    commitCourses((cs) => cs.filter((y) => y.id !== id))
    setEvidence((ev) => ev.filter((e) => courseIdOf(e.conceptId) !== id))
    setRecent((r) => r.filter((e) => e.courseId !== id))
    if (cursor?.courseId === id) { setCur(null); setCursorState(null) }
    setView({ name: 'home' })
  }
  // Questions for a test-out: the saved first level of that concept, written now if it was never opened.
  const loadRung0 = async (c: Course, id: string) => {
    const k = c.concepts.find((x) => x.id === id)
    if (!k) return []
    let pack: ConceptPack | null | undefined = packs[id] ?? (await getPack(id))
    if (!pack) { await ensure(c, k, [0]); pack = await getPack(id) }
    return pack?.rungs.find((r) => r.rung === 0)?.items ?? []
  }
  const onEvidence = (e: Evidence) => {
    setEvidence((p) => [...p, e])
    addEvidence(e).catch(() => setDbOk(false))
  }

  useEffect(() => {
    const c = 'courseId' in view ? courses.find((x) => x.id === view.courseId) : undefined
    const k = view.name === 'card' ? c?.concepts.find((x) => x.id === view.conceptId) : undefined
    const t = lost || ('courseId' in view && !c) ? 'Page not found' : settingsOpen ? 'Settings' : k ? k.title : view.name === 'field' ? view.field : view.name === 'book' ? `My book, ${c?.title}` : c ? c.title : ''
    document.title = t ? `${stripMath(t)} - learnos` : 'learnos'
  }, [view, courses, lost, settingsOpen])
  if (showLog && debugOn()) return <Suspense fallback={loading}><DevLog /></Suspense>
  if (showLegal) return <Legal />
  if (showShared) return <SharedView />
  if (lost) return <div className="shell"><main className="wrap"><NotFound onHome={() => { history.replaceState(null, '', '/'); setLost(false) }} /></main></div>
  if (!adult) return <AgeGate onYes={() => { localStorage.setItem('learnos.age13', '1'); setAdult(true) }} />
  if (!status || !ready) return <div className="shell"><p className="muted" role="status">Starting…</p></div>

  const course = 'courseId' in view ? findCourse(view.courseId) : undefined
  const cfgNow = demo ? DEMO_CONFIG : DEFAULT_CONFIG
  const lockedIds = new Set((course?.concepts ?? []).filter((k) => unmetPrereqs(evidence, course!, k.id, cfgNow).length > 0).map((k) => k.id))
  const lockedNow = view.name === 'card' && course ? unmetPrereqs(evidence, course, view.conceptId, cfgNow) : []
  const cardConcept = view.name === 'card' && course ? course.concepts.find((k) => k.id === view.conceptId) : undefined

  setCrashView(view.name) // for the crash screen's bug report
  const gone = view.name === 'mixed' ? { ok: true as const } : resolveView(view, courses)
  const go = (v: View) => { flush(); setView(v) }
  const back = () => {
    // skip places that no longer exist (a hidden course)
    let v = hist.current.pop()
    while (v && (('courseId' in v && !findCourse(v.courseId)) || JSON.stringify(v) === JSON.stringify(prev.current))) v = hist.current.pop()
    if (!v) return setCanBack(false)
    goingBack.current = true
    flush()
    if (v.name === 'card') openConcept(v.courseId, v.conceptId) // loads the lesson if it was locked when we left
    else setView(v)
  }
  const recents: Recent[] = recent.flatMap((r): Recent[] => {
    if (r.field) return courses.some((c) => fieldOf(c) === r.field) ? [{ key: `f:${r.field}`, label: r.field, sub: 'Field', go: () => go({ name: 'field', field: r.field! }) }] : []
    const c = findCourse(r.courseId)
    if (!c) return []
    const k = r.conceptId ? c.concepts.find((x) => x.id === r.conceptId) : undefined
    if (r.conceptId && !k) return []
    return [{ key: `${r.courseId}/${r.conceptId ?? ''}`, label: k ? k.title : c.title, sub: k ? c.title : 'Course', go: () => (k ? openConcept(c.id, k.id) : go({ name: 'course', courseId: c.id })) }]
  })
  return (
    <div className={`shell desk ${focus ? 'focus' : ''}`}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); paneRef.current?.focus() }}>Skip to content</a>
      <header className="top">
        <div className="topl">
          <button className="brand" onClick={() => go({ name: 'home' })}>learnos</button>
          <OnlineBadge />
        </div>
        <nav aria-label="App">
          <button onClick={() => setSearchOpen(true)} aria-keyshortcuts="Control+K Meta+K">Search <kbd>Ctrl K</kbd></button>
          <button onClick={() => setArchiveOpen(true)}>Archive{archived.length > 0 ? ` (${archived.length})` : ''}</button>
          <button aria-pressed={focus} onClick={toggleFocus} title="Full screen, one column, no reminders. Esc to leave.">{focus ? 'Leave focus' : 'Focus'}</button>
        </nav>
      </header>

      <main className="pane" id="main" tabIndex={-1} ref={paneRef}>
      <UpdateNotice />
      <ServerBanner />
      <DiskNotice />
      <GuestBar />
      {!dbOk && <p className="notice" role="status">Saving is off in this browser, so progress lasts only for this visit.</p>}
      {!status.configured && <Setup onDone={refreshStatus} />}

      {status.configured && view.name === 'home' && (
        <Home
          courses={courses}
          evidence={evidence}
          onEvidence={onEvidence}
          demo={demo}
          cursor={cursor}
          cursorState={cursorState}
          onContinue={() => cursor && openConcept(cursor.courseId, cursor.conceptId)}
          name={name}
          onOpenField={(f) => go({ name: 'field', field: f })}
          onMixed={() => go({ name: 'mixed' })}
          onOpenCourse={(id) => go({ name: 'course', courseId: id })}
          onOpenConcept={openConcept}
          onNewCourse={newCourse}
          onAddToCourse={addToCourse}
          onRename={rename}
          onArchive={archive}
          archived={archived}
          onRestore={restore}
          onDelete={removeForever}
        />
      )}

      {status.configured && view.name === 'mixed' && (
        <Suspense fallback={loading}><MixedReview courses={courses} evidence={evidence} demo={demo} onEvidence={onEvidence} onHome={() => go({ name: 'home' })} /></Suspense>
      )}

      {status.configured && !gone.ok && <NotFound gone courseId={gone.courseId} onHome={() => go({ name: 'home' })} onCourse={(id) => go({ name: 'course', courseId: id })} />}

      {status.configured && gone.ok && view.name === 'field' && (
        <div className="wrap">
          <Suspense fallback={loading}><FieldView field={view.field} courses={courses.filter((c) => fieldOf(c) === view.field)} evidence={evidence} demo={demo} onOpenCourse={(id) => go({ name: 'course', courseId: id })} /></Suspense>
        </div>
      )}

      {status.configured && 'courseId' in view && course && (
        <div className="wrap docs">
          <Contents course={course} evidence={evidence} demo={demo} current={view.name === 'card' ? view.conceptId : undefined} book={view.name === 'book'} locked={lockedIds}
            onChangeAssumption={(cl, ans) => void changeAssumption(course, cl, ans)}
            onOpen={(cid) => openConcept(course.id, cid)} onCourse={() => go({ name: 'course', courseId: course.id })} onBook={() => go({ name: 'book', courseId: course.id })} />
          <div className="doc">
      {status.configured && view.name === 'course' && course && (
        <Suspense fallback={loading}><CourseView
          key={course.id}
          tab={tabs[course.id] ?? 'learn'}
          onTab={(t) => setTabs((m) => ({ ...m, [course.id]: t }))}
          course={course}
          courses={courses}
          evidence={evidence}
          demo={demo}
          onOpen={(cid) => openConcept(course.id, cid)}
          onNewCourse={newCourse}
          onAddToCourse={addToCourse}
          onAddMany={addMany}
          onAnswerAsks={(asks, ans) => answerAsks(course, asks, ans)}
          onChangeAssumption={(cl, ans) => void changeAssumption(course, cl, ans)}
          onDepth={(d) => setDepth(course, d)}
          onExam={(d) => setExam(course, d)}
          onDeepen={() => deepen(course)}
          onAddMissing={(picks) => addMissing(course, picks)}
          onBook={() => setView({ name: 'book', courseId: course.id })}
          onArchive={async () => { await archive(course.id); setView({ name: 'home' }) }}
          onDelete={() => removeForever(course.id)}
          onRepairOutline={(keep) => repairPlan(course, keep)}
          onRebuildConcept={(id) => renewConcept(course, course.concepts.find((k) => k.id === id)!)}
          onCourseChanged={(next) => { commitCourses((cs) => cs.map((x) => (x.id === next.id ? next : x))) }}
          placement={{ loadItems: (id) => loadRung0(course, id), onEvidence }}
        /></Suspense>
      )}

      {status.configured && view.name === 'book' && course && (
        <Suspense fallback={loading}><Book course={course} evidence={evidence} demo={demo} onBack={() => setView({ name: 'course', courseId: course.id })} onOpen={(cid) => openConcept(course.id, cid)} /></Suspense>
      )}

      {status.configured && view.name === 'card' && course && cardConcept && (
        <>
          {lockedNow.length > 0 ? (
            <Suspense fallback={loading}><Overview course={course} conceptId={cardConcept.id} unmet={lockedNow} evidence={evidence} onEvidence={onEvidence} canTest={(id) => !lockedIds.has(id)} loadItems={(id) => loadRung0(course, id)} onGo={(id) => openConcept(course.id, id)} onCourse={() => go({ name: 'course', courseId: course.id })} /></Suspense>
          ) : !cardLoaded(initial, cardConcept.id) ? loading : (
          <ConceptCard
            key={cardConcept.id}
            intent={course.intent}
            conceptId={cardConcept.id}
            conceptTitle={cardConcept.title}
            pack={packs[cardConcept.id] ?? null}
            loading={loadingId === cardConcept.id}
            loadError={loadErr[cardConcept.id] ?? null}
            evidence={evidence}
            demo={demo}
            initial={initial[cardConcept.id] ?? null}
            fromClass={course.addedFromClass[cardConcept.id]}
            sourceTerm={cardConcept.term}
            basis={course.basis}
            step={cardConcept.extra ? undefined : { n: courseConcepts(course).findIndex((k) => k.id === cardConcept.id) + 1, of: courseConcepts(course).length }}
            ceiling={ceilingOf(course)}
            depth={depthOf(course)}
            oneLine={cardConcept.oneLine}
            courseConcepts={course.concepts}
            prereqs={cardConcept.prereqs.map((id) => ({ id, title: course.concepts.find((k) => k.id === id)?.title ?? '' })).filter((x) => x.title)}
            onGoTo={(cid, back) => openConcept(course.id, cid, back)}
            cameFrom={steppedBack?.conceptId === cardConcept.id ? { id: steppedBack.from, title: steppedBack.title } : undefined}
            onEvidence={onEvidence}
            onProgress={(s) => onProgress(cardConcept.id, s)}
            onMore={(rung, asked, count, weak) => ensure(course, cardConcept, [rung], true, asked, count, weak)}
            asks={pendingAsksOf(course, cardConcept.id)}
            assumed={(course.clarifications ?? []).filter((x) => x.assumed && x.step === 'lesson' && x.conceptId === cardConcept.id)}
            onAnswerAsks={(asks, ans) => answerAsks(course, asks, ans)}
            onGrounding={(got) => void saveGrounding(course, cardConcept.id, got)}
            onChangeAssumption={(cl, ans) => void changeAssumption(course, cl, ans)}
            onRetry={() => openConcept(course.id, cardConcept.id)}
            {...((nx) => (nx ? { onNext: () => openConcept(course.id, nx.id), nextTitle: nx.title } : {}))(course.concepts[course.concepts.findIndex((k) => k.id === cardConcept.id) + 1])}
            onRenew={() => renewConcept(course, cardConcept)}
            onHome={() => { flush(); setView({ name: 'home' }) }}
            onCourse={() => { flush(); setView({ name: 'course', courseId: course.id }) }}
          />
          )}
        </>
      )}
          </div>
        </div>
      )}
      </main>

      {status.configured && (
        <Dock canBack={canBack} onBack={back} onHome={() => go({ name: 'home' })} recents={recents} open={recentOpen} onOpen={() => setRecentOpen(true)} onClose={() => setRecentOpen(false)} onSettings={() => setSettingsOpen(true)} />
      )}
      {settingsSeen && <Suspense fallback={null}><Settings open={settingsOpen} onClose={() => setSettingsOpen(false)} demo={demo} onDemo={(v) => { setDemo(v); saveDemo(v) }} name={name} onName={setName} onKeysChanged={refreshStatus}
        aiLine={status.configured ? `AI: ${status.provider}${status.models && status.models.length > 1 ? `, ${status.models.length} models with fallback` : status.model ? `, ${status.model}` : ''}.` : 'No key yet.'} /></Suspense>}
      <ArchiveDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} archived={archived} onRestore={restore} onDelete={removeForever} />
      <QuickSwitch courses={courses} open={searchOpen} onClose={() => setSearchOpen(false)} onCourse={(id) => go({ name: 'course', courseId: id })} onConcept={(cid, kid) => { openConcept(cid, kid) }} />
    </div>
  )
}

function Setup({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState('')
  const [prov, setProv] = useState<'gemini' | 'openrouter'>('gemini')
  const [model, setModel] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [test, setTest] = useState('')
  const runTest = async () => {
    setTest('Testing…')
    try {
      const j = await (HOSTED ? fetch('/api/keytest', { method: 'POST', headers: { 'content-type': 'application/json', ...apiHeaders() }, body: JSON.stringify({ provider: prov }) }) : fetch('/api/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'test', provider: prov }) })).then((r) => r.json())
      setTest(j.ok ? `The key works (${(j.ms / 1000).toFixed(1)} s).` : j.error ?? 'The key did not work.')
    } catch { setTest('Could not reach the app server.') }
  }
  if (saved) return (
    <div className="panel narrow">
      <h1 className="h2">Key saved</h1>
      <p>{HOSTED ? 'It stays in this browser.' : 'It is saved in a file on this computer.'} Check that it works before you start.</p>
      <div className="stack">
        <button onClick={runTest}>Test this key</button>
        {test && <p role="status">{test}</p>}
        <button className="primary" onClick={onDone}>Start learning</button>
      </div>
      <p className="muted small">More providers and a web search key can be added later in Settings.</p>
    </div>
  )
  return (
    <div className="panel narrow">
      <h1 className="h2">One quick setup</h1>
      <p>Lessons are written live by an AI model for whatever you type, so the app needs a model key. {HOSTED ? 'It stays in this browser and is sent only with your own requests.' : 'It is saved only in a local file on this computer and never sent to the browser.'}</p>
      <ol className="howto">
        <li>Get a free key at aistudio.google.com/apikey (Google Gemini), or an OpenRouter key.</li>
        <li>Paste it here.</li>
      </ol>
      <div className="stack">
        <label className="lbl" htmlFor="prov">Provider</label>
        <select id="prov" value={prov} onChange={(e) => setProv(e.target.value as 'gemini' | 'openrouter')}>
          <option value="gemini">Google Gemini</option>
          <option value="openrouter">OpenRouter</option>
        </select>
        {prov === 'openrouter' && (
          <>
            <label className="lbl" htmlFor="mod">Model name</label>
            <input id="mod" placeholder="vendor/model-name" value={model} onChange={(e) => setModel(e.target.value)} />
          </>
        )}
        <label className="lbl" htmlFor="key">API key</label>
        <input id="key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        <button
          className="primary"
          disabled={busy || key.length < 15 || (prov === 'openrouter' && model.length < 3)}
          onClick={async () => {
            setBusy(true)
            setErr('')
            try {
              await saveKey(key.trim(), prov, model.trim())
              setKey('')
              setSaved(true)
              void runTest()
            } catch (e: any) {
              setErr(e instanceof ApiError ? e.message : String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          Save key
        </button>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="muted small">Free tiers may use prompts to improve the provider’s products. For testing, type topics, not personal details.</p>
    </div>
  )
}
