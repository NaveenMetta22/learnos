import { useEffect, useRef, useState } from 'react'
import { NO_SOURCE_ASK_ID, NO_SOURCE_FILE, NO_SOURCE_LINK } from '../engine/nosourceAsk.ts'

export type Ask = { id: string; question: string; options?: string[]; why?: string; kind?: 'choice' | 'text' | 'file' | 'date'; optional?: boolean } // optional: may be left empty (W3: the course intake has many optional lines)
export const BEST = '__best__'
const OTHER = '__other__'
const MAX_TEXT = 500
const MAX_FILE = 20_000_000
const MAX_URL = 2000

// The file picked for the "no source" question: the answer is only "File: name"; the file itself waits here for the app to store it with the course.
const picked = new Map<string, File>()
export const takePickedFile = (id: string): File | undefined => { const f = picked.get(id); picked.delete(id); return f }
export const LINK_PREFIX = 'Link: '
export const FILE_PREFIX = 'File: '

interface Props {
  title?: string
  items: Ask[]
  onDone: (answers: Record<string, string>) => void
  onCancel?: () => void
  busy?: boolean
  onFile?: (id: string, file: File) => void
  readFile?: (file: File) => Promise<string> // default: material.ts readers, loaded on first use
}

async function defaultRead(f: File): Promise<string> {
  const ext = /\.(txt|md|pdf|pptx)$/i.exec(f.name)?.[1].toLowerCase()
  if (!ext) throw new Error('Use a .txt, .md, .pdf or .pptx file.')
  if (f.size > MAX_FILE) throw new Error('Use a file under 20 MB.')
  const m = await import('../material.ts')
  const r = ext === 'pdf' ? await m.readPdf(f) : ext === 'pptx' ? await m.readPptx(f) : { text: m.cleanMaterial(await f.text()) }
  if (!r.text) throw new Error('No text was found in that file.')
  return r.text
}

