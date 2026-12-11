import { useEffect, useState } from 'react'
import { cleanLatex, formulaText } from '../engine/latex.ts'

// Draws a lesson's formula with KaTeX. KaTeX (and its stylesheet) is loaded only when a lesson has a formula; any failure shows the plain text.
export default function Formula({ p }: { p: { formula: string; latex?: string } }) {
  const tex = cleanLatex(p.latex)
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setHtml(null)
    if (!tex) return
    Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([k]) => { if (live) setHtml(k.default.renderToString(tex, { displayMode: true, throwOnError: false, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 })) })
      .catch(() => { if (live) setHtml(null) })
    return () => { live = false }
  }, [tex])
  return html ? <div className="formula tex" role="math" aria-label={formulaText(p)} dangerouslySetInnerHTML={{ __html: html }} /> : <p className="formula">{formulaText(p)}</p>
}
