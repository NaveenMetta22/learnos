// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import axe from 'axe-core'
import Home from './components/Home.tsx'
import Settings from './components/Settings.tsx'
import { AgeGate } from './components/Legal.tsx'

// Accessibility: axe-core over the first screens a learner meets. Serious and critical findings fail the test.
// Disabled because jsdom has no layout engine and cannot answer them: color-contrast (needs rendered colours) and
// the page-level rules (region, landmark-one-main, page-has-heading-one, bypass) which judge a whole document, not one screen's markup.
const OFF = ['color-contrast', 'region', 'landmark-one-main', 'page-has-heading-one', 'bypass']
async function violations(el: Element) {
  const r = await axe.run(el as HTMLElement, { rules: Object.fromEntries(OFF.map((id) => [id, { enabled: false }])), resultTypes: ['violations'] })
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ gemini: ['…1234', '…5678'], openrouter: { key: '…abcd', model: 'm:free' }, nvidia: null, custom: { key: '…wxyz', host: 'api.example.com', model: 'm' }, search: { provider: 'tavily', key: '…tttt' } }), { status: 200, headers: { 'content-type': 'application/json' } })))
  if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const noop = () => {}
const homeProps: any = {
  courses: [], evidence: [], demo: false, cursor: null, cursorState: null, onContinue: noop, name: '', onOpenField: noop, onOpenCourse: noop, onOpenConcept: noop, onNewCourse: noop,
  onAddToCourse: noop, onTrace: noop, onRename: noop, onArchive: noop, archived: [], onRestore: noop, onDelete: noop,
}

describe('accessibility (axe-core, serious and critical)', () => {
  it('the checker does flag an unnamed button and an unlabelled input (so a pass means something)', async () => {
    const { container } = render(<div><button /><input /></div>)
    const v = await violations(container)
    expect(v.some((x) => x.startsWith('button-name'))).toBe(true)
    expect(v.some((x) => x.startsWith('label'))).toBe(true)
  })
  it('age gate', async () => {
    const { container } = render(<AgeGate onYes={noop} />)
    expect(await violations(container)).toEqual([])
  })
  it('home, empty state with starter cards', async () => {
    const { container } = render(<Home {...homeProps} />)
    expect(container.querySelectorAll('button').length).toBeGreaterThan(0)
    expect(await violations(container)).toEqual([])
  })
  it('settings dialog (open)', async () => {
    const { container } = render(<Settings open={true} onClose={noop} demo={false} onDemo={noop} name="" onName={noop} aiLine="" onKeysChanged={noop} />)
    await waitFor(() => expect(container.querySelector('dialog[open]')).toBeTruthy())
    expect(container.querySelectorAll('input,select,button').length).toBeGreaterThan(5)
    expect(await violations(container)).toEqual([])
  })
})
