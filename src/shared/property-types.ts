import { splitItems, type Field } from './frontmatter'

/**
 * What a property is, as the panel shows and edits it - Notion's types, kept
 * the Obsidian way: the value in the note is plain YAML whatever its type, and
 * the type itself is the vault's (`.recto/properties.json`, or Obsidian's own
 * `.obsidian/types.json`), one per property name, as Obsidian has it.
 *
 * A property with no type set takes one from its value (`kindFromValue`).
 */
export type PropertyKind = 'text' | 'number' | 'checkbox' | 'date' | 'list' | 'link' | 'url' | 'email' | 'select' | 'multi' | 'status'

export const KINDS: readonly { kind: PropertyKind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text', icon: 'type' },
  { kind: 'number', label: 'Number', icon: 'hash' },
  { kind: 'checkbox', label: 'Checkbox', icon: 'square-check' },
  { kind: 'date', label: 'Date', icon: 'calendar' },
  { kind: 'list', label: 'List', icon: 'tags' },
  { kind: 'link', label: 'Note link', icon: 'link' },
  { kind: 'url', label: 'URL', icon: 'globe' },
  { kind: 'email', label: 'Email', icon: 'at-sign' },
  { kind: 'select', label: 'Select', icon: 'circle-chevron-down' },
  { kind: 'multi', label: 'Multi-select', icon: 'list-checks' },
  { kind: 'status', label: 'Status', icon: 'loader' },
]

export const kindInfo = (kind: PropertyKind): (typeof KINDS)[number] => KINDS.find((k) => k.kind === kind)!

/** The property shown under the title, not as a row. */
export const DESCRIPTION_KEY = 'description'

/** The colours an option can have, as Notion has them. */
export const OPTION_COLOURS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const
export type OptionColour = (typeof OPTION_COLOURS)[number]

/** Where a status option stands, as Notion groups them. */
export type StatusGroup = 'todo' | 'doing' | 'done'
export const STATUS_GROUPS: readonly { group: StatusGroup; label: string }[] = [
  { group: 'todo', label: 'To do' },
  { group: 'doing', label: 'In progress' },
  { group: 'done', label: 'Complete' },
]

/** One value a select, multi-select or status property offers; `group` for a status. */
export type PropertyOption = { name: string; colour: OptionColour; group?: StatusGroup }

/** What a status starts with, before any of its own are made. */
export const STATUS_DEFAULTS: readonly PropertyOption[] = [
  { name: 'Not started', colour: 'gray', group: 'todo' },
  { name: 'In progress', colour: 'blue', group: 'doing' },
  { name: 'Done', colour: 'green', group: 'done' },
]

/**
 * The vault's settings for properties: the type chosen for each property name,
 * and the options of each select, multi-select and status - for every note, as
 * Notion keeps a database's options in one place.
 */
export type PropertySettings = {
  types: Record<string, PropertyKind>
  options: Record<string, PropertyOption[]>
  /** Property names left out of the panel, in every note (still in the files). */
  hidden: string[]
  /** Properties with no value left out of the panel. */
  hideEmpty: boolean
}

const isColour = (value: unknown): value is OptionColour => typeof value === 'string' && (OPTION_COLOURS as readonly string[]).includes(value)
const isGroup = (value: unknown): value is StatusGroup => value === 'todo' || value === 'doing' || value === 'done'

const isKind = (value: unknown): value is PropertyKind => typeof value === 'string' && KINDS.some((k) => k.kind === value)

