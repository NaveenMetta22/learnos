import { describe, expect, it } from 'vitest'
import { swRoute } from './swroute.ts'
import tsSrc from './swroute.ts?raw'
import swSrc from '../public/sw.js?raw'

const O = 'https://x.test'
describe('swRoute', () => {
  it('caches hashed assets and navigations', () => {
    expect(swRoute({ method: 'GET', url: `${O}/assets/a-1.js` }, O)).toBe('asset')
    expect(swRoute({ method: 'GET', url: `${O}/`, mode: 'navigate' }, O)).toBe('navigate')
  })
  it('never touches api, cross-origin, non-GET or other files', () => {
    expect(swRoute({ method: 'GET', url: `${O}/api/status` }, O)).toBe('ignore')
    expect(swRoute({ method: 'GET', url: `${O}/api` }, O)).toBe('ignore')
    expect(swRoute({ method: 'GET', url: `${O}/api/x`, mode: 'navigate' }, O)).toBe('ignore')
    expect(swRoute({ method: 'POST', url: `${O}/assets/a.js` }, O)).toBe('ignore')
    expect(swRoute({ method: 'GET', url: 'https://www.googleapis.com/assets/a.js' }, O)).toBe('ignore')
    expect(swRoute({ method: 'GET', url: `${O}/healthz` }, O)).toBe('ignore')
    expect(swRoute({ method: 'GET', url: 'not a url' }, O)).toBe('ignore')
  })
  it('sw.js carries the same function body', () => {
    const norm = (s: string) => s.replace(/: (string|SwAction|URL|\{[^}]*\})/g, '').replace(/\s+/g, '')
    const ts = tsSrc.match(/export function swRoute[\s\S]*?\n\}/)![0].replace('export ', '')
    const js = swSrc.match(/function swRoute[\s\S]*?\n\}/)![0]
    const body = (s: string) => norm(s.slice(s.indexOf('{', s.indexOf(')'))))
    expect(body(js)).toBe(body(ts))
  })
})
