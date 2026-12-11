// Pure checks on the client-visible JSON of POST /api/outline and POST /api/concept. Each returns a list of failure strings ([] = pass).
import { calcMatches, evalWith, validRanges } from '../src/engine/calc.ts'

type J = any
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const words = (s: string) => s.trim().split(/\s+/).length

// every string in the JSON with its path
function strings(v: J, path = '$', out: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') out.push([path, v])
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, `${path}.${k}`, out)
  return out
}

// no raw HTML tags, markdown markup, or unfilled placeholders; every URL is https
export function checkText(json: J): string[] {
  const f: string[] = []
  for (const [p, s] of strings(json)) {
    if (/<\/?[a-z][^<>]*>/i.test(s)) f.push(`${p}: raw HTML tag`)
    if (/\*\*|^#{1,6}\s|`|\]\(/m.test(s)) f.push(`${p}: markdown markup`)
    if (/\bTODO\b|\bTBD\b|\bFIXME\b|lorem ipsum|\{\{|\}\}|\[object |\bundefined\b|\bNaN\b/i.test(s)) f.push(`${p}: unfilled placeholder`)
    for (const u of s.match(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi) ?? []) if (!/^https:\/\//i.test(u)) f.push(`${p}: non-https link ${u.slice(0, 60)}`)
    if (/^(basis|grounding)/.test(p.slice(2)) && p.endsWith('.url') && !/^https:\/\//i.test(s)) f.push(`${p}: link is not https`)
  }
  return f
}

export function checkOutline(o: J): string[] {
  const f: string[] = []
  if (!o || typeof o !== 'object') return ['outline is not an object']
  if (o.ok === false) return [`model asked to clarify instead of planning: ${String(o.clarify ?? '').slice(0, 80)}`]
  if (!isStr(o.title) || o.title.length > 120) f.push('title missing or over 120 chars')
  if (!o.intent || !isStr(o.intent.level) || !isStr(o.intent.stage) || !isStr(o.intent.subject) || !isStr(o.intent.region)) f.push('intent missing level/stage/subject/region')
  const cs: J[] = Array.isArray(o.concepts) ? o.concepts : []
  if (cs.length < 4 || cs.length > 40) f.push(`concept count ${cs.length} outside 4..40`)
  const ids = new Set<string>()
  const titles = new Set<string>()
  cs.forEach((c, i) => {
    if (!c || !isStr(c.id) || !isStr(c.title) || !isStr(c.oneLine) || !Array.isArray(c.prereqs)) return void f.push(`concept ${i}: needs id, title, oneLine, prereqs[]`)
    if (c.title.length > 120 || c.oneLine.length > 300) f.push(`concept ${c.id}: title/oneLine too long`)
    if (ids.has(c.id)) f.push(`duplicate concept id ${c.id}`)
    ids.add(c.id)
    const t = c.title.trim().toLowerCase()
    if (titles.has(t)) f.push(`duplicate concept title "${c.title}"`)
    titles.add(t)
  })
  const byId = new Map(cs.filter((c) => c && isStr(c.id)).map((c) => [c.id, c] as const))
  for (const c of byId.values()) for (const p of c.prereqs) if (!byId.has(p)) f.push(`concept ${c.id}: prereq "${p}" does not exist`)
  // cycle: depth-first walk with a path set
  const state = new Map<string, 1 | 2>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 2) return false
    if (state.get(id) === 1) return true
    state.set(id, 1)
    const hit = (byId.get(id)?.prereqs ?? []).some((p: string) => byId.has(p) && visit(p))
    state.set(id, 2)
    return hit
  }
  if ([...byId.keys()].some(visit)) f.push('prerequisites form a cycle')
  const first = cs[0]
  if (first && Array.isArray(first.prereqs) && first.prereqs.length) f.push('first concept is not foundational (it has prerequisites)')
  if (Array.isArray(o.basis)) o.basis.forEach((b: J, i: number) => { if (!/^https:\/\//i.test(String(b?.url))) f.push(`basis[${i}] url not https`) })
  return [...f, ...checkText(o)]
}

// what seal.ts keeps on the server; none of it may reach the client
const SEALED_KEYS = ['correctIndex', 'answerNumber', 'referenceAnswer', 'afterwards']
const KINDS = ['core', 'transfer', 'why']
const TYPES = ['mcq', 'number', 'text']

export function checkConcept(c: J): string[] {
  const f: string[] = []
  if (!c || typeof c !== 'object' || !Array.isArray(c.rungs)) return ['lesson has no rungs array']
  if (!isStr(c.title)) f.push('title missing')
  if (!isStr(c.context)) f.push('context missing')
  if (c.rungs.length < 1 || c.rungs.length > 8) f.push(`rung count ${c.rungs.length} outside 1..8`)
  c.rungs.forEach((r: J, ri: number) => {
    const at = `rung[${ri}]`
    if (!Number.isInteger(r?.rung) || r.rung < 0 || r.rung > 7) f.push(`${at}: rung number invalid`)
    for (const k of ['label', 'predict', 'explanation', 'example']) if (!isStr(r?.[k])) f.push(`${at}: ${k} missing`)
    if (isStr(r?.explanation) && (words(r.explanation) < 20 || words(r.explanation) > 300)) f.push(`${at}: explanation is ${words(r.explanation)} words (want 20..300)`)
    const items: J[] = Array.isArray(r?.items) ? r.items : []
    if (items.length < 1 || items.length > 8) f.push(`${at}: ${items.length} items (want 1..8)`)
    items.forEach((it, ii) => {
      const p = `${at}.items[${ii}]`
      for (const k of SEALED_KEYS) if (it && k in it) f.push(`${p}: answer leak, client JSON contains "${k}"`)
      if (!it || !isStr(it.keyId)) f.push(`${p}: keyId missing`)
      if (!KINDS.includes(it?.kind)) f.push(`${p}: bad kind`)
      if (!TYPES.includes(it?.type)) f.push(`${p}: bad type`)
      if (!isStr(it?.prompt)) f.push(`${p}: prompt missing`)
      else if (it.prompt.length > 1200) f.push(`${p}: prompt over 1200 chars`)
      if (!Array.isArray(it?.hints) || it.hints.length > 3 || !it.hints.every(isStr)) f.push(`${p}: hints must be up to 3 non-empty strings`)
      if (it?.type === 'mcq' && (!Array.isArray(it.options) || it.options.length < 2 || it.options.length > 6 || !it.options.every(isStr))) f.push(`${p}: mcq needs 2..6 options`)
      if (it?.type === 'mcq' && Array.isArray(it.options) && new Set(it.options.map((o: string) => o.trim().toLowerCase())).size !== it.options.length) f.push(`${p}: duplicate options`)
      if (it?.type === 'number' && !('answerUnit' in it)) f.push(`${p}: number item missing answerUnit`)
    })
    const pr = r?.practical
    if (pr) {
      const d = pr.drill
      if (d) {
        const vars = d.vars ?? {}
        if (!isStr(d.question) || !isStr(d.expr)) f.push(`${at}.drill: question/expr missing`)
        else if (!validRanges(vars)) f.push(`${at}.drill: bad variable ranges`)
        else {
          const lo = Object.fromEntries(Object.entries<J>(vars).map(([k, v]) => [k, v.min]))
          const hi = Object.fromEntries(Object.entries<J>(vars).map(([k, v]) => [k, v.max]))
          if (evalWith(d.expr, lo) === null || evalWith(d.expr, hi) === null) f.push(`${at}.drill: expr "${d.expr}" cannot be recomputed`)
          for (const k of Object.keys(vars)) if (!d.question.includes(`{${k}}`)) f.push(`${at}.drill: question lacks placeholder {${k}}`)
        }
      }
      const e = pr.example
      if (e && !(isStr(e.calc) && Number.isFinite(e.answer) && calcMatches(e.calc, e.answer))) f.push(`${at}.example: calc "${e.calc}" does not equal answer ${e.answer}`)
    }
  })
  // title uniqueness for items' prompts within a lesson
  const prompts = c.rungs.flatMap((r: J) => (r?.items ?? []).map((i: J) => String(i?.prompt).trim().toLowerCase()))
  if (new Set(prompts).size !== prompts.length) f.push('duplicate question prompts')
  if (c.meetAgain !== undefined && (!Array.isArray(c.meetAgain) || c.meetAgain.length > 3 || !c.meetAgain.every(isStr))) f.push('meetAgain must be up to 3 non-empty strings')
  c.rungs.forEach((r: J, ri: number) => { if (r?.why !== undefined && (typeof r.why !== 'string' || r.why.length > 220)) f.push(`rung[${ri}]: why must be a string under 220 chars`) })
  if (Array.isArray(c.misconceptions)) c.misconceptions.forEach((m: J, i: number) => { if (!isStr(m?.wrong) || !isStr(m?.fix)) f.push(`misconceptions[${i}] needs wrong and fix`) })
  if (Array.isArray(c.grounding)) c.grounding.forEach((g: J, i: number) => { if (!/^https:\/\//i.test(String(g?.url))) f.push(`grounding[${i}] url not https`) })
  return [...f, ...checkText(c)]
}
