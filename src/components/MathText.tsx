import { useEffect, useState } from 'react'
import { cleanLatex, plainMath, splitMath } from '../engine/latex.ts'

// One lazy KaTeX load shared by every math segment (same chunk Formula uses).
let kx: Promise<typeof import('katex').default> | null = null
const loadKatex = () => (kx ??= Promise.all([import('katex'), import('katex/contrib/mhchem'), import('katex/dist/katex.min.css')]).then(([k]) => k.default))

function Seg({ raw, display }: { raw: string; display: boolean }) {
  const tex = cleanLatex(raw)
  const plain = plainMath(raw)
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setHtml(null)
    if (!tex) return
    loadKatex()
      .then((k) => {
        // throwOnError: an unknown command (\degree, \fracFm) must show readable plain text, never raw backslashes in the source colour.
        let h: string | null = null
        try { h = k.renderToString(tex, { displayMode: display, throwOnError: true, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 }) } catch { h = null }
        if (live) setHtml(h)
      })
      .catch(() => { if (live) setHtml(null) })
    return () => { live = false }
  }, [tex, display])
  if (!html) return <span>{plain}</span>
  // KaTeX's own MathML is the accessible name; fall back to the source only if it is missing.
  return <span className={display ? 'tex tex-display' : 'tex'} aria-label={html.includes('katex-mathml') ? undefined : raw} dangerouslySetInnerHTML={{ __html: html }} />
}

// Plain text with $...$ / $$...$$ segments drawn as maths. Only React elements, never raw HTML from the model.
export default function MathText({ text, className }: { text: string; className?: string }) {
  const segs = splitMath(text)
  const body = segs.map((g, i) => (g.math ? <Seg key={i} raw={g.s} display={!!g.display} /> : g.s))
  return className ? <span className={className}>{body}</span> : <>{body}</>
}
