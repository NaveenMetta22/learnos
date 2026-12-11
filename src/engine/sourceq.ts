// Source lookups need the subject, not only the concept title: "Introduction to Variables" alone finds the computing page.
const SKIP = new Set(['class', 'grade', 'basic', 'basics', 'introduction', 'course', 'level', 'general', 'learn', 'with', 'from', 'about', 'year', 'standard'])
export const subjectWords = (...parts: (string | undefined)[]): string[] =>
  [...new Set(parts.join(' ').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !SKIP.has(w)))]

// "variable" + "Class 7 Algebra" -> "variable algebra"
export const buildSourceQuery = (term: string, ...subject: (string | undefined)[]): string => {
  const have = term.toLowerCase()
  return [term.trim(), ...subjectWords(...subject).filter((w) => !have.includes(w))].join(' ').trim().slice(0, 160)
}

// Keep pages whose title or text mentions the subject; a page from another field is dropped. No subject words: keep all.
export function pickTopics<T extends { title: string; extract: string }>(topics: T[], words: string[]): T[] {
  if (words.length === 0) return topics
  return topics.filter((t) => { const s = `${t.title} ${t.extract}`.toLowerCase(); return words.some((w) => s.includes(w)) })
}
