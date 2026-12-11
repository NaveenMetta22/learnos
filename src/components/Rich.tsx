// Lesson text: paragraphs split on blank lines, **lead-ins** in bold. Only React elements, never HTML.
import { splitParts } from '../engine/richparts.ts'

export default function Rich({ text }: { text: string }) {
  return (
    <>
      {splitParts(text).map((para, i) => (
        <p className="body" key={i}>
          {para.split(/\*\*(.+?)\*\*/g).map((s, j) => (j % 2 ? <b key={j}>{s}</b> : s))}
        </p>
      ))}
    </>
  )
}
