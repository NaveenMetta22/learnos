import { useEffect, useState } from 'react'
import { getImages, type ConceptImage } from '../api.ts'

const okUrl = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' } catch { return false } }

// One or two Wikimedia Commons pictures for the lesson, each with its author and licence. Quietly nothing when there is none.
export default function ConceptImages({ query, concept, course }: { query: string; concept: { title: string; term?: string }; course: { courseTitle?: string; subject?: string; field?: string; level?: string } }) {
  const [imgs, setImgs] = useState<ConceptImage[]>([])
  useEffect(() => {
    let live = true
    setImgs([])
    getImages(query, concept, course).then((r) => live && setImgs(r.filter((i) => okUrl(i.thumbUrl)))).catch(() => {})
    return () => { live = false }
  }, [query, concept.title, concept.term]) // eslint-disable-line react-hooks/exhaustive-deps
  if (imgs.length === 0) return null
  return (
    <>
      {imgs.map((i) => (
        <figure key={i.thumbUrl} className="concept-img">
          <img src={i.thumbUrl} alt={i.title} loading="lazy" referrerPolicy="no-referrer" style={{ maxWidth: '100%', height: 'auto', maxHeight: '20rem' }} />
          <figcaption className="muted small">
            <a href={i.pageUrl} target="_blank" rel="noreferrer noopener">Image: {i.author}</a>,{' '}
            {i.licenceUrl && okUrl(i.licenceUrl) ? <a href={i.licenceUrl} target="_blank" rel="noreferrer noopener">{i.licence}</a> : i.licence}, Wikimedia Commons
          </figcaption>
        </figure>
      ))}
    </>
  )
}
