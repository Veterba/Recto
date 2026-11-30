import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from '../../src/shared/frontmatter'
import {
  coerceSettings,
  convertValue,
  emptyValue,
  fromTyped,
  kindFromValue,
  kindOf,
  mismatch,
  KINDS,
  newOption,
  optionsOf,
  pickedOf,
  renameOptionIn,
  STATUS_DEFAULTS,
  typesFromObsidian,
} from '../../src/shared/property-types'

/** A property's type: set for its name (Recto's, then Obsidian's), else read from its value. */

const field = (yaml: string) => parseFrontmatter(`---\n${yaml}\n---\n`).fields[0]!

describe('a property read from its value', () => {
  it.each([
    ['count: 3', 'number'],
    ['done: true', 'checkbox'],
    ['due: 2026-11-21', 'date'],
    ['when: 2026-11-21 at noon', 'text'],
    ['tags: [a, b]', 'multi'],
    ['up: "[[Home]]"', 'link'],
    ['site: https://example.com/a?b=1', 'url'],
    ['mail: vell@example.com', 'email'],
    ['note: words here', 'text'],
    ['blank:', 'text'],
  ])('%s is %s', (yaml, kind) => {
    expect(kindFromValue(field(yaml))).toBe(kind)
  })
})

describe('a property with a type set', () => {
  it('takes Recto’s, then Obsidian’s, then its value’s', () => {
    const f = field('code: 42')
    expect(kindOf(f, { code: 'text' }, { code: 'multi' })).toBe('text')
    expect(kindOf(f, {}, { code: 'multi' })).toBe('multi')
    expect(kindOf(f, {}, {})).toBe('number')
  })
})

describe('the vault’s settings', () => {
  it('keeps the types it knows and leaves out the rest', () => {
    expect(coerceSettings({ types: { a: 'url', b: 'nonsense', c: 3 } })).toEqual({ types: { a: 'url' }, options: {}, hidden: [], hideEmpty: false })
    expect(coerceSettings(null)).toEqual({ types: {}, options: {}, hidden: [], hideEmpty: false })
    // There is no List any more: one saved as a List reads as a Multi-select.
    expect(coerceSettings({ types: { who: 'list' } }).types).toEqual({ who: 'multi' })
    expect(coerceSettings({ hidden: ['a', 'a', 3, ''], hideEmpty: true })).toMatchObject({ hidden: ['a'], hideEmpty: true })
  })

  it('reads Obsidian’s types.json in Recto’s names', () => {
    expect(typesFromObsidian('{"types":{"aliases":"aliases","tags":"tags","due":"date","at":"datetime","n":"number","ok":"checkbox","who":"multitext","x":"unknown"}}')).toEqual({
      aliases: 'multi',
      tags: 'multi',
      due: 'date',
      at: 'date',
      n: 'number',
      ok: 'checkbox',
      who: 'multi',
    })
    expect(typesFromObsidian('not json')).toEqual({})
    expect(typesFromObsidian(null)).toEqual({})
  })
})

describe('a value made into another type', () => {
  it('keeps what it can', () => {
    expect(convertValue('12', 'number')).toBe(12)
    expect(convertValue(['a', 'b'], 'text')).toBe('a, b')
    expect(convertValue('2026-11-21T10:00', 'date')).toBe('2026-11-21T10:00')
    expect(convertValue('true', 'checkbox')).toBe(true)
    expect(convertValue(7, 'url')).toBe('7')
  })

  it('leaves what it cannot convert as it was, to be shown marked', () => {
    expect(convertValue('soon', 'number')).toBe('soon')
    expect(convertValue(['3', '5'], 'number')).toEqual(['3', '5'])
    expect(convertValue('next week', 'date')).toBe('next week')
    expect(convertValue('yes', 'checkbox')).toBe('yes')
    expect(convertValue('', 'multi')).toBeNull()
    expect(convertValue(null, 'checkbox')).toBe(false)
  })

  it('starts a new one empty, a checkbox off', () => {
    expect(emptyValue('checkbox')).toBe(false)
    expect(emptyValue('url')).toBeNull()
  })
})

