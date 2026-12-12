// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MathText from './MathText.tsx'

describe('MathText', () => {
  it('renders $x^2$ with KaTeX', async () => {
    const { container } = render(<MathText text="so $x^2$ here" />)
    await waitFor(() => expect(container.querySelector('.katex')).toBeTruthy())
  })
  it('renders fractions without a literal \\frac', async () => {
    const { container } = render(<MathText text={'$\\frac{1}{2}$'} />)
    await waitFor(() => expect(container.querySelector('.katex')).toBeTruthy())
    expect(container.querySelector('.katex-html')?.textContent).not.toContain('\\frac')
  })
  it('leaves prices as text', () => {
    const { container } = render(<MathText text="costs $5 and $10" />)
    expect(container.textContent).toBe('costs $5 and $10')
    expect(container.querySelector('.katex')).toBeNull()
  })
  it('invalid maths shows plain words, no $ or backslash', () => {
    const { container } = render(<MathText text={'a $\\frac{1$ b'} />)
    expect(container.textContent).not.toMatch(/[$\\]/)
  })
  it('an unknown command shows readable plain text, never raw backslashes', async () => {
    const { container } = render(<MathText text={'speed $\\fracFm{v}{t} + 30\\degree$ ok'} />)
    await new Promise((r) => setTimeout(r, 300))
    expect(container.textContent).not.toContain('\\')
    expect(container.querySelector('.katex')).toBeNull()
  })
  it('renders bmatrix', async () => {
    const { container } = render(<MathText text={'$\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}$'} />)
    await waitFor(() => expect(container.querySelector('.katex')).toBeTruthy())
  })
  it('does not render \\href as a link', async () => {
    const { container } = render(<MathText text={'$\\href{http://x.com}{y}$'} />)
    await new Promise((r) => setTimeout(r, 50))
    expect(container.querySelector('a')).toBeNull()
    expect(screen.queryByText(/http/)).toBeTruthy() // plain fallback text only
  })
  it.each(['$x$', '$V$', '$a + b$', '$P=VI$', '$R1$', '$2x$', '$m/s$', '$x<y$', '$dx$', '$v_0$'])('%s never shows a literal dollar', (m) => {
    const { container } = render(<MathText text={'so ' + m + ' ok'} />)
    expect(container.textContent).not.toContain('$')
  })
  it.each(['costs $5 and $10', 'pay $20 or $30 each', '$5.50 to $7', 'from $1,000 to $2,000', 'save $5-$7', 'ten $9.99 items'])('%s stays text', (m) => {
    const { container } = render(<MathText text={m} />)
    expect(container.textContent).toBe(m)
    expect(container.querySelector('.katex')).toBeNull()
  })
})
