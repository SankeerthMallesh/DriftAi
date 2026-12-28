/**
 * JSON Schema for one builder turn, used for grammar-constrained decoding in WebLLM (xgrammar):
 * the model can only emit tokens that keep the output inside this shape. This makes even small
 * models produce parseable turns. It is NOT a substitute for validation: document.ts still checks
 * every field, section-specific rules, ids, links and data constraints afterwards.
 */
import { LIMITS } from '../contracts.ts'
import { LOGO_MARKS, LOGO_SHAPES, LOGO_TONES } from './logo.ts'
import { STYLES } from './theme.ts'
import { CORNERS, DENSITIES, DISPLAYS, EXTRA_LIMITS, ILLUSTRATIONS, KIND_RULES, PALETTES, QUESTION_LIMITS, SECTION_KINDS } from './document.ts'

const ACCENT = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }
const text = (max: number) => ({ type: 'string', minLength: 1, maxLength: max })
const id = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,31}$' }

const theme = {
  type: 'object',
  properties: {
    palette: { enum: [...PALETTES] },
    display: { enum: [...DISPLAYS] },
    density: { enum: [...DENSITIES] },
    corners: { enum: [...CORNERS] },
    style: { enum: [...STYLES] },
    accent: ACCENT,
  },
  required: ['palette', 'display', 'density', 'corners'],
  additionalProperties: false,
}

const logo = {
  type: 'object',
  properties: { mark: { enum: [...LOGO_MARKS] }, shape: { enum: [...LOGO_SHAPES] }, tone: { enum: [...LOGO_TONES] } },
  required: ['mark', 'shape', 'tone'],
  additionalProperties: false,
}

const ART = { enum: [...ILLUSTRATIONS] }
const PRICE = { type: 'string', pattern: '^(?:[$€£] ?[0-9]{1,6}(?:[.,][0-9]{1,2})?|Free)$' }
const itemsOf = (min: number, max: number, fields: readonly string[], required: readonly string[]) => {
  const properties: Record<string, unknown> = { title: text(LIMITS.maxItemTitle), body: text(LIMITS.maxItemBody) }
  if (fields.includes('art')) properties.art = ART
  if (fields.includes('tag')) properties.tag = text(EXTRA_LIMITS.tag)
  if (fields.includes('price')) properties.price = PRICE
  if (fields.includes('unit')) properties.unit = text(EXTRA_LIMITS.unit)
  if (fields.includes('photo')) properties.photo = text(EXTRA_LIMITS.photo)
  return { type: 'array', minItems: min, maxItems: max, items: { type: 'object', properties, required: ['title', 'body', ...required], additionalProperties: false } }
}
const link = { type: 'object', properties: { label: text(LIMITS.maxLinkLabel), targetId: id }, required: ['label', 'targetId'], additionalProperties: false }

/** One schema per section kind, built from the same KIND_RULES the validator uses, so the
 *  grammar only lets the model write fields that kind allows (and requires what it needs). */
const sectionFor = (kind: (typeof SECTION_KINDS)[number]) => {
  const r = KIND_RULES[kind]
  const properties: Record<string, unknown> = { id, kind: { const: kind }, heading: text(LIMITS.maxHeading), layout: { enum: r.layouts } }
  const required = ['id', 'kind', 'heading', 'layout']
  if (r.body !== 'none') properties.body = text(LIMITS.maxBody)
  if (r.body === 'required') required.push('body')
  if (r.items) properties.items = itemsOf(r.items[0], r.items[1], r.itemFields, r.itemRequired)
  properties.eyebrow = text(EXTRA_LIMITS.eyebrow)
  if (r.art) {
    properties.art = ART
    properties.photo = text(EXTRA_LIMITS.photo)
  }
  if (r.items && r.items[0] > 0) required.push('items')
  if (r.link !== 'none') properties.link = link
  if (r.link === 'required') required.push('link')
  if (r.artwork) properties.artwork = { enum: r.artwork }
  if (kind === 'gallery') required.push('artwork')
  return { type: 'object', properties, required, additionalProperties: false }
}
const section = { anyOf: SECTION_KINDS.map(sectionFor) }

/** One flat section shape for every kind. Used when a site already exists: that schema nests
 *  sections twice (new sections in edits, and starting over), and the per-kind version made the
 *  grammar too large for xgrammar on a real GPU ("GrammarMatcherInitError ... Aborted()").
 *  The tidy-up and the validator still apply every per-kind rule afterwards. */
const anySection = {
  type: 'object',
  properties: {
    id,
    kind: { enum: [...SECTION_KINDS] },
    heading: text(LIMITS.maxHeading),
    layout: { enum: [...new Set(SECTION_KINDS.flatMap(k => KIND_RULES[k].layouts))] },
    body: text(LIMITS.maxBody),
    items: itemsOf(0, LIMITS.maxItems, ['art', 'tag', 'price', 'unit', 'photo'], []),
    photo: text(EXTRA_LIMITS.photo),
    link,
    eyebrow: text(EXTRA_LIMITS.eyebrow),
    art: ART,
    artwork: { enum: [...new Set(SECTION_KINDS.flatMap(k => KIND_RULES[k].artwork ?? []))] },
  },
  required: ['id', 'kind', 'heading', 'layout'],
  additionalProperties: false,
}