describe('a value that does not fit its type', () => {
  it.each([
    ['number', 3, null],
    ['number', 'about 5', 'Not a number'],
    ['number', ['3', '5'], 'Not a number'],
    ['checkbox', true, null],
    ['checkbox', 'yes', 'Not true or false'],
    ['date', '2026-11-28', null],
    ['date', '2026-11-28T10:30', null],
    ['date', '2026-11-28 10:30:15', null],
    ['date', '2026-02-30', 'Not a date'],
    ['date', '2026-11-28 meeting', 'Not a date'],
    ['date', 'next week', 'Not a date'],
    ['url', 'https://example.org/a?b=1', null],
    ['url', 'example.org/guide', null],
    ['url', 'zotero://select/items/1', null],
    ['url', 'Text', 'Not a web address'],
    ['url', 'not a site', 'Not a web address'],
    ['email', 'vell@example.com', null],
    ['email', 'Text', 'Not an email address'],
    ['text', 42, null],
    ['multi', 'one', null],
    ['link', 'Bob', null],
    ['select', 'Not an option', null],
  ] as const)('%s holding %j: %s', (kind, value, problem) => {
    expect(mismatch(kind, value as never)?.problem ?? null).toBe(problem)
  })

  it.each([
    ['number', '12 kg', '“kg” after the number: a number is only digits, as in 12'],
    ['number', '$5', '“$” before the number: a number is only digits, as in 5'],
    ['number', ['3', '5'], 'Written with a comma: a number takes a point, as in 3.5'],
    ['number', '3,5', 'Written with a comma: a number takes a point, as in 3.5'],
    ['number', 'soon', '“soon” is words: a number is only digits, as in 12 or 3.5'],
    ['number', true, 'true is a checkbox’s value: a number is only digits, as in 12 or 3.5'],
    ['checkbox', 'yes', '“yes” is text: a checkbox holds only true or false'],
    ['date', '28.11.2026', 'Written day first: a date is year-month-day, as in 2026-11-28'],
    ['date', '2026-02-30', 'February 2026 has 28 days'],
    ['date', '2026-13-01', 'There is no month 13'],
    ['date', '2026-11-28T25:00', '25:00 is not a time of day'],
    ['date', '2026-11-28 meeting', 'Text after the date: “meeting”'],
    ['date', 'next week', '“next week” is words: a date is year-month-day, as in 2026-11-28'],
    ['date', 2026, '2026 is a number: a date is year-month-day, as in 2026-11-28'],
    ['url', 'example .org', 'A web address has no spaces'],
    ['url', 'vell@example.com', 'An email address: make the property Email to write to it'],
    ['url', 'Text', '“Text” has no domain: a web address is like example.org or https://example.org'],
    ['email', 'Text', 'No @: an email address is like name@example.com'],
    ['email', 'a b@example.com', 'An email address has no spaces'],
    ['email', 'a@b@example.com', 'More than one @'],
    ['email', '@example.com', 'Nothing before the @'],
    ['email', 'vell@example', '“example” after the @ has no ending, as in example.com'],
  ] as const)('%s holding %j says why: %s', (kind, value, why) => {
    expect(mismatch(kind, value as never)?.why).toBe(why)
  })

  it('an empty value fits every type', () => {
    for (const kind of ['number', 'checkbox', 'date', 'url', 'email'] as const) {
      expect(mismatch(kind, null)).toBeNull()
      expect(mismatch(kind, '')).toBeNull()
      expect(mismatch(kind, [])).toBeNull()
    }
  })

  it('what is typed becomes the type’s value when it is one, else stays the text typed', () => {
    expect(fromTyped('number', '12')).toBe(12)
    expect(fromTyped('number', ' -3.5 ')).toBe(-3.5)
    expect(fromTyped('number', '12 kg')).toBe('12 kg')
    expect(fromTyped('number', '3,5')).toBe('3,5')
    expect(fromTyped('number', '  ')).toBeNull()
    expect(fromTyped('checkbox', 'true')).toBe(true)
    expect(fromTyped('checkbox', 'yes')).toBe('yes')
    expect(fromTyped('date', 'next week')).toBe('next week')
    expect(fromTyped('email', ' Text ')).toBe('Text')
  })
})

