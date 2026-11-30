import { parseFrontmatter, setField, splitItems, type Field } from './frontmatter'

/**
 * What a property is, as the panel shows and edits it - Notion's types, kept
 * the Obsidian way: the value in the note is plain YAML whatever its type, and
 * the type itself is the vault's (`.recto/properties.json`, or Obsidian's own
 * `.obsidian/types.json`), one per property name, as Obsidian has it.
 *
 * A property with no type set takes one from its value (`kindFromValue`).
 */
export type PropertyKind = 'text' | 'number' | 'checkbox' | 'date' | 'link' | 'url' | 'email' | 'select' | 'multi' | 'status'

export const KINDS: readonly { kind: PropertyKind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text', icon: 'type' },
  { kind: 'number', label: 'Number', icon: 'hash' },
  { kind: 'checkbox', label: 'Checkbox', icon: 'square-check' },
  { kind: 'date', label: 'Date', icon: 'calendar' },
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
    for (const [key, saved] of Object.entries(record as Record<string, unknown>)) {
      // There is no List any more: a list is a Multi-select.
      const kind = saved === 'list' ? 'multi' : saved
      if (isKind(kind)) types[key] = kind
    }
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

/** A new option: gray until a colour is picked for it, as Obsidian has it; a status's starts as to do. */
export const newOption = (name: string, kind: 'select' | 'multi' | 'status'): PropertyOption =>
  kind === 'status' ? { name, colour: 'gray', group: 'todo' } : { name, colour: 'gray' }

/** The values a select-like property holds: one for a select or status, any number for a multi-select. */
export const pickedOf = (value: Field['value']): string[] =>
  value === null ? [] : Array.isArray(value) ? value.map((v) => v.trim()).filter((v) => v !== '') : String(value).trim() === '' ? [] : [String(value).trim()]

/**
 * A note with an option of `key` renamed: the value `from`, alone or in a
 * list, becomes `to` - once, when the list already holds `to` (two options
 * merged). Anything else in the note is left as it is; a block list stays one.
 */
export function renameOptionIn(text: string, key: string, from: string, to: string): string {
  const field = parseFrontmatter(text).fields.find((f) => f.key === key)
  if (field === undefined) return text
  if (typeof field.value === 'string') return field.value.trim() === from ? setField(text, key, to) : text
  if (!Array.isArray(field.value) || !field.value.some((item) => item.trim() === from)) return text
  return setField(text, key, [...new Set(field.value.map((item) => (item.trim() === from ? to : item.trim())))])
}

/** Obsidian's names for its property types (`.obsidian/types.json`), as Recto's. */
const FROM_OBSIDIAN: Record<string, PropertyKind> = {
  text: 'text',
  multitext: 'multi',
  aliases: 'multi',
  tags: 'multi',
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
/** A number as YAML (and `frontmatter.ts`) reads one. */
const NUMBER_TEXT = /^-?\d+(\.\d+)?$/
const DATE_VALUE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/
/** An address with a scheme: `https://…`, `zotero://…`. */
export const WITH_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i
/** An address without one, as typed: `example.org/guide`. */
const BARE_DOMAIN = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(?::\d+)?(?:[/?#]\S*)?$/u

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad = (n: number): string => String(n).padStart(2, '0')
const DATE_RULE = 'a date is year-month-day, as in 2026-11-28'

/**
 * What is wrong with a text as a date, or null when it is one - a date, or a
 * date and time, that is on the calendar.
 */
function dateProblem(text: string): string | null {
  const match = DATE_VALUE.exec(text)
  if (match !== null) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    if (month < 1 || month > 12) return `There is no month ${month}`
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
    if (day < 1 || day > days) return `${MONTHS[month - 1]} ${year} has ${days} days`
    if (Number(match[4] ?? 0) > 23 || Number(match[5] ?? 0) > 59 || Number(match[6] ?? 0) > 59) return `${match[4]}:${match[5]} is not a time of day`
    return null
  }
  const dayFirst = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(text)
  if (dayFirst !== null) return `Written day first: a date is year-month-day, as in ${dayFirst[3]}-${pad(Number(dayFirst[2]))}-${pad(Number(dayFirst[1]))}`
  const after = /^\d{4}-\d{2}-\d{2}\s*(.+)$/.exec(text)
  if (after !== null) return `Text after the date: “${after[1]}”`
  return `“${text}” is words: ${DATE_RULE}`
}

/** A date, or a date and time, that is on the calendar: not `2026-02-30`, not `2026-11-28 meeting`. */
const isDate = (text: string): boolean => dateProblem(text.trim()) === null

/** The kind a value reads as, when its property has none set. */
export function kindFromValue(field: Field): PropertyKind {
  switch (field.type) {
    case 'number':
      return 'number'
    case 'boolean':
      return 'checkbox'
    case 'date':
      // `2026-11-28 meeting` starts like a date but is text.
      return typeof field.value === 'string' && isDate(field.value) ? 'date' : 'text'
    case 'list':
      return 'multi'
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

/** A value as one line of text: a list's items joined with `, `. */
export const asText = (value: Field['value']): string =>
  value === null ? '' : Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value)

const isEmpty = (value: Field['value']): boolean => value === null || value === '' || (Array.isArray(value) && value.length === 0)

/** What does not fit a type: which type it is not, and why, said as specifically as the value allows. */
export type Mismatch = { problem: string; why: string }

const NUMBER_RULE = 'a number is only digits, as in 12 or 3.5'
const URL_RULE = 'a web address is like example.org or https://example.org'
const EMAIL_RULE = 'an email address is like name@example.com'
const CHECKBOX_RULE = 'a checkbox holds only true or false'

/** Why a value that is not text - a number, true or false, several values - does not fit. */
const notText = (value: Field['value'], rule: string): string =>
  Array.isArray(value) ? `Several values: ${rule}` : typeof value === 'boolean' ? `${value} is a checkbox’s value: ${rule}` : `${String(value)} is a number: ${rule}`

/** `3,5` (or the list `[3, 5]` YAML reads it as): a decimal comma, or a thousands one. */
const commaNumber = (whole: string, part: string): string =>
  part.length === 3 ? `Written with a comma: write ${whole}${part}, or ${whole}.${part} for a decimal` : `Written with a comma: a number takes a point, as in ${whole}.${part}`

function numberProblem(value: Field['value']): string {
  if (Array.isArray(value) && value.length === 2 && /^-?\d+$/.test(value[0]!) && /^\d+$/.test(value[1]!)) return commaNumber(value[0]!, value[1]!)
  if (typeof value !== 'string') return notText(value, NUMBER_RULE)
  const text = value.trim()
  const comma = /^(-?\d+),(\d+)$/.exec(text)
  if (comma !== null) return commaNumber(comma[1]!, comma[2]!)
  const unitAfter = /^(-?\d+(?:\.\d+)?)\s*(\D.*)$/.exec(text)
  if (unitAfter !== null) return `“${unitAfter[2]!.trim()}” after the number: a number is only digits, as in ${unitAfter[1]}`
  const unitBefore = /^(.*?\D)\s*(-?\d+(?:\.\d+)?)$/.exec(text)
  if (unitBefore !== null) return `“${unitBefore[1]!.trim()}” before the number: a number is only digits, as in ${unitBefore[2]}`
  return `“${text}” is words: ${NUMBER_RULE}`
}

function urlProblem(text: string): string {
  if (/\s/.test(text)) return 'A web address has no spaces'
  if (EMAIL_VALUE.test(text)) return 'An email address: make the property Email to write to it'
  return `“${text}” has no domain: ${URL_RULE}`
}

function emailProblem(text: string): string {
  if (/\s/.test(text)) return 'An email address has no spaces'
  const at = text.split('@')
  if (at.length === 1) return `No @: ${EMAIL_RULE}`
  if (at.length > 2) return 'More than one @'
  const [name, domain] = at as [string, string]
  if (name === '') return 'Nothing before the @'
  if (domain === '') return 'Nothing after the @'
  if (!domain.includes('.')) return `“${domain}” after the @ has no ending, as in example.com`
  return `Not an address: ${EMAIL_RULE}`
}

/**
 * What is wrong with a value for its property's type - "Not a number", and
 * why: "“kg” after the number" - or null when it fits. An empty value fits
 * every type; text, lists, note links and options take anything (a value not
 * among the options already shows gray).
 *
 * A value that does not fit is never changed or dropped: the note is what
 * counts, and it may have been written in another app. The panel shows it as
 * written and marks it, as Obsidian does.
 */
export function mismatch(kind: PropertyKind, value: Field['value']): Mismatch | null {
  if (isEmpty(value)) return null
  const text = typeof value === 'string' ? value.trim() : null
  switch (kind) {
    case 'number':
      return typeof value === 'number' ? null : { problem: 'Not a number', why: numberProblem(value) }
    case 'checkbox':
      if (typeof value === 'boolean') return null
      return { problem: 'Not true or false', why: text === null ? notText(value, CHECKBOX_RULE) : `“${text}” is text: ${CHECKBOX_RULE}` }
    case 'date': {
      if (text === null) return { problem: 'Not a date', why: notText(value, DATE_RULE) }
      const why = dateProblem(text)
      return why === null ? null : { problem: 'Not a date', why }
    }
    case 'url':
      if (text !== null && (WITH_SCHEME.test(text) || BARE_DOMAIN.test(text))) return null
      return { problem: 'Not a web address', why: text === null ? notText(value, URL_RULE) : urlProblem(text) }
    case 'email':
      if (text !== null && EMAIL_VALUE.test(text)) return null
      return { problem: 'Not an email address', why: text === null ? notText(value, EMAIL_RULE) : emailProblem(text) }
    case 'text':
    case 'link':
    case 'select':
    case 'multi':
    case 'status':
      return null
  }
}

/**
 * What is typed in a value's field, as the value written: a number or
 * true/false when it is one and the type wants one, else the text as typed -
 * kept, and marked if it does not fit (`mismatch`).
 */
export function fromTyped(kind: PropertyKind, typed: string): Field['value'] {
  const text = typed.trim()
  if (text === '') return null
  if (kind === 'number' && NUMBER_TEXT.test(text)) return Number(text)
  if (kind === 'checkbox' && (text === 'true' || text === 'false')) return text === 'true'
  return text
}

/**
 * A value made into another kind, keeping what it holds: `12` becomes the
 * number 12, `a, b` a list of two, a list a line of text. What cannot be made
 * the new kind - words made a number, `yes` a checkbox, two values made a
 * select - is left as it was, and marked (`mismatch`), rather than lost.
 */
export function convertValue(value: Field['value'], to: PropertyKind): Field['value'] {
  const text = asText(value).trim()
  switch (to) {
    case 'number':
      return typeof value === 'string' ? fromTyped('number', value) : value
    case 'checkbox':
      if (value === null) return false
      return typeof value === 'string' ? (fromTyped('checkbox', value) ?? false) : value
    case 'date':
      return value === '' ? null : value
    case 'multi':
      if (Array.isArray(value)) return value.length === 0 ? null : value
      return text === '' ? null : splitItems(text)
    case 'select':
    case 'status':
      // One value: a list of one becomes it, a longer one is kept as it is.
      if (Array.isArray(value)) return value.length <= 1 ? (value[0] ?? null) : value
      return text === '' ? null : text
    case 'text':
    case 'link':
    case 'url':
    case 'email':
      return text === '' ? null : text
  }
}
