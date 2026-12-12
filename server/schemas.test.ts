import { beforeEach, describe, expect, it } from 'vitest'
import { CAPS, SCHEMAS, geminiSchemaFields, openrouterFormat, refuseSchema, resetRefused, schemaComplaint, schemaRefused, schemasOn, type SchemaKey } from './schemas.ts'

// Minimal JSON-schema checker for the subset schemas.ts uses (type, enum, required, properties, additionalProperties, items).
function ok(s: any, v: any): boolean {
  if (!s) return true
  const types: string[] = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type]
  const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
  if (types.length && !types.includes(t) && !(t === 'number' && types.includes('integer'))) return false
  if (s.enum && !s.enum.includes(v)) return false
  if (t === 'object') {
    for (const k of s.required ?? []) if (!Object.prototype.hasOwnProperty.call(v, k)) return false
    for (const k of Object.keys(v)) {
      if (s.properties && Object.prototype.hasOwnProperty.call(s.properties, k)) { if (!ok(s.properties[k], v[k])) return false } else if (s.additionalProperties === false) return false
    }
  }
  if (t === 'array' && s.items) return v.every((x: any) => ok(s.items, x))
  return true
}
const item = { id: 'i1', kind: 'core', type: 'text', prompt: 'Q', options: ['a', 'b'] }
const good: Record<SchemaKey, any> = {
  outline: { ok: true, clarify: null, options: [], intent: { level: 'high', subject: 'physics' }, title: 'T', concepts: [{ id: 'c1', title: 'Force', term: 'force', prereqs: [] }] },
  check: { verdict: 'partly', met: [0, 2], feedback: 'close' },
  more: { rungs: [{ rung: 1, items: [item] }] },
  compare: { covered: [{ theirs: 'a', ours: 'b' }], missing: [{ title: 'X', term: 'x' }] },
  repair: { patches: [{ op: 'addItems', rung: 1, items: [item] }, { op: 'addTeachingPart', rung: 0, part: 'text', terms: [{ term: 'a', plain: 'b' }] }] },
}
const keys = Object.keys(SCHEMAS) as SchemaKey[]

describe('schemas: accept real shapes', () => {
  it('covers every key', () => expect(keys.sort()).toEqual(['check', 'compare', 'more', 'outline', 'repair']))
  for (const k of keys) it(`${k} accepts a good payload`, () => expect(ok(SCHEMAS[k].schema, good[k])).toBe(true))
})

describe('schemas: reject hostile payloads', () => {
  for (const k of keys) {
    const req: string[] = (SCHEMAS[k].schema as any).required
    it(`${k} rejects non-objects and each missing required field`, () => {
      for (const bad of [null, 'x', 5, [], undefined]) expect(ok(SCHEMAS[k].schema, bad as any)).toBe(false)
      for (const r of req) { const p = { ...good[k] }; delete p[r]; expect(ok(SCHEMAS[k].schema, p), r).toBe(false) }
    })
    it(`${k} rejects a wrong type for each required field`, () => {
      for (const r of req) expect(ok(SCHEMAS[k].schema, { ...good[k], [r]: { x: 1 } }) && ok(SCHEMAS[k].schema, { ...good[k], [r]: 12345 }), r).toBe(false)
    })
  }
  it('check rejects an unknown verdict, extra keys and non-numeric met', () => {
    const s = SCHEMAS.check.schema
    expect(ok(s, { ...good.check, verdict: 'maybe' })).toBe(false)
    expect(ok(s, { ...good.check, extra: 1 })).toBe(false)
    expect(ok(s, { ...good.check, met: ['0'] })).toBe(false)
  })
  it('repair rejects an unknown op', () => expect(ok(SCHEMAS.repair.schema, { patches: [{ op: 'deleteRung', rung: 1 }] })).toBe(false))
  it('prototype keys do not satisfy required fields (own-property check)', () => {
    const evil = JSON.parse('{"__proto__":{"verdict":"correct","met":[],"feedback":"x"}}')
    expect(ok(SCHEMAS.check.schema, evil)).toBe(false)
    expect(({} as any).verdict).toBeUndefined()
  })
  it('the strict check schema forbids extra keys at the top level (no open __proto__/constructor)', () => {
    expect((SCHEMAS.check.schema as any).additionalProperties).toBe(false)
    expect(ok(SCHEMAS.check.schema, { ...good.check, constructor: {} })).toBe(false)
  })
  it('arrays carry maxItems caps (the same numbers are enforced in code: seal.ts, repair.ts, api.ts)', () => {
    const j = JSON.stringify(SCHEMAS)
    expect(j).toMatch(/"maxItems":80/) // concepts
    expect(j).toMatch(/"maxItems":12/) // items per rung
    expect(j).toMatch(/"maxItems":6/) // options
    expect(j).toMatch(/"maxItems":20/) // patches
    expect(CAPS.concepts).toBe(80)
    expect(CAPS.itemsPerRung).toBe(12)
    expect(CAPS.patches).toBe(20)
  })
})

describe('schemas: provider helpers', () => {
  beforeEach(resetRefused)
  it('wraps for Gemini and OpenRouter', () => {
    expect(geminiSchemaFields(SCHEMAS.check)).toEqual({ responseMimeType: 'application/json', responseJsonSchema: SCHEMAS.check.schema })
    expect(openrouterFormat(SCHEMAS.check)).toEqual({ type: 'json_schema', json_schema: { name: 'check', strict: true, schema: SCHEMAS.check.schema } })
  })
  it('remembers a refusing model and resets', () => { expect(schemaRefused('m')).toBe(false); refuseSchema('m'); expect(schemaRefused('m')).toBe(true); expect(schemaRefused('n')).toBe(false); resetRefused(); expect(schemaRefused('m')).toBe(false) })
  it('LEARNOS_SCHEMA=off disables', () => { expect(schemasOn({})).toBe(true); expect(schemasOn({ LEARNOS_SCHEMA: 'OFF' })).toBe(false); expect(schemasOn({ LEARNOS_SCHEMA: 'on' })).toBe(true) })
  it('schemaComplaint blames schemas but not token limits', () => {
    expect(schemaComplaint('Invalid response_format json_schema')).toBe(true)
    expect(schemaComplaint('max_tokens too large for schema')).toBe(false)
    expect(schemaComplaint('rate limited')).toBe(false)
  })
})
