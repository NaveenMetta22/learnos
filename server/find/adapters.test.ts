import { describe, expect, it } from 'vitest'
import * as A from './adapters.ts'
import { UA } from './cache.ts'
import { gate, mapLicence } from './licence.ts'
import { linkOnlyUrls } from './linkonly.ts'
import { envWith } from './fx.ts'

describe('licence mapping', () => {
  it('maps codes, urls and long names; unclear is unknown', () => {
    expect(mapLicence('cc-by').code).toBe('CC BY')
    expect(mapLicence('cc by-nc').code).toBe('CC BY-NC')
    expect(mapLicence('https://creativecommons.org/licenses/by-nc-sa/4.0/').code).toBe('CC BY-NC-SA')
    expect(mapLicence('https://creativecommons.org/licenses/by-sa/4.0/').code).toBe('CC BY-SA')
    expect(mapLicence('CC BY-ND').code).toBe('CC BY-ND')
    expect(mapLicence('Creative Commons Attribution License').code).toBe('CC BY')
    expect(mapLicence('https://creativecommons.org/publicdomain/zero/1.0/').code).toBe('CC0')
    expect(mapLicence('https://www.elsevier.com/tdm/userlicense/1.0/').code).toBe('publisher')
    expect(mapLicence(null).code).toBe('unknown')
    expect(mapLicence('weird').code).toBe('unknown')
  })
})

describe('adapters', () => {
  it('openalex: rebuilds the abstract, maps licence, one sentence unless CC', async () => {
    const env = envWith('openalex.json')
    const r = await A.openalex('entropy', env)
    expect(env.urls[0]).toContain('filter=is_oa:true')
    expect(env.urls[0]).toContain('is_retracted:false')
    expect(env.urls[0]).not.toContain('api_key')
    expect(env.headers[0]['user-agent']).toBe(UA)
    expect(r[0]).toMatchObject({ key: 'openalex:W111', kind: 'paper', licence: { code: 'CC BY' }, url: 'https://example.org/entropy-paper', pdfUrl: 'https://example.org/entropy.pdf', year: 2019, doi: '10.1234/entropy.1' })
    expect(r[0].extract).toContain('Entropy measures the number of microstates.')
    expect(r[0].extract).toContain('isolated system.')
    expect(r[1].licence.code).toBe('unknown')
    expect(r[1].extract).toBe('Heat engines convert heat into work using a cycle.')
    expect(r[2]).toMatchObject({ kind: 'oa-book', licence: { code: 'CC BY-NC-SA' } })
    expect(r[2].extract).toBeUndefined()
  })
  it('openalex: key goes in the request only; books filter', async () => {
    const env = envWith('openalex.json', { keys: { openalex: 'k-secret' } })
    await A.openalexBooks('entropy', env)
    expect(env.urls[0]).toContain('type:book')
    expect(env.urls[0]).toContain('api_key=k-secret')
  })
  it('open textbook library: param q, per-book licence', async () => {
    const env = envWith('opentextbooks.json')
    const r = await A.openTextbooks('thermodynamics', env)
    expect(env.urls[0]).toContain('textbooks.json?q=thermodynamics')
    expect(r[0]).toMatchObject({ kind: 'textbook', licence: { code: 'CC BY-NC-SA' }, publisher: 'Open Press', authors: ['Carol Carnot'] })
    expect(r[1].licence.code).toBe('CC BY')
    expect(r[1].url).toBe('https://open.umn.edu/opentextbooks/textbooks/102')
  })
  it('openstax: catalogue parsed (retired dropped), matched locally', async () => {
    const env = envWith('openstax.json')
    const all = await A.openstaxCatalogue(env)
    expect(all).toHaveLength(2)
    expect(all[0]).toMatchObject({ kind: 'textbook', licence: { code: 'CC BY' }, publisher: 'OpenStax', url: 'https://openstax.org/details/books/university-physics-volume-2' })
    expect(all[0].extract).not.toContain('<p>')
    const m = await A.openstax('entropy thermodynamics', env)
    expect(m.map((s) => s.title)).toEqual(['University Physics Volume 2'])
    expect(await A.openstax('quantum chromodynamics', env)).toEqual([])
  })
  it('arxiv: parses Atom, abstract page link only, no pdf, one sentence', async () => {
    const r = await A.arxiv('entropy', envWith('arxiv.xml'))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ key: 'arxiv:2101.00001', url: 'https://arxiv.org/abs/2101.00001', title: 'Entropy production & fluctuation theorems', authors: ['Eve Entropy', 'Frank Fluct'], year: 2021 })
    expect(r[0].pdfUrl).toBeUndefined()
    expect(r[0].extract).toBe('We study entropy production in small systems.')
  })
  it('crossref: licence from licence url; publisher licence trims to a sentence', async () => {
    const env = envWith('crossref.json')
    const r = await A.crossref('heat', env)
    expect(env.urls[0]).not.toContain('mailto')
    expect(r[0]).toMatchObject({ licence: { code: 'CC BY' }, year: 2017, authors: ['Hal Heat'], doi: '10.1111/heat.2' })
    expect(r[0].extract).toBe('Thin films conduct heat differently. We measure conductivity.')
    expect(r[1]).toMatchObject({ kind: 'book-record', licence: { code: 'publisher' } })
  })
  it('doaj', async () => {
    const r = await A.doaj('entropy', envWith('doaj.json'))
    expect(r[0]).toMatchObject({ provider: 'doaj', licence: { code: 'CC BY' }, url: 'https://journal.example/entropy-sim', doi: '10.3333/sim.1', year: 2018 })
  })
  it('europepmc: per-article licence; missing is unknown with one sentence', async () => {
    const env = envWith('europepmc.json')
    const r = await A.europepmc('protein', env)
    expect(decodeURIComponent(env.urls[0])).toContain('OPEN_ACCESS:y')
    expect(r[0].licence.code).toBe('CC BY-NC')
    expect(r[1].licence.code).toBe('unknown')
    expect(r[1].extract).toBe('A study of enzymes.')
  })
  it('openlibrary: metadata only, book-record', async () => {
    const r = await A.openlibrary('thermodynamics', envWith('openlibrary.json'))
    expect(r[0]).toMatchObject({ kind: 'book-record', isbn: '0073398179', url: 'https://openlibrary.org/works/OL1W' })
    expect(r[0].extract).toBeUndefined()
  })
  it('wikibooks: CC BY-SA, tags stripped, section', async () => {
    const r = await A.wikibooks('entropy', envWith('wikibooks.json'))
    expect(r[0]).toMatchObject({ kind: 'oa-book', licence: { code: 'CC BY-SA' }, title: 'Thermodynamics', section: 'Entropy', url: 'https://en.wikibooks.org/wiki/Thermodynamics/Entropy' })
    expect(r[0].extract).toBe('Entropy is a measure of disorder in a system.')
  })
  it('keyed providers are off without a key and on with one', async () => {
    for (const [fn, file, keys] of [[A.core, 'core.json', { core: 'k' }], [A.springer, 'springer.json', { springer: 'k' }], [A.semanticScholar, 'semanticscholar.json', { semanticScholar: 'k' }]] as const) {
      const off = envWith(file)
      expect(await fn('x', off)).toEqual([])
      expect(off.urls).toEqual([])
      const on = envWith(file, { keys })
      const r = await fn('x', on)
      expect(r).toHaveLength(1)
      expect(on.urls).toHaveLength(1)
    }
    const s2 = await A.semanticScholar('x', envWith('semanticscholar.json', { keys: { semanticScholar: 'k' } }))
    expect(s2[0].licence.code).toBe('CC BY')
    const core = await A.core('x', envWith('core.json', { keys: { core: 'k' } }))
    expect(core[0].url).toBe('https://core.ac.uk/works/777')
    expect(core[0].pdfUrl).toBeUndefined()
  })
  it('garbage responses give an empty list, never a throw', async () => {
    const env = envWith('openlibrary.json', { fetchJson: async () => ({ weird: 1 }), fetchText: async () => 'nope' })
    for (const f of [A.openalex, A.openTextbooks, A.crossref, A.doaj, A.europepmc, A.openlibrary, A.wikibooks, A.arxiv]) expect(await f('x', env)).toEqual([])
  })
})

