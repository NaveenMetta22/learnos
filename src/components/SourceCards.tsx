import { useEffect, useState } from 'react'
import type { Depth, Paper, Sources, Story } from '../types.ts'
import { citePaper, getSources, getStory, glossSource, readUrl, type CiteInfo, type PageInfo } from '../api.ts'
import { pickTopics, subjectWords } from '../engine/sourceq.ts'
import { DEPTHS } from '../engine/levels.ts'
import { rankRelevant, scoreCandidate, THRESHOLD, why, type ConceptRef, type CourseCtx } from '../engine/relevance.ts'

// "Go deeper": real encyclopedia cards and real papers from open databases. Nothing here is written by the model,
// except the optional plain-words note under a paper, which only restates that paper's own abstract.
export interface Reading { url: string; title: string; blurb?: string }
interface Props {
  onRead?: (r: Reading) => void // opens the source inside the app, beside the learner's notes
  query: string // the concept title
  fallback: string // the course topic, used if the title finds nothing
  level: string
  depth: Depth
  subject?: string // course subject/field: pages from another field are dropped
  concept?: ConceptRef // with course: only sources scoring >= 0.75 are shown, each with its reason
  course?: CourseCtx
}

// links and images come from outside services: only https is allowed through
const safe = (u: string) => (/^https:\/\//i.test(u) ? u : undefined)

// A link that opens in the app's own reader when one is available, and in a new tab otherwise.
function Ext({ r, onRead, children }: { r: Reading; onRead?: (r: Reading) => void; children: React.ReactNode }) {
  return <a href={safe(r.url)} target="_blank" rel="noreferrer noopener" onClick={onRead ? (e) => { e.preventDefault(); onRead(r) } : undefined}>{children}</a>
}

const GROUP: Record<Paper['group'], string> = { foundational: 'Classic', recent: 'Recent', relevant: 'Relevant' }

function PaperCard({ p, concept, level, onRead }: { p: Paper; concept: string; level: string; onRead?: (r: Reading) => void }) {
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [cite, setCite] = useState<CiteInfo | null>(null)
  const [citing, setCiting] = useState(false)
  const [copied, setCopied] = useState(false)
  const doi = /10\.\d{4,9}\/\S+/i.exec(p.url)?.[0]
  return (
    <li className="source">
      <p className="muted small">{GROUP[p.group]}{p.year ? `, ${p.year}` : ''}{p.cited ? `, cited ${p.cited.toLocaleString()} times` : ''}{p.open ? ', free to read' : ''}</p>
      <h3><Ext r={{ url: p.url, title: p.title, blurb: p.abstract }} onRead={onRead}>{p.title}</Ext></h3>
      <p className="small muted">{p.authors.join(', ')}{p.venue ? `. ${p.venue}` : ''}</p>
      {p.abstract && <p className="small">{p.abstract}</p>}
      {p.relevance && <p className="muted small">Why this matched: {why(p.relevance)}</p>}
      {note && <p className="gloss"><b>In plain words:</b> {note}</p>}
      {err && <p className="err small" role="alert">{err}</p>}
      {doi && !cite && (
        <button className="link small" disabled={citing} onClick={() => { setCiting(true); setErr(''); citePaper(doi, p.title).then(setCite).catch((e) => setErr(e.message)).finally(() => setCiting(false)) }}>
          {citing ? 'Checking…' : 'Verify and cite'}
        </button>
      )}
      {cite && (
        <div className="citebox">
          {cite.retracted && <p className="small err"><b>Retracted. Do not cite.</b></p>}
          <p className="small"><b>{cite.verified ? 'Verified in Crossref.' : 'Not verified.'}</b> {cite.reason}</p>
          {cite.citedBy > 0 && <p className="small muted">Cited by {cite.citedBy.toLocaleString()} works (Crossref).</p>}
          {cite.citing.length > 0 && <p className="small muted">Recent works that cite it: {cite.citing.map((c, i) => <span key={i}>{i ? '; ' : ''}<a href={safe(c.url)} target="_blank" rel="noreferrer noopener">{c.title}</a>{c.year ? ` (${c.year})` : ''}</span>)}</p>}
          {cite.bibtex && !cite.retracted && (
            <>
              <pre className="bib">{cite.bibtex}</pre>
              <button className="link small" onClick={() => navigator.clipboard?.writeText(cite.bibtex).then(() => setCopied(true)).catch(() => setErr('Could not copy. Select the text and copy it.'))}>{copied ? 'Copied' : 'Copy BibTeX'}</button>
            </>
          )}
        </div>
      )}
      {!note && p.abstract && (
        <button className="link small" disabled={busy} onClick={() => { setBusy(true); setErr(''); glossSource(level, concept, p.title, p.abstract).then(setNote).catch((e) => setErr(e.message)).finally(() => setBusy(false)) }}>
          {busy ? 'Reading…' : 'Explain this in plain words'}
        </button>
      )}
    </li>
  )
}

function BringLink({ concept, level }: { concept: string; level: string }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState<PageInfo | null>(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  return (
    <div className="bring">
      <h3 className="sub">Bring a link</h3>
      <p className="muted small">Paste a link to any public web page. The app reads it, respecting the site's rules, and shows an excerpt with the link.</p>
      <form onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(''); setPage(null); setNote(''); readUrl(url).then(setPage).catch((x) => setErr(x.message)).finally(() => setBusy(false)) }}>
        <label className="sr" htmlFor="bring">Web address</label>
        <div className="inputrow">
          <input id="bring" type="url" inputMode="url" placeholder="https://en.wikipedia.org/wiki/…" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" />
          <button disabled={busy || !url.trim()}>{busy ? 'Reading…' : 'Read it'}</button>
        </div>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
      {page && (
        <div className="source">
          <p className="muted small">{page.host} · {page.url}</p>
          <p className="small"><b>{{ reference: 'Reference source', ok: 'Decent source', junk: page.blocked ? 'Low quality' : 'Low-quality source, you chose to open it', unchecked: 'Not checked' }[page.quality]}</b>{page.reason ? `: ${page.reason}` : ''}</p>
          <h3><a href={page.url} target="_blank" rel="noreferrer noopener">{page.title}</a></h3>
          {page.blocked ? (
            <p className="small">This page looks low quality{page.reason ? ` (${page.reason})` : ''}. <button type="button" className="link small" disabled={busy} onClick={() => { setBusy(true); setErr(''); readUrl(url, true).then(setPage).catch((x) => setErr(x.message)).finally(() => setBusy(false)) }}>Open anyway?</button></p>
          ) : <p className="small">{page.excerpt}…</p>}
          {page.blocked ? null : note ? <p className="gloss"><b>In plain words:</b> {note}</p> : (
            <button className="link small" onClick={() => glossSource(level, concept, page.title, page.text.slice(0, 1200)).then(setNote).catch((e) => setErr(e.message))}>Explain this in plain words</button>
          )}
          <p className="muted small">{page.note}</p>
        </div>
      )}
    </div>
  )
}

