// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AboutLesson from './AboutLesson.tsx'
import Contents from './Contents.tsx'
import Settings from './Settings.tsx'
import Legal from './Legal.tsx'
let courses: any[] = []
vi.mock('../db.ts', async (orig) => ({ ...(await orig<any>()), db: { courses: { toArray: async () => courses } } }))
import { OPEN_CONCEPT_EVENT } from '../api.ts'

const link = (concept: string) => ({ course: 'Braking', concept, result: 'F = ma', extends: 'to air', assumes: ['no wind'] })
const pack = (concept: string): any => ({ id: 'x', title: 'Drag', context: '', needsFirst: [], rungs: [], misconceptions: [], wonder: '', readNext: [], links: [link(concept)] })
const show = (concept: string) => render(<AboutLesson pack={pack(concept)} conceptId="c.a" title="Drag" concepts={[]} needsFirst={[]} buildsOn={[]} onStart={() => {}} />)
const mem = new Map<string, string>()
beforeEach(() => { mem.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('From earlier', () => {
  beforeEach(async () => {
    courses = [{ id: 'old', title: 'Braking', concepts: [{ id: 'old.f', title: 'Force balance', oneLine: '', prereqs: [] }] }]
  })
  it('button opens the earlier concept when it exists', async () => {
    const seen = vi.fn()
    window.addEventListener(OPEN_CONCEPT_EVENT, (e) => seen((e as CustomEvent).detail))
    show('Force balance')
    expect(screen.getByText('From earlier')).toBeTruthy()
    expect(screen.getByText(/Extended here: to air/)).toBeTruthy()
    expect(screen.getByText('no wind')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Braking > Force balance' }))
    expect(seen).toHaveBeenCalledWith({ courseId: 'old', conceptId: 'old.f' })
  })
  it('plain text when the target is missing', async () => {
    show('Gone')
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByText('Braking > Gone')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Braking > Gone' })).toBeNull()
  })
})

describe('linked tag, switch, legal', () => {
  it('Contents tags a linked concept with its title text', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    window.matchMedia = window.matchMedia || ((() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as any)
    const course: any = { id: 'c', title: 'Aero', intent: { field: 'Physics', stage: 'postgrad', level: 'x', subject: 'Physics', region: 'g', topic: 'Aero', goal: 'u' }, concepts: [{ id: 'c.a', title: 'Drag', oneLine: '', prereqs: [], linked: 'Braking > Force balance' }] }
    render(<Contents course={course} evidence={[]} demo={false} onOpen={() => {}} onCourse={() => {}} onBook={() => {}} />)
    const tag = screen.getByText('linked')
    expect(tag.getAttribute('title')).toBe('Covered in Braking > Force balance')
  })
  it('Settings switch writes learnos.link and shows the note', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
    localStorage.removeItem('learnos.link')
    render(<Settings open={true} onClose={() => {}} demo={false} onDemo={() => {}} name="" onName={() => {}} aiLine="" onKeysChanged={() => {}} />)
    const box = screen.getByLabelText('Link new lessons to what I already learned') as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(screen.getByText(/Off sends only the topic\./)).toBeTruthy()
    fireEvent.click(box)
    expect(localStorage.getItem('learnos.link')).toBe('0')
    fireEvent.click(box)
    expect(localStorage.getItem('learnos.link')).toBe('1')
  })
  it('Legal mentions it', async () => {
    const { container } = render(<Legal onClose={() => {}} {...({} as any)} />)
    await waitFor(() => expect(container.textContent).toMatch(/Link new lessons to what I already learned/))
  })
})
