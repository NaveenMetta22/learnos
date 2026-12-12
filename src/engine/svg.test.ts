import { describe, expect, it } from 'vitest'
import { cleanSvg, parseSvg, svgTexts } from './svg.ts'

const V = 'viewBox="0 0 100 50"'
const wrap = (inner: string, extra = '') => `<svg ${V}${extra}>${inner}</svg>`
// Text node contents are escaped data, so only inspect markup.
const markup = (s: string) => s.replace(/>[^<]*<\/text>/g, '></text>')
const FORBIDDEN = /script|\bon\w+\s*=|href|url\(|javascript|data:|style/i
const safe = (s: string | null) => s === null || !FORBIDDEN.test(markup(s))

const hostile: Record<string, string> = {
  script: wrap('<script>alert(1)</script>'),
  onloadRoot: `<svg ${V} onload="alert(1)"><line x1="0" y1="0" x2="5" y2="5"/></svg>`,
  onclickRect: wrap('<rect x="1" y="1" width="5" height="5" onclick="alert(1)"/>'),
  foreignObject: wrap('<foreignObject><iframe src="x"></iframe></foreignObject>'),
  aXlink: wrap('<a xlink:href="javascript:alert(1)"><text>hi</text></a>'),
  imageHref: wrap('<image href="https://evil.example/x.png"/>'),
  useHref: wrap('<use href="#a"/>'),
  styleEl: wrap('<style>@import "https://evil.example/x.css";</style>'),
  styleAttr: wrap('<rect width="5" height="5" style="fill:url(http://x)"/>'),
  fillUrl: wrap('<rect width="5" height="5" fill="url(#g)"/>'),
  dataUri: wrap('<rect width="5" height="5" data-x="data:text/html,x" fill="data:image/svg+xml,x"/>'),
  doctype: '<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>' + wrap('<text>&b;</text>'),
  cdata: wrap('<text><![CDATA[<script>x</script>]]></text>'),
  numEntity: wrap('<text>&#x3C;script&#x3E;</text>'),
  numEntityDec: wrap('<text>&#60;script</text>'),
  animateHref: wrap('<animate attributeName="href" values="javascript:alert(1)"/>'),
  set: wrap('<set attributeName="onmouseover" to="alert(1)"/>'),
  nested200: wrap('<g>'.repeat(200) + '</g>'.repeat(200)),
  flood: wrap('<circle r="1"/>'.repeat(5000)),
  big100k: wrap('<!-- ' + 'a'.repeat(100000) + ' -->'),
  nanCoord: wrap('<line x1="NaN" y1="0" x2="1" y2="1"/>'),
  infCoord: wrap('<line x1="Infinity" y1="1e999" x2="1" y2="1"/>'),
  dLetters: wrap('<path d="M0 0 L5 5 onload=alert(1)"/>'),
  noViewBox: '<svg><line x1="0" y1="0" x2="1" y2="1"/></svg>',
  upperSvg: '<SVG viewBox="0 0 10 10"></SVG>',
  prefixed: wrap('<svg:script>alert(1)</svg:script>'),
  unclosed: wrap('<g><line x1="0" y1="0" x2="1" y2="1"/>').replace('</svg>', ''),
  mismatched: wrap('<g></text>'),
  longText: wrap(`<text>${'a'.repeat(41)}</text>`),
  manyTexts: wrap('<text>a</text>'.repeat(31)),
  badEntity: wrap('<text>&nbsp;</text>'),
  comment: wrap('<!-- x --><line x1="0" y1="0" x2="1" y2="1"/>'),
  pi: '<?xml version="1.0"?>' + wrap(''),
  nestedSvg: wrap('<svg viewBox="0 0 1 1"></svg>'),
  textChild: wrap('<text><g></g></text>'),
  hugeViewBox: '<svg viewBox="0 0 5000 5000"></svg>',
  trailing: wrap('') + '<script/>',
  text: 'not svg at all',
  nonString: '',
}

describe('hostile input', () => {
  for (const [name, src] of Object.entries(hostile)) {
    it(name, () => {
      const out = cleanSvg(src)
      expect(safe(out)).toBe(true)
    })
  }
  it('structural attacks are rejected outright', () => {
    for (const k of ['script', 'foreignObject', 'aXlink', 'imageHref', 'useHref', 'styleEl', 'doctype', 'cdata',
      'numEntity', 'animateHref', 'set', 'nested200', 'flood', 'big100k', 'noViewBox', 'upperSvg', 'prefixed',
      'unclosed', 'mismatched', 'longText', 'manyTexts', 'nestedSvg', 'textChild', 'hugeViewBox', 'trailing', 'badEntity'])
      expect(cleanSvg(hostile[k]), k).toBeNull()
  })
  it('bad attributes are dropped, not fatal', () => {
    expect(cleanSvg(hostile.onloadRoot)).toBe('<svg viewBox="0 0 100 50"><line x1="0" y1="0" x2="5" y2="5"/></svg>')
    expect(cleanSvg(hostile.onclickRect)).toBe('<svg viewBox="0 0 100 50"><rect x="1" y="1" width="5" height="5"/></svg>')
    expect(cleanSvg(hostile.fillUrl)).toBe('<svg viewBox="0 0 100 50"><rect width="5" height="5"/></svg>')
    expect(cleanSvg(hostile.nanCoord)).toBe('<svg viewBox="0 0 100 50"><line y1="0" x2="1" y2="1"/></svg>')
    expect(cleanSvg(hostile.dLetters)).toBe('<svg viewBox="0 0 100 50"><path/></svg>')
  })
  it('non-strings, NaN viewBox', () => {
    for (const x of [null, undefined, 5, {}, []]) expect(cleanSvg(x)).toBeNull()
    expect(cleanSvg('<svg viewBox="0 0 NaN 10"></svg>')).toBeNull()
    expect(cleanSvg('<svg viewBox="0 0 1e999 10"></svg>')).toBeNull()
  })
  it('limits', () => {
    expect(cleanSvg(wrap('<g>'.repeat(2) + '<line/>' + '</g>'.repeat(2)))).not.toBeNull() // depth 4
    expect(cleanSvg(wrap('<g>'.repeat(3) + '<line/>' + '</g>'.repeat(3)))).toBeNull() // depth 5
    expect(cleanSvg(wrap('<g>'.repeat(3) + '</g>'.repeat(3)))).not.toBeNull()
    expect(cleanSvg(wrap('<circle r="1"/>'.repeat(149)))).not.toBeNull()
    expect(cleanSvg(wrap('<circle r="1"/>'.repeat(150)))).toBeNull()
    expect(cleanSvg(wrap(`<text>${'a'.repeat(40)}</text>`))).not.toBeNull()
  })
})

const resistor = `<svg viewBox="0 0 120 40"><polyline points="0,20 20,20 25,5 35,35 45,5 55,35 65,5 75,35 80,20 100,20" stroke-width="2" fill="none"/><text x="50" y="38" font-size="10" text-anchor="middle">R = 10 &amp; k</text></svg>`
const force = `<svg viewBox="0 0 100 100"><g transform="translate(10, 50)"><line x1="0" y1="0" x2="60" y2="0" stroke-width="2"/><polygon points="60,-5 70,0 60,5"/></g><text x="30" y="40">F &lt; mg</text></svg>`
const axes = `<svg viewBox="0 0 100 100"><line x1="10" y1="90" x2="10" y2="10"/><line x1="10" y1="90" x2="90" y2="90"/><path d="M10 90 L50 50 L90 20" fill="none" stroke-dasharray="4,2"/><text x="5" y="10">y</text><text x="92" y="95">x</text></svg>`

describe('valid samples', () => {
  it('canonical output', () => {
    expect(cleanSvg(resistor)).toBe(
      '<svg viewBox="0 0 120 40"><polyline points="0 20 20 20 25 5 35 35 45 5 55 35 65 5 75 35 80 20 100 20" stroke-width="2" fill="none"/><text x="50" y="38" font-size="10" text-anchor="middle">R = 10 &amp; k</text></svg>')
    expect(cleanSvg(force)).toBe(
      '<svg viewBox="0 0 100 100"><g transform="translate(10 50)"><line x1="0" y1="0" x2="60" y2="0" stroke-width="2"/><polygon points="60 -5 70 0 60 5"/></g><text x="30" y="40">F &lt; mg</text></svg>')
    expect(cleanSvg(axes)).toContain('stroke-dasharray="4 2"')
  })
  it('idempotent, whitespace-tolerant', () => {
    for (const s of [resistor, force, axes, `  \n${axes.replace(/></g, '>\n  <')}\n`]) {
      const c = cleanSvg(s)!
      expect(cleanSvg(c)).toBe(c)
    }
    expect(cleanSvg(`\n ${axes.replace(/></g, '>\n <')} `)).toBe(cleanSvg(axes))
  })
  it('svgTexts', () => {
    expect(svgTexts(parseSvg(resistor)!)).toEqual(['R = 10 & k'])
    expect(svgTexts(parseSvg(axes)!)).toEqual(['y', 'x'])
  })
  it('drops xmlns, normalises numbers', () => {
    expect(cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0,0,1e2,50.0"><circle cx="1.23456" cy="-0" r="2"/></svg>'))
      .toBe('<svg viewBox="0 0 100 50"><circle cx="1.235" cy="0" r="2"/></svg>')
  })
})

describe('fuzz', () => {
  const frags = ['<', '>', '&', '"', "'", '/', '<script>', 'onload="x"', ' href="a"', '<!--', '&#60;', 'url(', ' style="a"',
    'javascript:', 'data:', '</g>', '<g>', '1e999', 'NaN', '=', ' ', '\0', '<text>']
  let seed = 12345
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  it('500 mutations never throw or leak', () => {
    const bases = [resistor, force, axes]
    for (let k = 0; k < 500; k++) {
      let s = bases[k % 3]
      for (let m = 0, n = 1 + rnd(4); m < n; m++) {
        const p = rnd(s.length + 1)
        const op = rnd(3)
        if (op === 0) s = s.slice(0, p) + frags[rnd(frags.length)] + s.slice(p)
        else if (op === 1) s = s.slice(0, p) + s.slice(p + 1 + rnd(5))
        else s = s.slice(0, p) + s.slice(rnd(s.length))
      }
      let out: string | null = null
      expect(() => { out = cleanSvg(s) }).not.toThrow()
      expect(safe(out), s).toBe(true)
      if (out !== null) expect(cleanSvg(out)).toBe(out)
    }
  })
})
