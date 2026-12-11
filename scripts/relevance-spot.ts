// Manual spot check against live Wikipedia (not a test). Run: node scripts/relevance-spot.ts
import { findSources } from '../server/sources.ts'
import { buildSourceQuery } from '../src/engine/sourceq.ts'
import { scoreCandidate } from '../src/engine/relevance.ts'

// Test fixtures only: sample topics for a manual check, not defaults of the app.
const cases = [
  ['Introduction to Variables', 'Class 7 Algebra', 'Algebra', 'Mathematics'],
  ['Photosynthesis', 'Class 10 Biology', 'Biology', ''],
  ["Newton's Laws of Motion", 'Class 9 Physics', 'Physics', ''],
  ['Railway signalling', 'Railway Engineering', 'Railway engineering', ''],
  ['Variables', 'Class 11 Computer Science', 'Computer Science', 'Programming'],
]
for (const [title, course, subject, field] of cases) {
  const q = buildSourceQuery(title, course, subject, field)
  const s = await findSources(q, 'basic')
  console.log(`\n${title} | ${course} | query "${q}"`)
  if (s.problems.length) console.log("  problems:", s.problems.join(","))
  for (const t of s.topics) {
    const r = scoreCandidate({ title }, { courseTitle: course, subject, field, level: course }, { title: t.title, extract: t.extract, type: 'wikipedia' })
    console.log(`  ${r.score.toFixed(2)} ${r.score >= 0.75 ? 'SHOW' : 'hide'}  ${t.title}  [${r.reasons.join('; ')}]`)
  }
}
