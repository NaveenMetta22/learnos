// MANUAL live runner (costs model quota). Needs `npm run dev` already running. Usage:
//   node scripts/golden-run.ts            first 3 topics
//   node scripts/golden-run.ts --n=10     first 10     |  --all  every topic  |  --id=physics-05  one topic
//   --base=http://localhost:5173  --sleep=4000 (ms between calls)
import fs from 'node:fs'
import { checkConcept, checkOutline } from './golden-checks.ts'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]
const base = arg('base') ?? 'http://localhost:5173'
const gap = Number(arg('sleep') ?? 4000)
const topics: { id: string; query: string; level: string; region: string; depth: string }[] = JSON.parse(fs.readFileSync(new URL('./golden-topics.json', import.meta.url), 'utf8'))
const only = arg('id')
const picked = only ? topics.filter((t) => t.id === only) : process.argv.includes('--all') ? topics : topics.slice(0, Number(arg('n') ?? 3))

class Quota extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function post(name: string, body: unknown): Promise<any> {
  const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' }, body: JSON.stringify(body) })
  if (r.status === 429) throw new Quota('HTTP 429')
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status} ${j.code ?? ''} ${j.error ?? ''}`)
  return j
}

const report: { id: string; failures: string[]; outlineConcepts?: number }[] = []
for (const [i, t] of picked.entries()) {
  const failures: string[] = []
  let n: number | undefined
  try {
    if (i) await sleep(gap)
    // the outline API only takes free text, so level and country ride in the query like a learner would type them
    const o = await post('outline', { query: `${t.query} (${t.level}, ${t.region})`.slice(0, 300), depth: t.depth })
    failures.push(...checkOutline(o).map((x) => `outline: ${x}`))
    n = o?.concepts?.length
    const c0 = o?.concepts?.[0]
    if (c0 && o.intent) {
      await sleep(gap)
      const l = await post('concept', { intent: o.intent, title: o.title, concept: { id: c0.id, title: c0.title, oneLine: c0.oneLine, term: c0.term }, earlier: [], rungs: [0, 1], alreadyAsked: [] })
      failures.push(...checkConcept(l).map((x) => `concept: ${x}`))
    }
  } catch (e) {
    failures.push(`error: ${(e as Error).message}`)
    if (e instanceof Quota) { report.push({ id: t.id, failures, outlineConcepts: n }); console.error('429 received: stopping to protect quota'); break }
  }
  report.push({ id: t.id, failures, outlineConcepts: n })
  console.log(`${failures.length ? 'FAIL' : 'ok  '} ${t.id}${failures.length ? ' - ' + failures[0] : ''}`)
}
fs.writeFileSync(new URL('./golden-report.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), base, results: report }, null, 1))
console.table(report.map((r) => ({ id: r.id, concepts: r.outlineConcepts ?? '-', failures: r.failures.length })))
console.log(`${report.filter((r) => !r.failures.length).length}/${report.length} passed; details in scripts/golden-report.json`)
process.exitCode = report.some((r) => r.failures.length) ? 1 : 0
