// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import type { ConceptPack, Course, PartCite, Source } from '../types.ts'
import SourceChips from './SourceChips.tsx'
import SourcesPanel from './SourcesPanel.tsx'

const src = (o: Partial<Source> = {}): Source => ({ id: 'S1', key: 'openstax:1', provider: 'openstax', kind: 'textbook', title: 'Physics Volume 1', authors: ['A. Author'], year: 2020, publisher: 'OpenStax', url: 'https://openstax.org/p', licence: { code: 'CC BY', url: 'https://creativecommons.org/licenses/by/4.0/' }, score: 1, fetched: '2026-12-12', ...o })
const cite = (o: Partial<PartCite> = {}): PartCite => ({ part: 'r0.e0', ids: ['S1'], how: 'writer', score: 0.6, ...o })
// Network.tsx (inside Book) reads localStorage; Node's own localStorage getter shadows jsdom's, so use a plain stub like the other tests
beforeEach(() => { const m = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('SourceChips', () => {
  it('links to the source, shows licence and how it was matched', () => {
    render(<SourceChips cites={[cite()]} sources={[src()]} part="r0.e0" />)
    const a = screen.getByRole('link')
    expect(a.getAttribute('href')).toBe('https://openstax.org/p')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.textContent).toContain('OpenStax')
    expect(a.textContent).toContain('CC BY')
    expect(screen.getByText(/used while writing/)).toBeTruthy()
  })
  it('says matched after writing', () => {
    render(<SourceChips cites={[cite({ how: 'matched' })]} sources={[src()]} part="r0.e0" />)
    expect(screen.getByText(/matched after writing/)).toBeTruthy()
  })
  it('says not yet matched without a verified cite', () => {
    render(<SourceChips cites={[cite({ part: 'r0.e1' })]} sources={[src()]} part="r0.e0" />)
    expect(screen.getByText('not yet matched to a source')).toBeTruthy()
    cleanup()
    render(<SourceChips cites={[cite({ ids: ['S9'] })]} sources={[src()]} part="r0.e0" />)
    expect(screen.getByText('not yet matched to a source')).toBeTruthy()
  })
})

describe('SourcesPanel', () => {
  it('lists licence, NC note and link-only providers', () => {
    render(<SourcesPanel sources={[src(), src({ id: 'S2', key: 'x:2', title: 'NC Notes', licence: { code: 'CC BY-NC' } })]} groundShare={0.5} query="torque" />)
    expect(screen.getByText('Physics Volume 1')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'CC BY' }).getAttribute('href')).toContain('creativecommons')
    expect(screen.getByText(/non-commercial licence/)).toBeTruthy()
    expect(screen.getByText(/50% of the teaching parts/)).toBeTruthy()
    for (const n of ['LibreTexts', 'OAPEN', 'DOAB', 'ResearchGate', 'Project Gutenberg', 'MIT OpenCourseWare', 'Google Books']) expect(screen.getByRole('link', { name: n }).getAttribute('href')).toContain('torque')
  })
  it('shows the badge instead of the kind, an archive link and the wiktionary link', () => {
    const { container } = render(<SourcesPanel sources={[src({ badge: 'Open textbook' })]} query="a b" />)
    expect(screen.getByText(/Open textbook/)).toBeTruthy()
    expect(screen.queryByText(/· textbook/)).toBeNull()
    const a = screen.getByRole('link', { name: 'Archived copy' })
    expect(a.getAttribute('href')).toBe('https://web.archive.org/web/2/https%3A%2F%2Fopenstax.org%2Fp')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    expect(container.querySelector('details')!.contains(a)).toBe(true)
    expect(screen.getByRole('link', { name: 'Look up a word' }).getAttribute('href')).toBe('https://en.wiktionary.org/w/index.php?search=a%20b')
  })
  it('hides the search row when linkOnly is false', () => {
    render(<SourcesPanel sources={[src()]} linkOnly={false} />)
    expect(screen.queryByText('Search elsewhere')).toBeNull()
  })
})

vi.mock('../db.ts', async (orig) => ({ ...(await orig<typeof import('../db.ts')>()), db: { courses: { toArray: async () => [] } }, getPack: vi.fn(async () => ({ sources: [src({ id: 'S1', key: 'k:a', title: 'Lesson Source' })] })), getCourseProgress: vi.fn(async () => ({})), listProjects: vi.fn(async () => []) }))
import AboutLesson from './AboutLesson.tsx'
import Book from './Book.tsx'

const pack = (o: Partial<ConceptPack> = {}): ConceptPack => ({ id: 'c1', title: 'T', context: '', needsFirst: [], rungs: [], misconceptions: [], wonder: '', readNext: [], ...o })
const about = (p: ConceptPack) => render(<AboutLesson pack={p} conceptId="c1" title="T" concepts={[]} needsFirst={[]} buildsOn={[]} onStart={() => {}} />)

describe('AboutLesson', () => {
  it('shows the sources line when sources exist', () => {
    about(pack({ sources: [src()], grounded: { parts: 5, cited: 2 } }))
    expect(screen.getByText(/Written by AI from 1 source; 2 of 5 parts matched/)).toBeTruthy()
    expect(screen.queryByText(/^AI draft/)).toBeNull()
  })
  it('keeps the old label for old packs', () => {
    about(pack())
    expect(screen.getByText(/AI draft\. Written by a model/)).toBeTruthy()
  })
})

describe('Book bibliography', () => {
  it('lists sources with licences and exports them', async () => {
    let blob: Blob | undefined
    ;(URL as any).createObjectURL = (b: Blob) => { blob = b; return 'blob:x' }
    ;(URL as any).revokeObjectURL = () => {}
    const course = { id: 'co', title: 'Course', subject: 's', intent: { level: 'beginner' }, concepts: [{ id: 'c1', title: 'One' }], sources: [src()] } as unknown as Course
    render(<Book course={course} evidence={[]} demo={false} onBack={() => {}} onOpen={() => {}} />)
    await waitFor(() => expect(screen.getAllByText(/Licence: CC BY/).length).toBe(2))
    fireEvent.click(screen.getByText('Export as Markdown'))
    const text = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(blob!) })
    expect(text).toContain('## Sources')
    expect(text).toContain('Licence: CC BY')
    expect(text).toContain('Lesson Source')
  })
})
