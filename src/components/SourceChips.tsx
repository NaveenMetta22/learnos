import type { PartCite, Source } from '../types.ts'

// Small chips after a lesson part. Each names a real source that was found and checked, links to it, and says how it was tied to the text.
// A part with no verified cite says so plainly: a false match is worse than none.
export const licenceLabel = (s: Source): string => {
  const c = s.licence.code
  if (c === 'publisher') return 'publisher copyright'
  if (c === 'unknown') return 'licence not stated'
  if (c === 'PD') return 'public domain'
  return c
}
export const isNonCommercial = (s: Source): boolean => /NC/.test(s.licence.code)
const short = (t: string, n = 48) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

export default function SourceChips({ cites, sources, part }: { cites?: PartCite[]; sources?: Source[]; part: string }) {
  const cite = (cites ?? []).find((c) => c.part === part)
  const list = (cite?.ids ?? []).map((id) => (sources ?? []).find((s) => s.id === id)).filter((s): s is Source => !!s)
  if (!cite || !list.length) return <p className="srcchips-none muted small">not yet matched to a source</p>
  const how = cite.how === 'writer' ? 'used while writing' : 'matched after writing'
  return (
    <ul className="srcchips" aria-label="Sources for this part">
      {list.map((s) => (
        <li key={s.id}>
          {s.url ? (
            <a className="srcchip" href={s.url} target="_blank" rel="noopener noreferrer" title={`${s.title} (${how})`} aria-label={`${s.publisher ?? s.provider}: ${s.title}, ${licenceLabel(s)}, ${how}. Opens in a new tab.`}>
              {s.publisher ?? s.provider} · {short(s.title)} · {licenceLabel(s)}
            </a>
          ) : (
            <span className="srcchip" title={`${s.title} (${how})`}>{s.publisher ?? s.provider} · {short(s.title)}{s.section ? ` · ${s.section}` : ''}</span> // the learner's own file: no link
          )}
          <span className="srcchip-how muted small"> {how}</span>
        </li>
      ))}
    </ul>
  )
}
