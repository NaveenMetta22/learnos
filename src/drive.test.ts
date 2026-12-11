import { describe, expect, it } from 'vitest'
import { multipartBody } from './drive.ts'

describe('multipartBody', () => {
  it('wraps metadata and file in the boundary', () => {
    const t = multipartBody({ name: 'a' }, '{"x":1}', 'B')
    expect(t.startsWith('--B\r\n')).toBe(true)
    expect(t.endsWith('\r\n--B--')).toBe(true)
    expect(t).toContain('{"name":"a"}')
    expect(t).toContain('\r\n\r\n{"x":1}\r\n')
  })
})