describe('licence gate', () => {
  it('NC excluded only when allowNc is false; publisher/unknown trimmed to one sentence', async () => {
    const list = [...(await A.openalex('e', envWith('openalex.json'))), ...(await A.europepmc('p', envWith('europepmc.json')))]
    expect(gate(list, true).some((s) => s.licence.code === 'CC BY-NC-SA')).toBe(true)
    const off = gate(list, false)
    expect(off.some((s) => s.licence.code === 'CC BY-NC' || s.licence.code === 'CC BY-NC-SA')).toBe(false)
    const long = { ...list[1], extract: 'First sentence here is enough. Second sentence should vanish.' }
    expect(gate([long], true)[0].extract).toBe('First sentence here is enough.')
  })
  it('extract capped at 600 chars even for CC', () => {
    const big = gate([{ id: '', key: 'k:1', provider: 'k', kind: 'paper', title: 't', authors: [], url: 'https://a.b/', licence: { code: 'CC BY' }, extract: 'word '.repeat(400), score: 0, fetched: '' }], true)
    expect(big[0].extract!.length).toBeLessThanOrEqual(600)
  })
})

describe('link-only providers', () => {
  it('builds encoded search urls and nothing else', () => {
    const l = linkOnlyUrls('entropy & heat')
    expect(l.map((x) => x.provider)).toEqual(['libretexts', 'oapen', 'doab', 'researchgate', 'gutenberg', 'ocw', 'googlebooks', 'wiktionary'])
    expect(l.every((x) => x.url.startsWith('https://') && x.url.includes('entropy%20%26%20heat'))).toBe(true)
  })
})
