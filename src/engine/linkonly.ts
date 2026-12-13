// Link-only providers: no automated reading, we only build a search URL the learner can open. Nothing is fetched.
// Copy of the URL builders in server/find/linkonly.ts (kept separate so client code imports nothing from server/).
export interface SearchLink { provider: string; label: string; url: string }
const q = encodeURIComponent
export function linkOnlyUrls(query: string): SearchLink[] {
  const t = query.trim().slice(0, 200)
  return [
    { provider: 'libretexts', label: 'LibreTexts', url: `https://commons.libretexts.org/search?query=${q(t)}` },
    { provider: 'oapen', label: 'OAPEN', url: `https://library.oapen.org/discover?query=${q(t)}` },
    { provider: 'doab', label: 'DOAB', url: `https://directory.doabooks.org/discover?query=${q(t)}` },
    { provider: 'researchgate', label: 'ResearchGate', url: `https://www.researchgate.net/search/publication?q=${q(t)}` },
    { provider: 'gutenberg', label: 'Project Gutenberg', url: `https://www.gutenberg.org/ebooks/search/?query=${q(t)}` },
    { provider: 'ocw', label: 'MIT OpenCourseWare', url: `https://ocw.mit.edu/search/?q=${q(t)}` },
    { provider: 'googlebooks', label: 'Google Books', url: `https://www.google.com/search?tbm=bks&q=${q(t)}` },
    { provider: 'wiktionary', label: 'Look up a word', url: `https://en.wiktionary.org/w/index.php?search=${q(t)}` },
  ]
}