describe('the options of a select, multi-select or status', () => {
  it('are read from the settings, a broken entry left out and a colour it does not know made gray', () => {
    const settings = coerceSettings({
      types: { stage: 'select' },
      options: { stage: [{ name: 'Idea', colour: 'blue' }, { name: 'Idea', colour: 'red' }, { name: 'Draft', colour: 'teal' }, { colour: 'red' }, 'x'], bad: 3 },
    })
    expect(settings.options).toEqual({ stage: [{ name: 'Idea', colour: 'blue' }, { name: 'Draft', colour: 'gray' }] })
  })

  it('a status starts with Not started, In progress and Done, until it has its own', () => {
    expect(optionsOf('state', 'status', {})).toEqual(STATUS_DEFAULTS)
    expect(optionsOf('state', 'status', { state: [{ name: 'Waiting', colour: 'yellow', group: 'todo' }] })).toEqual([{ name: 'Waiting', colour: 'yellow', group: 'todo' }])
    expect(optionsOf('stage', 'select', {})).toEqual([])
  })

  it('a new option is gray until a colour is picked for it; a status’s is to do', () => {
    expect(newOption('Idea', 'select')).toEqual({ name: 'Idea', colour: 'gray' })
    expect(newOption('Idea', 'multi')).toEqual({ name: 'Idea', colour: 'gray' })
    expect(newOption('Waiting', 'status')).toEqual({ name: 'Waiting', colour: 'gray', group: 'todo' })
  })

  it('has no List: a list is a Multi-select', () => {
    expect(KINDS.map((k) => k.kind)).not.toContain('list')
  })

  it('a value reads as the options it holds', () => {
    expect(pickedOf('Idea')).toEqual(['Idea'])
    expect(pickedOf(['a', ' b ', ''])).toEqual(['a', 'b'])
    expect(pickedOf(null)).toEqual([])
  })

  it('a value made a select keeps one, a multi-select a list; a select keeps a list it cannot make one', () => {
    expect(convertValue(['a'], 'select')).toBe('a')
    expect(convertValue(['a', 'b'], 'select')).toEqual(['a', 'b'])
    expect(convertValue('a, b', 'multi')).toEqual(['a', 'b'])
    expect(convertValue('Done', 'status')).toBe('Done')
    expect(convertValue([], 'multi')).toBeNull()
  })
})

describe('an option renamed in a note', () => {
  const note = (yaml: string): string => `---\n${yaml}\n---\nDraft stays in the body.\n`

  it('renames the value it holds, alone or in a list, and nothing else', () => {
    expect(renameOptionIn(note('stage: Draft'), 'stage', 'Draft', 'Writing')).toBe(note('stage: Writing'))
    expect(renameOptionIn(note('tags: [a, Draft, b]'), 'tags', 'Draft', 'Writing')).toBe(note('tags: [a, Writing, b]'))
    expect(renameOptionIn(note('stage: Drafting'), 'stage', 'Draft', 'Writing')).toBe(note('stage: Drafting'))
    expect(renameOptionIn(note('other: Draft'), 'stage', 'Draft', 'Writing')).toBe(note('other: Draft'))
    expect(renameOptionIn('Draft, no frontmatter\n', 'stage', 'Draft', 'Writing')).toBe('Draft, no frontmatter\n')
  })

  it('keeps a block list a block list', () => {
    expect(renameOptionIn(note('tags:\n  - a\n  - Draft'), 'tags', 'Draft', 'Writing')).toBe(note('tags:\n  - a\n  - Writing'))
  })

  it('merged into one it already holds, holds it once', () => {
    expect(renameOptionIn(note('tags: [Draft, Writing]'), 'tags', 'Draft', 'Writing')).toBe(note('tags: [Writing]'))
  })
})