export default function AskPanel({ title, items, onDone, onCancel, busy, onFile, readFile }: Props) {
  // pick: chosen option, OTHER or BEST; val: typed/loaded/date value
  const [pick, setPick] = useState<Record<string, string>>({})
  const [val, setVal] = useState<Record<string, string>>({})
  const [name, setName] = useState<Record<string, string>>({})
  const [err, setErr] = useState<Record<string, string>>({})
  const [reading, setReading] = useState(false)
  const sent = useRef(false)
  const root = useRef<HTMLDivElement>(null)

  const answer = (a: Ask): string => {
    const p = pick[a.id]
    if (p === BEST) return BEST
    if (a.id === NO_SOURCE_ASK_ID && p === NO_SOURCE_LINK) { const u = (val[a.id] ?? '').trim(); return /^https?:\/\/\S+$/i.test(u) ? LINK_PREFIX + u : '' }
    if (a.id === NO_SOURCE_ASK_ID && p === NO_SOURCE_FILE) return name[a.id] ? FILE_PREFIX + name[a.id] : ''
    if (a.options?.length) return p === OTHER ? (val[a.id] ?? '').trim() : (p ?? '')
    return (val[a.id] ?? '').trim()
  }
  const left = items.filter((a) => !answer(a) && !a.optional).length

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('fieldset[data-open="1"] input:not([type=hidden]), fieldset[data-open="1"] textarea')?.focus()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- first unanswered item, on mount only

  async function load(a: Ask, f: File) {
    setErr((e) => ({ ...e, [a.id]: '' }))
    setReading(true)
    try {
      const t = (await (readFile ?? defaultRead)(f)).trim()
      if (!t) throw new Error('No text was found in that file.')
      setVal((v) => ({ ...v, [a.id]: t }))
      setName((n) => ({ ...n, [a.id]: f.name }))
      setPick((p) => (p[a.id] === BEST ? { ...p, [a.id]: '' } : p))
      onFile?.(a.id, f)
    } catch (e) {
      setErr((x) => ({ ...x, [a.id]: e instanceof Error ? e.message : 'That file could not be read. Paste the text instead.' }))
    } finally {
      setReading(false)
    }
  }

  function go() {
    if (busy || reading || left || sent.current) return
    sent.current = true
    onDone(Object.fromEntries(items.map((a) => [a.id, answer(a)])))
    setTimeout(() => { sent.current = false }, 1000) // guard against a double click; a parent that stays mounted can resubmit after a second
  }

  const off = !!busy
  return (
    <div ref={root} className="askpanel" aria-busy={off} onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'checkbox' && (e.target as HTMLInputElement).type !== 'radio') e.preventDefault() }}>
      {title && <h2>{title}</h2>}
      {items.map((a) => {
        const kind = a.kind ?? (a.options?.length ? 'choice' : 'text')
        const p = pick[a.id]
        const best = p === BEST
        const hasOpts = !!a.options?.length
        const id = `ask-${a.id}`
        return (
          <fieldset key={a.id} disabled={off} data-open={answer(a) ? '0' : '1'} style={{ border: 0, padding: 0, margin: '0 0 var(--s4)' }}>
            <legend className="lbl">{a.question}</legend>
            {a.why && <p className="small muted" id={`${id}-why`}>{a.why}</p>}
            {hasOpts && (
              <div className="opts">
                {a.options!.map((o) => (
                  <label key={o} className={'opt' + (p === o ? ' sel' : '')}>
                    <input type="radio" name={id} checked={p === o} onChange={() => setPick({ ...pick, [a.id]: o })} />
                    <span>{o}</span>
                  </label>
                ))}
                {a.id === NO_SOURCE_ASK_ID && p === NO_SOURCE_LINK && (
                  <div>
                    <label className="small" htmlFor={`${id}-url`}>Link to the page</label>
                    <input id={`${id}-url`} type="url" maxLength={MAX_URL} placeholder="https://" value={val[a.id] ?? ''} onChange={(e) => setVal({ ...val, [a.id]: e.target.value })} />
                  </div>
                )}
                {a.id === NO_SOURCE_ASK_ID && p === NO_SOURCE_FILE && (
                  <div>
                    <label className="small" htmlFor={`${id}-file`}>Choose a .pdf, .pptx, .txt or .md file</label>
                    <input id={`${id}-file`} type="file" accept=".pdf,.pptx,.txt,.md" onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (!f) return
                      const ext = /\.(txt|md|pdf|pptx)$/i.test(f.name)
                      setErr((x) => ({ ...x, [a.id]: !ext ? 'Use a .txt, .md, .pdf or .pptx file.' : f.size > MAX_FILE ? 'Use a file under 20 MB.' : '' }))
                      if (!ext || f.size > MAX_FILE) { picked.delete(a.id); setName((n) => ({ ...n, [a.id]: '' })); return }
                      picked.set(a.id, f)
                      setName((n) => ({ ...n, [a.id]: f.name }))
                    }} />
                    {name[a.id] && <p className="small muted">Chosen: {name[a.id]}</p>}
                    {err[a.id] && <p className="err" role="alert">{err[a.id]}</p>}
                  </div>
                )}
                <label className={'opt' + (p === OTHER ? ' sel' : '')}>
                  <input type="radio" name={id} checked={p === OTHER} onChange={() => setPick({ ...pick, [a.id]: OTHER })} />
                  <span>Other</span>
                </label>
                {p === OTHER && (
                  <div>
                    <label className="sr" htmlFor={`${id}-other`}>{a.question} (your own words)</label>
                    <input id={`${id}-other`} type="text" maxLength={MAX_TEXT} value={val[a.id] ?? ''} onChange={(e) => setVal({ ...val, [a.id]: e.target.value })} />
                  </div>
                )}
                <label className={'opt' + (best ? ' sel' : '')}>
                  <input type="radio" name={id} checked={best} onChange={() => setPick({ ...pick, [a.id]: BEST })} />
                  <span>Not sure, use your best judgement</span>
                </label>
              </div>
            )}
            {!hasOpts && (
              <div>
                {kind === 'date' ? (
                  <><label className="sr" htmlFor={`${id}-v`}>{a.question}</label><input id={`${id}-v`} type="date" disabled={best} value={val[a.id] ?? ''} onChange={(e) => setVal({ ...val, [a.id]: e.target.value })} /></>
                ) : kind === 'file' ? (
                  <>
                    <label className="small" htmlFor={`${id}-v`}>Choose a .pdf, .pptx, .txt or .md file</label>
                    <input id={`${id}-v`} type="file" accept=".pdf,.pptx,.txt,.md" disabled={best || reading} onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) load(a, f)
                    }} />
                    {name[a.id] && <p className="small muted">Loaded: {name[a.id]}</p>}
                    {err[a.id] && <p className="err" role="alert">{err[a.id]}</p>}
                  </>
                ) : (
                  <><label className="sr" htmlFor={`${id}-v`}>{a.question}</label><textarea id={`${id}-v`} rows={2} maxLength={MAX_TEXT} disabled={best} value={val[a.id] ?? ''} onChange={(e) => setVal({ ...val, [a.id]: e.target.value })} /></>
                )}
                <label className={'opt' + (best ? ' sel' : '')} style={{ marginTop: 'var(--s2)' }}>
                  <input type="checkbox" checked={best} onChange={(e) => setPick({ ...pick, [a.id]: e.target.checked ? BEST : '' })} />
                  <span>Not sure, use your best judgement</span>
                </label>
              </div>
            )}
            {best && <p className="small muted">We will choose and show it as an assumption.</p>}
          </fieldset>
        )
      })}
      <p className="small muted" role="status" aria-live="polite">{reading ? 'Reading the file…' : left ? `${left} of ${items.length} still to answer.` : 'All answered.'}</p>
      <div className="row">
        <button type="button" className="primary" disabled={off || reading || left > 0} onClick={go}>{off ? 'Working…' : 'Continue'}</button>
        {onCancel && <button type="button" className="link" disabled={off} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}