// The history page must pass the same 0.75 bar as the cards; otherwise no history is shown.
const storyMatches = (r: { title: string; historyText: string }, concept: ConceptRef, course: CourseCtx) =>
  scoreCandidate(concept, course, { title: r.title, extract: r.historyText.slice(0, 700), type: 'wikipedia' }).score >= THRESHOLD

export default function SourceCards({ query, fallback, level, depth, subject, concept, course, onRead }: Props) {
  const scored = !!(concept && course)
  const keepPapers = (ps: Paper[]) => (scored ? rankRelevant(ps, (p) => `${p.title}. ${p.abstract}`, 'paper', concept, course) : ps)
  const [s, setS] = useState<Sources | null>(null)
  const [story, setStory] = useState<Story | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open || s) return
    let live = true
    getSources(query, depth)
      .then(async (r) => (r.topics.length + r.papers.length === 0 && fallback && fallback !== query ? getSources(fallback, depth) : r))
      .then((r) => live && setS(scored ? { ...r, topics: rankRelevant(r.topics, (t) => t.extract, 'wikipedia', concept, course), papers: keepPapers(r.papers) } : subject ? { ...r, topics: pickTopics(r.topics, subjectWords(subject)) } : r))
      .catch((e) => live && setErr(e.message))
    return () => { live = false }
  }, [open, s, query, fallback, depth, level, subject]) // eslint-disable-line react-hooks/exhaustive-deps

  // own effect: sharing one with the sources request let its cleanup discard this slower reply
  useEffect(() => {
    if (!open) return
    let live = true
    getStory(query, depth, level).then((r) => live && setStory(scored ? (storyMatches(r, concept, course) ? { ...r, now: keepPapers(r.now) } : { ...r, milestones: [], thread: '', historyText: '', now: keepPapers(r.now) }) : r)).catch(() => {})
    return () => { live = false }
  }, [open, query, depth, level]) // eslint-disable-line react-hooks/exhaustive-deps

  const d = DEPTHS.find((x) => x.id === depth)!
  return (
    <section className="deeper" aria-labelledby="deeper-h">
      <h2 id="deeper-h">Read more</h2>
      <p className="muted small">At {d.name} depth: {d.sources} All of it comes from public sources, with links.</p>
      {!open && <button onClick={() => setOpen(true)}>Show sources</button>}
      {open && !s && !err && <div className="skeleton" role="status" aria-label="Looking up sources" />}
      {err && <p className="err" role="alert">{err}</p>}
      {story && (story.milestones.length > 0 || story.historyText || story.now.length > 0) && (
        <div className="story">
          <h3 className="sub">From past to present</h3>
          {story.thread && <p>{story.thread}</p>}
          {story.milestones.length > 0 && (
            <ol className="timeline">
              {story.milestones.map((m, i) => (
                <li key={i}><span className="when">{m.year}</span><span>{m.text}</span></li>
              ))}
            </ol>
          )}
          {story.milestones.length === 0 && story.historyText && <p className="small">{story.historyText}</p>}
          {story.url && <p className="muted small">{story.note} <Ext r={{ url: story.url, title: query }} onRead={onRead}>Read the full article</Ext></p>}
          {story.now.length > 0 && (
            <>
              <h3 className="sub">What researchers are publishing now</h3>
              <ul className="plain sources">{story.now.map((p) => <PaperCard key={p.url} p={p} concept={query} level={level} onRead={onRead} />)}</ul>
            </>
          )}
        </div>
      )}
      {s && (
        <>
          {s.problems.length > 0 && <p className="notice small">Could not reach {s.problems.join(' and ')} just now, so some sources are missing. Try again later.</p>}
          {s.topics.length === 0 && s.papers.length === 0 && s.problems.length === 0 && <p className="muted">{scored ? 'No source matched this idea closely enough, so none is shown.' : 'Nothing found for this topic. Try the course name in the box on the home screen.'}</p>}
          {s.topics.length > 0 && (
            <>
            <h3 className="sub">Encyclopedia articles</h3>
            <ul className="plain sources">
              {s.topics.map((t) => (
                <li key={t.url} className="source">
                  <h3><Ext r={{ url: t.url, title: t.title, blurb: t.extract }} onRead={onRead}>{t.title}</Ext></h3>
                  <p className="small">{t.extract}</p>
                  <p className="muted small">{t.note}</p>
                  {t.relevance && <p className="muted small">Why this matched: {why(t.relevance)}</p>}
                </li>
              ))}
            </ul>
            <p className="muted small">Articles come from Wikipedia. The text is theirs, not written by AI.</p>
            </>
          )}
          {s.papers.length > 0 && (
            <>
              <h3 className="sub">Research papers</h3>
              <ul className="plain sources">{s.papers.map((p) => <PaperCard key={p.url} p={p} concept={query} level={level} onRead={onRead} />)}</ul>
              <p className="muted small">Papers come from OpenAlex. Titles, authors, years and citation counts are theirs, not written by AI.</p>
            </>
          )}
        </>
      )}
      {open && <BringLink concept={query} level={level} />}
    </section>
  )
}
