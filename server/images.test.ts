import { describe, expect, it } from 'vitest'
import { findImages, imageFromInfo } from './sources.ts'

const rec = (lic: string, over: any = {}) => ({ title: 'File:Test_image.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/x/640px-Test_image.jpg', thumbwidth: 640, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test_image.jpg', extmetadata: { LicenseShortName: { value: lic }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, Artist: { value: '<a href="//x">Jane <b>Doe</b></a> &amp; Co' } }, ...over }] })
describe('commons images', () => {
  it('keeps open licences and strips HTML from the author', () => {
    for (const l of ['CC BY-SA 4.0', 'CC BY 2.0', 'CC0', 'Public domain']) expect(imageFromInfo(rec(l))).not.toBeNull()
    const i = imageFromInfo(rec('CC BY-SA 4.0'))!
    expect(i.author).toBe('Jane Doe & Co')
    expect(i.title).toBe('Test image')
  })
  it('drops other licences, other hosts and plain http', () => {
    for (const l of ['CC BY-NC 4.0', 'CC BY-ND 2.0', 'Fair use', 'All rights reserved', '']) expect(imageFromInfo(rec(l))).toBeNull()
    expect(imageFromInfo(rec('CC0', { thumburl: 'https://evil.example/a.jpg' }))).toBeNull()
    expect(imageFromInfo(rec('CC0', { thumburl: 'http://upload.wikimedia.org/a.jpg' }))).toBeNull()
  })
  it('looks up the lead image with stubbed fetch and caches', async () => {
    let n = 0
    const f = async (u: string) => { n++; return u.includes('en.wikipedia.org') ? { query: { pages: { 1: { pageimage: 'Test_image.jpg' } } } } : { query: { pages: { 2: rec('CC BY 4.0') } } } }
    expect(await findImages('Gravity test', f)).toHaveLength(1)
    await findImages('Gravity test', f)
    expect(n).toBe(2)
    expect(await findImages('No image', async () => ({ query: { pages: { 1: {} } } }))).toEqual([])
  })
})
