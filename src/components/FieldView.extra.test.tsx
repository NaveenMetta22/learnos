// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
vi.mock('./Projects.tsx', () => ({ default: () => null }))
import FieldView from './FieldView.tsx'
import type { Course } from '../types.ts'

afterEach(cleanup)
const k = (id: string, extra?: boolean) => ({ id, title: id, oneLine: '', prereqs: [], ...(extra ? { extra } : {}) })
describe('field progress', () => {
  it('"Beyond your course" concepts are not counted', () => {
    const c = { id: 'c1', title: 'C', subject: 'S', field: 'F', concepts: [k('a'), k('b'), k('x', true)], intent: { level: 'l', subject: 'S', place: '', region: 'general' } } as unknown as Course
    render(<FieldView field="F" courses={[c]} evidence={[]} demo={false} onOpenCourse={() => {}} />)
    expect(screen.getByText(/0 of 2 concepts understood/)).toBeTruthy()
  })
})
