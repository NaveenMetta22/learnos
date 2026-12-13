// Small flat JSON schemas for the short structured calls. The lesson call itself stays on JSON mode + the validator in seal.ts.
// Gemini takes them as generationConfig.responseJsonSchema (with responseMimeType application/json); OpenRouter as response_format json_schema.
// Anything a provider rejects falls back to plain JSON mode (see api.ts), so a schema can only help.
export type SchemaKey = 'outline' | 'check' | 'more' | 'compare' | 'repair'
export interface SchemaDef { name: string; strict: boolean; schema: Record<string, unknown> }

const str = { type: 'string' }
const num = { type: 'number' }
// Array caps. Not every provider enforces a schema, so the same numbers are checked in code (seal.ts, repair.ts, api.ts) with these constants.
export const CAPS = { concepts: 80, rungs: 8, itemsPerRung: 12, totalItems: 60, options: 6, patches: 20, prereqs: 12, strs: 12, covered: 120, missing: 80, terms: 12, steps: 20 } as const
const arr = (items: unknown, max: number) => ({ type: 'array', items, maxItems: max })
const strs = arr(str, CAPS.strs)
const obj = (properties: Record<string, unknown>, required: string[], extra = false) => ({ type: 'object', properties, required, additionalProperties: extra })

// Items keep the open shape the validator already checks (options, figure, hints...): only the fields every item has are named.
const item = obj({ id: str, kind: str, type: str, prompt: str, referenceAnswer: str, basedOn: str, options: arr(str, CAPS.options) }, ['kind', 'type', 'prompt'], true)

export const SCHEMAS: Record<SchemaKey, SchemaDef> = {
  outline: {
    name: 'outline', strict: false,
    schema: obj({
      ok: { type: 'boolean' }, clarify: { type: ['string', 'null'] }, options: arr(str, CAPS.options),
      intent: obj({ level: str, stage: str, subject: str, field: str, alsoFields: arr(str, 4), region: str, place: str, topic: str, goal: str }, ['level', 'subject'], true),
      title: str,
      questions: arr(obj({ id: str, ask: str, why: str, options: arr(str, 4), freeText: { type: 'boolean' } }, ['id', 'ask'], true), 3),
      assumed: arr(obj({ id: str, choice: str }, ['id', 'choice']), 12),
      concepts: arr(obj({ id: str, title: str, oneLine: str, term: str, prereqs: arr(str, CAPS.prereqs), outcomes: arr(str, 12), prep: { type: 'boolean' } }, ['id', 'title', 'term', 'prereqs'], true), CAPS.concepts),
    }, ['ok', 'concepts'], true),
  },
  check: {
    name: 'check', strict: true,
    schema: obj({ verdict: { type: 'string', enum: ['correct', 'partly', 'incorrect'] }, met: arr(num, 12), feedback: str }, ['verdict', 'met', 'feedback']),
  },
  more: {
    name: 'more_questions', strict: false,
    schema: obj({ rungs: arr(obj({ rung: num, items: arr(item, CAPS.itemsPerRung) }, ['rung', 'items'], true), CAPS.rungs) }, ['rungs'], true),
  },
  compare: {
    name: 'compare', strict: false,
    schema: obj({
      covered: arr(obj({ theirs: str, ours: str }, ['theirs', 'ours']), CAPS.covered),
      missing: arr(obj({ title: str, oneLine: str, term: str, prereqs: strs, after: str }, ['title', 'term'], true), CAPS.missing),
    }, ['covered', 'missing'], true),
  },
  repair: {
    name: 'repair', strict: false,
    schema: obj({
      patches: arr(
        obj({
          op: { type: 'string', enum: ['addItems', 'replaceItem', 'addWorked', 'replaceFigure', 'addTeachingPart', 'addPractical', 'rewritePart'] },
          rung: num, itemId: str,
          items: arr(item, 4), item, worked: { type: 'object' }, figure: { type: 'object' },
          part: str, idx: num, text: str, derivation: strs, assumptions: strs, why: str, latex: str, terms: arr(obj({ term: str, plain: str }, ['term', 'plain']), 6),
        }, ['op', 'rung'], true),
        CAPS.patches,
      ),
    }, ['patches'], true),
  },
}

// Models that rejected a schema this session: later calls skip it (remembered per model, in memory only).
const refused = new Set<string>()
export const schemaRefused = (model: string) => refused.has(model)
export const refuseSchema = (model: string) => { refused.add(model) }
export const resetRefused = () => refused.clear()
// LEARNOS_SCHEMA=off turns schemas off everywhere.
export const schemasOn = (env: Record<string, string | undefined> = process.env) => String(env.LEARNOS_SCHEMA ?? '').toLowerCase() !== 'off'
// A 400 body that blames the schema or response format (not a token limit).
export const schemaComplaint = (body: string) => /schema|response_format|responseJsonSchema|structured|json_schema|response_mime/i.test(body) && !/max_tokens|max_completion_tokens|context length/i.test(body)

export const geminiSchemaFields = (d: SchemaDef) => ({ responseMimeType: 'application/json', responseJsonSchema: d.schema })
export const openrouterFormat = (d: SchemaDef) => ({ type: 'json_schema', json_schema: { name: d.name, strict: d.strict, schema: d.schema } })
