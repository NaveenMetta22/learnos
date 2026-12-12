// Strict allowlist SVG sanitiser for untrusted LLM output. Pure: no DOM, no XML library.
// Any structural problem rejects the whole input (null); bad attributes are just dropped.

export interface SvgNode {
  tag: string
  attrs: Record<string, string>
  children: SvgNode[]
  text?: string // only on `text` elements
}

const TAGS = new Set(['svg', 'g', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'path', 'text'])
const ORDER = ['viewBox', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height',
  'points', 'd', 'stroke-width', 'stroke-dasharray', 'font-size', 'text-anchor', 'transform', 'fill']
const COORD = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy'])
const NONNEG = new Set(['r', 'rx', 'ry', 'width', 'height'])
const MAX_LEN = 4000, MAX_EL = 150, MAX_DEPTH = 4, MAX_TEXTS = 30, MAX_TEXT = 40

const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
const num = (s: string): number | null => {
  if (!NUM.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
const fmt = (n: number): string => String(Math.round(n * 1000) / 1000 + 0) // +0 turns -0 into 0
const list = (s: string): number[] | null => {
  const t = s.trim()
  if (!t) return null
  const out: number[] = []
  for (const p of t.split(/[\s,]+/)) {
    const n = num(p)
    if (n === null || Math.abs(n) > 10000) return null
    out.push(n)
  }
  return out
}

function cleanAttr(name: string, raw: string): string | null {
  if (name === 'd') {
    const d = raw.replace(/\s+/g, ' ').trim()
    return d && d.length <= 2000 && /^[MmLlHhVvCcSsQqTtAaZz0-9.,eE+\- ]*$/.test(d) ? d : null
  }
  if (name === 'text-anchor') return ['start', 'middle', 'end'].includes(raw.trim()) ? raw.trim() : null
  if (name === 'fill') return raw.trim() === 'none' || raw.trim() === 'currentColor' ? raw.trim() : null
  if (name === 'transform') {
    const re = /\s*(translate|rotate|scale)\(([^()]*)\)\s*/y
    const max: Record<string, number> = { translate: 2, rotate: 3, scale: 2 }
    const parts: string[] = []
    let i = 0
    const s = raw.trim()
    if (!s) return null
    while (i < s.length) {
      re.lastIndex = i
      const m = re.exec(s)
      if (!m) return null
      const v = list(m[2])
      if (!v || v.length > max[m[1]]) return null
      parts.push(`${m[1]}(${v.map(fmt).join(' ')})`)
      i = re.lastIndex
    }
    return parts.join(' ')
  }
  const v = list(raw)
  if (!v) return null
  if (name === 'points') return v.length >= 2 && v.length % 2 === 0 && v.length <= 200 ? v.map(fmt).join(' ') : null
  if (name === 'stroke-dasharray') return v.length <= 8 && v.every((n) => n >= 0) ? v.map(fmt).join(' ') : null
  if (v.length !== 1) return null
  const n = v[0]
  if (name === 'stroke-width') return n >= 0.5 && n <= 6 ? fmt(n) : null
  if (name === 'font-size') return n >= 6 && n <= 40 ? fmt(n) : null
  if (COORD.has(name)) return fmt(n)
  if (NONNEG.has(name)) return n >= 0 ? fmt(n) : null
  return null
}

class Reject extends Error {}
const bad = (): never => { throw new Reject() }
const unescape = (s: string): string => {
  if (/&(?!(lt|gt|amp|quot);)/.test(s)) bad()
  return s.replace(/&(lt|gt|amp|quot);/g, (_, e: string) => ({ lt: '<', gt: '>', amp: '&', quot: '"' })[e]!)
}

export function parseSvg(raw0: unknown): SvgNode | null {
  if (typeof raw0 !== "string" || raw0.length > MAX_LEN) return null
  const input: string = raw0
  if (input.includes('<!') || input.includes('<?')) return null
  let i = 0, elements = 0, texts = 0
  const ws = () => { while (i < input.length && /\s/.test(input[i])) i++ }

  function element(depth: number): SvgNode {
    if (depth > MAX_DEPTH || ++elements > MAX_EL) bad()
    if (input[i] !== '<') bad()
    i++
    const nm = /^[A-Za-z][A-Za-z0-9:_.-]*/.exec(input.slice(i, i + 40))
    if (!nm || !TAGS.has(nm[0])) return bad()
    const tag = nm[0]
    if (tag === 'svg' && depth !== 1) bad()
    i += tag.length
    const seen = new Set<string>()
    const attrs: Record<string, string> = {}
    let selfClose = false
    for (;;) {
      ws()
      if (input.startsWith('/>', i)) { i += 2; selfClose = true; break }
      if (input[i] === '>') { i++; break }
      const an = /^[^\s=/>"'<]+/.exec(input.slice(i, i + 60))
      if (!an) bad()
      const name = an![0]
      i += name.length
      ws()
      if (input[i] !== '=') bad()
      i++
      ws()
      const q = input[i]
      if (q !== '"' && q !== "'") bad()
      const end = input.indexOf(q, i + 1)
      if (end < 0) bad()
      const val = unescape(input.slice(i + 1, end))
      if (val.includes('<')) bad()
      i = end + 1
      if (seen.has(name)) bad()
      seen.add(name)
      if (ORDER.includes(name)) {
        const c = name === 'viewBox' ? null : cleanAttr(name, val)
        if (name === 'viewBox') {
          const v = list(val)
          if (!v || v.length !== 4 || !(v[2] > 0 && v[2] <= 2000 && v[3] > 0 && v[3] <= 2000)) bad()
          attrs.viewBox = v!.map(fmt).join(' ')
        } else if (c !== null) attrs[name] = c
      }
    }
    const node: SvgNode = { tag, attrs, children: [] }
    if (selfClose) return node
    let raw = ''
    for (;;) {
      const lt = input.indexOf('<', i)
      if (lt < 0) bad()
      const chunk = input.slice(i, lt)
      i = lt
      if (tag === 'text') raw += chunk
      else if (chunk.trim()) bad()
      if (input[i + 1] === '/') {
        const m = /^<\/([^\s>]+)\s*>/.exec(input.slice(i, i + 60))
        if (!m || m[1] !== tag) bad()
        i += m![0].length
        break
      }
      if (tag !== 'svg' && tag !== 'g') bad()
      node.children.push(element(depth + 1))
    }
    if (tag === 'text') {
      const t = unescape(raw).replace(/\s+/g, ' ').trim()
      if (/[\x00-\x1f\x7f]/.test(t) || t.length > MAX_TEXT) bad()
      if (t) { if (++texts > MAX_TEXTS) bad(); node.text = t }
    }
    return node
  }

  try {
    ws()
    const root = element(1)
    ws()
    if (i !== input.length || root.tag !== 'svg' || !root.attrs.viewBox) return null
    return root
  } catch {
    return null
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function serializeSvg(n: SvgNode): string {
  const a = ORDER.filter((k) => k in n.attrs).map((k) => ` ${k}="${esc(n.attrs[k])}"`).join('')
  if (n.tag === 'text') return `<text${a}>${esc(n.text ?? '')}</text>`
  if (!n.children.length && n.tag !== 'svg') return `<${n.tag}${a}/>`
  return `<${n.tag}${a}>${n.children.map(serializeSvg).join('')}</${n.tag}>`
}

export function cleanSvg(input: unknown): string | null {
  const n = parseSvg(input)
  return n ? serializeSvg(n) : null
}

export function svgTexts(n: SvgNode): string[] {
  return [...(n.text ? [n.text] : []), ...n.children.flatMap(svgTexts)]
}
