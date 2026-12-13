/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
// Declarations of every rule whose selector list contains exactly this selector.
const decls = (sel: string): string[] => {
  const out: string[] = []
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].split(',').map((s: string) => s.trim()).includes(sel)) out.push(m[2])
  return out
}
const has = (sel: string, re: RegExp) => decls(sel).some((d) => re.test(d))

describe('layout rules in style.css', () => {
  it('html has min-width 768px', () => expect(has('html', /min-width:\s*768px/)).toBe(true))
  it('controls keep a 44px touch height', () => {
    for (const s of ['.opt', 'button.link', '.chipbtn', '.starters button', ':where(details:not(.contents)) > summary', '.brand']) expect(has(s, /min-height:\s*(44px|var\(--touch\))/), s).toBe(true)
    expect(css).toMatch(/--touch:\s*44px/) // the one place the tap size lives
    expect(css).toMatch(/min-height:\s*var\(--touch\);\s*padding:\s*var\(--pad-field\)/) // text inputs
    expect(css).toMatch(/--pad-field:\s*10px var\(--s3\)/)
    expect(css).not.toMatch(/button[^{]*\{[^}]*min-height:\s*(2\d|3\d|40)px/) // no button rule may shrink below the token
  })
  it('radio and checkbox are 16px, fixed, no stretch', () => {
    const d = decls("input[type='checkbox'], input[type='radio']".split(',')[0].trim())
    expect(d.some((x) => /width:\s*16px/.test(x) && /height:\s*16px/.test(x) && /flex:\s*none/.test(x))).toBe(true)
    expect(has("input[type='radio']", /width:\s*16px/)).toBe(true)
  })
  it('.opt > input has margin 0 (plus the centring offset) and the option row is a flex row', () => {
    expect(has('.opt > input', /margin:\s*0\.2em 0 0|margin:\s*0\b/)).toBe(true)
    expect(has('.opt', /display:\s*flex/)).toBe(true)
  })
  it('.nsteps (worked numerical) is a plain numbered list, and the old progress-dot strip (.steps) is gone for good', () => {
    const n = decls('.nsteps').join(';')
    expect(n).not.toMatch(/display:\s*(inline-)?flex/)
    expect(n).not.toMatch(/height:\s*10px/)
    expect(decls('.nsteps li').join(';')).not.toMatch(/height:\s*10px|flex:\s*1/)
    expect(css).not.toMatch(/\.steps\b/) // the step pills are the one place progress is shown
  })
  it('text sizes come from tokens: no font-size or font literal outside :root, print and the h1 clamp', () => {
    const rest = css.replace(/:root\s*\{[^}]*\}/g, '').replace(/@media print\s*\{[\s\S]*?\n\}/, '').replace('1.95rem', '')
    expect(rest.match(/font-size:\s*[\d.]+(rem|px)|font:[^;}]*[\d.]+(rem|px)/g)).toBeNull()
  })
})

describe('small screens', () => {
  it('only real phones get the full-screen notice (under 600px, or a coarse-pointer device under 600px)', () => {
    expect(css).toMatch(/@media \(max-width:\s*599\.98px\),\s*\(pointer:\s*coarse\) and \(max-device-width:\s*599\.98px\)\s*\{[\s\S]*#root\s*\{\s*display:\s*none/)
    expect(css).not.toMatch(/@media \(max-width:\s*767\.98px\)\s*\{[^@]*#root\s*\{\s*display:\s*none/)
    expect(has('.smallscreen[hidden]', /position:\s*fixed;\s*inset:\s*0/)).toBe(true)
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    expect(html).toContain('LearnOS needs a tablet, laptop or desktop screen. It is not made for phones.')
  })
  it('600-767px gets a one-column fallback without sideways scroll; 768px stays the designed width', () => {
    expect(css).toMatch(/@media \(max-width:\s*767\.98px\)\s*\{[^@]*html\s*\{[^}]*min-width:\s*0;[^}]*overflow-x:\s*hidden/)
    expect(css).toMatch(/@media \(max-width:\s*767\.98px\)\s*\{[^@]*\.wrap\.docs\s*\{[^}]*minmax\(0, 1fr\)/)
    expect(has('html', /min-width:\s*768px/)).toBe(true)
  })
})