const documentWith = (sectionSchema: unknown) => ({
  type: 'object',
  properties: {
    schemaVersion: { const: 1 },
    name: text(LIMITS.maxName),
    purpose: text(LIMITS.maxPurpose),
    theme,
    logo,
    highlights: { type: 'array', maxItems: EXTRA_LIMITS.maxHighlights, items: text(EXTRA_LIMITS.highlight) },
    page: {
      type: 'object',
      properties: {
        id,
        title: text(LIMITS.maxTitle),
        description: text(LIMITS.maxDescription),
        sections: { type: 'array', minItems: LIMITS.minSections, maxItems: LIMITS.maxSections, items: sectionSchema },
      },
      required: ['id', 'title', 'description', 'sections'],
      additionalProperties: false,
    },
  },
  required: ['schemaVersion', 'name', 'purpose', 'theme', 'page'],
  additionalProperties: false,
})

const assumptions = { type: 'array', maxItems: LIMITS.maxAssumptions, items: text(LIMITS.maxAssumptionLength) }

const editWith = (section: unknown) => ({
  anyOf: [
    { type: 'object', properties: { op: { const: 'replaceText' }, targetId: id, field: { enum: ['heading', 'body'] }, value: text(LIMITS.maxBody) }, required: ['op', 'targetId', 'field', 'value'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'setTheme' }, theme }, required: ['op', 'theme'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'setLogo' }, logo }, required: ['op', 'logo'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'insertSection' }, afterId: { anyOf: [id, { type: 'null' }] }, section }, required: ['op', 'afterId', 'section'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'moveSection' }, targetId: id, afterId: { anyOf: [id, { type: 'null' }] } }, required: ['op', 'targetId', 'afterId'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'removeSection' }, targetId: id }, required: ['op', 'targetId'], additionalProperties: false },
    { type: 'object', properties: { op: { const: 'setPhoto' }, targetId: id, item: { anyOf: [text(LIMITS.maxHeading), { type: 'null' }] }, value: text(EXTRA_LIMITS.photo) }, required: ['op', 'targetId', 'item', 'value'], additionalProperties: false },
  ],
})

const turnKinds = (sectionSchema: unknown) => ({
  create: { type: 'object', properties: { kind: { const: 'create' }, document: documentWith(sectionSchema), assumptions }, required: ['kind', 'document', 'assumptions'], additionalProperties: false },
  edit: { type: 'object', properties: { kind: { const: 'edit' }, operations: { type: 'array', minItems: 1, maxItems: LIMITS.maxEdits, items: editWith(sectionSchema) }, assumptions }, required: ['kind', 'operations', 'assumptions'], additionalProperties: false },
  answer: { type: 'object', properties: { kind: { const: 'answer' }, reply: text(LIMITS.maxReply), evidenceNodeIds: { type: 'array', maxItems: 12, items: id } }, required: ['kind', 'reply', 'evidenceNodeIds'], additionalProperties: false },
  clarify: { type: 'object', properties: { kind: { const: 'clarify' }, question: text(LIMITS.maxQuestion), questions: { type: 'array', minItems: 1, maxItems: QUESTION_LIMITS.count, items: { type: 'object', properties: { ask: text(QUESTION_LIMITS.ask), options: { type: 'array', maxItems: QUESTION_LIMITS.options, items: text(QUESTION_LIMITS.option) } }, required: ['ask', 'options'], additionalProperties: false } } }, required: ['kind', 'question'], additionalProperties: false },
  unsupported: { type: 'object', properties: { kind: { const: 'unsupported' }, reason: text(LIMITS.maxReply) }, required: ['kind', 'reason'], additionalProperties: false },
})

/**
 * Schema for the turns that make sense right now: with no site yet the model may only create,
 * clarify, chat or decline; with a site it may edit, answer, clarify, decline, or (start over) create.
 */
export function builderTurnSchema(hasSite: boolean): string {
  // New site: the strict per-kind grammar. Existing site: the flat section shape (see anySection).
  const k = turnKinds(hasSite ? anySection : section)
  const kinds = hasSite ? [k.edit, k.answer, k.clarify, k.unsupported, k.create] : [k.create, k.clarify, k.answer, k.unsupported]
  return JSON.stringify({ anyOf: kinds })
}

/** What a turn may do. 'edit': change the site or talk about it. 'restart': also start over. 'headline': only the main headline. */
export type TurnShape = 'new' | 'edit' | 'restart' | 'headline'

const shapes = new Map<string, boolean>()
/**
 * The smallest format that covers this turn. With a site open the full format repeats every section
 * twice, and on a real GPU that made the device model's format engine give up, after which replies
 * came back with stray brackets. A follow-up that isn't "start over" can't create a site anyway
 * (builder.ts refuses it), and a headline change needs one operation on one section.
 */
export function turnSchemaFor(shape: TurnShape, heroId = 'hero'): string {
  let schema: string
  if (shape === 'new' || shape === 'restart') schema = builderTurnSchema(shape === 'restart')
  else if (shape === 'headline') {
    const op = { type: 'object', properties: { op: { const: 'replaceText' }, targetId: { const: heroId }, field: { const: 'heading' }, value: text(LIMITS.maxHeading) }, required: ['op', 'targetId', 'field', 'value'], additionalProperties: false }
    schema = JSON.stringify({ type: 'object', properties: { kind: { const: 'edit' }, operations: { type: 'array', minItems: 1, maxItems: 1, items: op }, assumptions }, required: ['kind', 'operations', 'assumptions'], additionalProperties: false })
  } else {
    const k = turnKinds(anySection)
    schema = JSON.stringify({ anyOf: [k.edit, k.answer, k.clarify, k.unsupported] })
  }
  if (shapes.size > 32) shapes.clear()
  shapes.set(schema, shape !== 'new')
  return schema
}

/** Whether a site was open for the turn this format was made for. undefined: not a site format. */
export function schemaHasSite(schema: string | undefined): boolean | undefined {
  if (!schema) return undefined
  return shapes.get(schema) ?? (schema === builderTurnSchema(true) ? true : schema === builderTurnSchema(false) ? false : undefined)
}
