import type { Source } from '../types.ts'
import { linkOnlyUrls } from '../engine/linkonly.ts'
import { isNonCommercial, licenceLabel } from './SourceChips.tsx'

const KIND: Record<Source['kind'], string> = { textbook: 'textbook', 'oa-book': 'open book', paper: 'paper', 'course-page': 'course page', encyclopedia: 'encyclopedia', 'book-record': 'book record' }
export const kindLabel = (s: Source): string => s.badge || (KIND[s.kind] ?? s.kind)

// One attribution line (CC BY and CC BY-SA require credit): authors, year, title, publisher, licence, link.
export function attributionLine(s: Source): string {
  const who = s.authors.length ? s.authors.join(', ') : s.publisher ?? s.provider
  const lic = `${licenceLabel(s)}${isNonCommercial(s) ? ' (non-commercial licence)' : ''}${s.licence.url ? `, ${s.licence.url}` : ''}`
  return `${who}${s.year ? ` (${s.year})` : ''}. ${s.title}.${s.publisher && s.authors.length ? ` ${s.publisher}.` : ''} Licence: ${lic}. ${s.url}`
}

// A fold listing every source of a lesson, plus link-only search providers that we never read, only link to.
export default function SourcesPanel({ sources, groundShare, query, linkOnly = true }: { sources: Source[]; groundShare?: number; query?: string; linkOnly?: boolean }) {
  const q = (query ?? sources[0]?.title ?? '').trim()
  return (
    <details className="panel fold srcpanel">
      <summary>Sources ({sources.length})</summary>
      {groundShare !== undefined && <p className="muted small">{Math.round(groundShare * 100)}% of the teaching parts are matched to a source.</p>}
      {sources.length === 0 && <p className="muted small">No open source was found for this lesson.</p>}
      <ul className="srclist">
        {sources.map((s) => (
          <li key={s.id}>
            <p>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.title}</b></a> : <b>{s.title}</b>}</p>
            <p className="muted small">
              {[s.authors.join(', '), s.publisher, s.year, kindLabel(s)].filter(Boolean).join(' · ')}
            </p>
            <p className="small">
              Licence:{' '}
              {s.licence.url ? <a href={s.licence.url} target="_blank" rel="noopener noreferrer">{licenceLabel(s)}</a> : licenceLabel(s)}
              {isNonCommercial(s) && <> (non-commercial licence)</>}
            </p>
            {s.url && <p className="small"><a href={`https://web.archive.org/web/2/${encodeURIComponent(s.url)}`} target="_blank" rel="noopener noreferrer">Archived copy</a></p>}
          </li>
        ))}
      </ul>
      {linkOnly && q && (
        <div className="srcelse">
          <p className="small"><b>Search elsewhere</b> <span className="muted">(links only, we do not read these)</span></p>
          <ul className="srcelse-list">
            {linkOnlyUrls(q).map((l) => <li key={l.provider}><a href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a></li>)}
          </ul>
        </div>
      )}
    </details>
  )
}
