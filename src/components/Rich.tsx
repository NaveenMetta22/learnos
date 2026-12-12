// Lesson text: paragraphs split on blank lines, **lead-ins** in bold. Only React elements, never HTML.
// Optional figures are drawn right after the part that discusses them.
import { Fragment, type ReactNode } from 'react'
import MathText from './MathText.tsx'
import Figure from './Figure.tsx'
import { splitParts } from '../engine/richparts.ts'
import { placeFigures } from '../engine/figplace.ts'
import type { Figure as Fig } from '../types.ts'

export default function Rich({ text, figures, legacy, after, stems }: { text: string; figures?: Fig[]; legacy?: Fig | null; stems?: string[]; after?: (part: number) => ReactNode }) {
  const parts = splitParts(text)
  const placed = placeFigures(parts, figures ?? [], legacy)
  return (
    <>
      {parts.map((para, i) => (
        <Fragment key={i}>
          <p className="body">
            {para.split(/\*\*(.+?)\*\*/g).map((s, j) => (j % 2 ? <b key={j}><MathText text={s} /></b> : <MathText key={j} text={s} />))}
          </p>
          {after?.(i)}
          {placed.get(i)?.map((f, k) => <Figure key={k} figure={f} stems={stems} />)}
        </Fragment>
      ))}
    </>
  )
}
