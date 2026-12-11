import { useEffect, useRef, useState } from 'react'
import type { Stroke } from '../types.ts'

// A dot-grid pad for working things out by hand. Pen or finger; strokes are saved with the lesson.
interface Props {
  strokes: Stroke[]
  onChange: (s: Stroke[]) => void
}

export default function Scratchpad({ strokes, onChange, height = 260 }: Props & { height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const live = useRef<Stroke | null>(null)
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')
  const [size, setSize] = useState({ w: 300, h: height })

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(240, Math.floor(c.parentElement?.clientWidth ?? 600)), h: height }))
    if (c.parentElement) ro.observe(c.parentElement)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const dpr = window.devicePixelRatio || 1
    c.width = size.w * dpr
    c.height = size.h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.w, size.h)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = getComputedStyle(c).color
    for (const st of [...strokes, ...(live.current ? [live.current] : [])]) {
      if (st.pts.length === 0) continue
      ctx.lineWidth = st.w
      ctx.beginPath()
      st.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * size.w, y * size.h) : ctx.moveTo(x * size.w, y * size.h)))
      if (st.pts.length === 1) ctx.lineTo(st.pts[0][0] * size.w + 0.1, st.pts[0][1] * size.h)
      ctx.stroke()
    }
  }, [strokes, size])

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const erase = (p: [number, number]) => {
    const r = 0.03
    const next = strokes.filter((st) => !st.pts.some(([x, y]) => Math.hypot((x - p[0]) * size.w, (y - p[1]) * size.h) < r * size.w))
    if (next.length !== strokes.length) onChange(next)
  }

  return (
    <div className="pad">
      <div className="padtools" role="toolbar" aria-label="Scratchpad tools">
        <button aria-pressed={tool === 'pen'} className={tool === 'pen' ? 'on' : ''} onClick={() => setTool('pen')}>Pen</button>
        <button aria-pressed={tool === 'eraser'} className={tool === 'eraser' ? 'on' : ''} onClick={() => setTool('eraser')}>Eraser</button>
        <button onClick={() => onChange([])} disabled={strokes.length === 0}>Clear page</button>
      </div>
      <div className="padwrap">
        <canvas
          ref={ref}
          aria-label="Scratchpad for working things out by hand"
          style={{ width: size.w, height: size.h, touchAction: 'none' }}
          onPointerDown={(e) => {
            ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
            const p = pos(e)
            if (tool === 'eraser') return erase(p)
            live.current = { w: e.pointerType === 'pen' ? 1 + e.pressure * 2.5 : 2.2, pts: [p] }
            onChange([...strokes])
          }}
          onPointerMove={(e) => {
            if (e.buttons === 0) return
            const p = pos(e)
            if (tool === 'eraser') return erase(p)
            if (!live.current) return
            live.current.pts.push(p)
            onChange([...strokes])
          }}
          onPointerUp={() => {
            if (live.current) {
              const done = live.current
              live.current = null
              onChange([...strokes, done])
            }
          }}
        />
      </div>
    </div>
  )
}
