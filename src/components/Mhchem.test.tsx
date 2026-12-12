import { expect, it } from 'vitest'

it('mhchem makes \\ce work in KaTeX', async () => {
  const k = (await import('katex')).default
  await import('katex/contrib/mhchem')
  expect(k.renderToString('\\ce{H2O}', { throwOnError: false })).not.toContain('katex-error')
})
