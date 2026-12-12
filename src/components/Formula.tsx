import { useEffect, useState } from 'react'
import { cleanLatex, formulaText } from '../engine/latex.ts'

// Draws a lesson's formula with KaTeX. KaTeX (and its stylesheet) is loaded only when a lesson has a formula; any failure shows the plain text.
export default function Formula({ p }: { p: { formula: string; latex?: string } }) {
  const tex = cleanLatex(p.latex, 1500)
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setHtml(null)
    if (!tex) return
    Promise.all([import('katex'), import('katex/contrib/mhchem'), import('katex/dist/katex.min.css')])
      .then(([k]) => {
        let h: string | null = null
        try { h = k.default.renderToString(tex, { displayMode: true, throwOnError: true, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 }) } catch { h = null } // unknown command: show the readable plain text instead
        if (live) setHtml(h)
      })
      .catch(() => { if (live) setHtml(null) })
    return () => { live = false }
  }, [tex])
  return html ? <div className="formula tex" role="math" aria-label={formulaText(p)} dangerouslySetInnerHTML={{ __html: html }} /> : <p className="formula" style={{ whiteSpace: 'pre-line' }}>{formulaText(p)}</p>
}