/** `.recto/properties.json` as read: anything unknown left out. */
export function coerceSettings(raw: unknown): PropertySettings {
  const types: Record<string, PropertyKind> = {}
  const options: Record<string, PropertyOption[]> = {}
  const root = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const record = root['types']
  if (record !== null && typeof record === 'object')
    for (const [key, kind] of Object.entries(record as Record<string, unknown>)) if (isKind(kind)) types[key] = kind
  const lists = root['options']
  if (lists !== null && typeof lists === 'object')
    for (const [key, list] of Object.entries(lists as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const kept: PropertyOption[] = []
      for (const item of list) {
        if (item === null || typeof item !== 'object') continue
        const { name, colour, group } = item as Record<string, unknown>
        if (typeof name !== 'string' || name.trim() === '' || kept.some((o) => o.name === name)) continue
        kept.push({ name, colour: isColour(colour) ? colour : 'gray', ...(isGroup(group) ? { group } : {}) })
      }
      options[key] = kept
    }
  const hidden = Array.isArray(root['hidden']) ? [...new Set((root['hidden'] as unknown[]).filter((k): k is string => typeof k === 'string' && k !== ''))] : []
  return { types, options, hidden, hideEmpty: root['hideEmpty'] === true }
}

/** A property's options: its own, else - for a status - the three it starts with. */
export const optionsOf = (key: string, kind: PropertyKind, options: Readonly<Record<string, PropertyOption[]>>): readonly PropertyOption[] =>
  options[key] ?? (kind === 'status' ? STATUS_DEFAULTS : [])

/** The colour a new option takes: the first not yet used, round again once all are. */
export function nextColour(existing: readonly PropertyOption[]): OptionColour {
  const free = OPTION_COLOURS.filter((c) => c !== 'gray').find((c) => !existing.some((o) => o.colour === c))
  return free ?? OPTION_COLOURS[(existing.length % (OPTION_COLOURS.length - 1)) + 1]!
}

/** The values a select-like property holds: one for a select or status, any number for a multi-select. */
export const pickedOf = (value: Field['value']): string[] =>
  value === null ? [] : Array.isArray(value) ? value.map((v) => v.trim()).filter((v) => v !== '') : String(value).trim() === '' ? [] : [String(value).trim()]

/** Obsidian's names for its property types (`.obsidian/types.json`), as Recto's. */
const FROM_OBSIDIAN: Record<string, PropertyKind> = {
  text: 'text',
  multitext: 'list',
  aliases: 'list',
  tags: 'list',
  number: 'number',
  checkbox: 'checkbox',
  date: 'date',
  datetime: 'date',
}

/** `.obsidian/types.json`'s text, as Recto's types; null when it is not there or not JSON. */
export function typesFromObsidian(text: string | null): Record<string, PropertyKind> {
  if (text === null) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  const record = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>)['types'] : null
  const out: Record<string, PropertyKind> = {}
  if (record !== null && typeof record === 'object')
    for (const [key, name] of Object.entries(record as Record<string, unknown>)) {
      const kind = typeof name === 'string' ? FROM_OBSIDIAN[name] : undefined
      if (kind !== undefined) out[key] = kind
    }
  return out
}

const URL_VALUE = /^https?:\/\/\S+$/i
const EMAIL_VALUE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]+$/

/** The kind a value reads as, when its property has none set. */
export function kindFromValue(field: Field): PropertyKind {
  switch (field.type) {
    case 'number':
      return 'number'
    case 'boolean':
      return 'checkbox'
    case 'date':
      return 'date'
    case 'list':
      return 'list'
    case 'link':
      return 'link'
    case 'empty':
      return 'text'
    case 'text': {
      const value = typeof field.value === 'string' ? field.value.trim() : ''
      if (URL_VALUE.test(value)) return 'url'
      if (EMAIL_VALUE.test(value)) return 'email'
      return 'text'
    }
  }
}

/**
 * A property's kind: the one set for its name - Recto's first, then
 * Obsidian's - else what its value reads as.
 */
export function kindOf(field: Field, own: Readonly<Record<string, PropertyKind>>, obsidian: Readonly<Record<string, PropertyKind>>): PropertyKind {
  return own[field.key] ?? obsidian[field.key] ?? kindFromValue(field)
}

/** What a new property of a kind starts as: nothing, but a checkbox is off. */
export const emptyValue = (kind: PropertyKind): Field['value'] => (kind === 'checkbox' ? false : null)

const asText = (value: Field['value']): string =>
  value === null ? '' : Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value)

/**
 * A value made into another kind, keeping what can be kept: `12` stays 12 as
 * a number, `a, b` becomes a list of two, a list a line of text. What cannot be
 * kept - words made a number, a date - becomes nothing rather than nonsense.
 */
export function convertValue(value: Field['value'], to: PropertyKind): Field['value'] {
  const text = asText(value).trim()
  switch (to) {
    case 'number': {
      if (typeof value === 'number') return value
      const n = Number(text)
      return text !== '' && Number.isFinite(n) ? n : null
    }
    case 'checkbox':
      return value === true || text.toLowerCase() === 'true'
    case 'date':
      return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null
    case 'list':
      if (Array.isArray(value)) return value
      return text === '' ? null : splitItems(text)
    case 'multi':
      if (Array.isArray(value)) return value.length === 0 ? null : value
      return text === '' ? null : splitItems(text)
    case 'select':
    case 'status':
      // One value: a list keeps its first.
      if (Array.isArray(value)) return value[0] ?? null
      return text === '' ? null : text
    case 'text':
    case 'link':
    case 'url':
    case 'email':
      return text === '' ? null : text
  }
}
