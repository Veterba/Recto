import { describe, expect, it } from 'vitest'
import { bodyOf, frontmatterClose, moveField, parseFrontmatter, removeField, renameField, serialize, setField, withBody } from '../../src/shared/frontmatter'

const doc = (...lines: string[]): string => lines.join('\n')

describe('parsing frontmatter', () => {
  it('reads flat keys and classifies their types', () => {
    const fm = parseFrontmatter(doc('---', 'title: NordicSync', 'order: 3', 'done: true', 'empty:', '---', '# Body'))
    expect(fm.present).toBe(true)
    expect(fm.fields.map((f) => [f.key, f.value, f.type])).toEqual([
      ['title', 'NordicSync', 'text'],
      ['order', 3, 'number'],
      ['done', true, 'boolean'],
      ['empty', null, 'empty'],
    ])
  })

  it('detects dates and lists', () => {
    const fm = parseFrontmatter(doc('---', 'due: 2026-09-20', 'tags: [a, b]', 'people: x, y', '---'))
    expect(fm.fields.map((f) => [f.key, f.type])).toEqual([
      ['due', 'date'],
      ['tags', 'list'],
      ['people', 'list'],
    ])
    expect(fm.fields[1]?.value).toEqual(['a', 'b'])
    expect(fm.fields[2]?.value).toEqual(['x', 'y'])
  })

  it('treats a quoted value as text even when it looks like a number', () => {
    const fm = parseFrontmatter(doc('---', 'version: "3"', '---'))
    expect(fm.fields[0]?.value).toBe('3')
    expect(fm.fields[0]?.type).toBe('text')
  })

  it('reports no frontmatter when the file does not start with a fence', () => {
    expect(parseFrontmatter('# Just a note').present).toBe(false)
  })

  it('refuses an unterminated fence rather than swallowing the whole note', () => {
    // Treating this as frontmatter would mean editing a property rewrites the note.
    const fm = parseFrontmatter(doc('---', 'title: broken', '', '# still body'))
    expect(fm.present).toBe(false)
    expect(fm.bodyStart).toBe(0)
  })

  // This test used to assert that `tags:` / `  - one` stays opaque - which was
  // the bug: every note synced from Obsidian showed its tags as locked text.
  // Nested maps stay opaque; block lists are now ordinary list fields.
  it('keeps nested maps opaque, and reads block lists as fields', () => {
    const fm = parseFrontmatter(doc('---', 'title: ok', 'nested:', '  a: 1', '  b: 2', 'tags:', '  - one', '  - two', '---'))
    expect(fm.fields.map((f) => f.key)).toEqual(['title', 'tags'])
    expect(fm.opaque).toEqual(['nested:', '  a: 1', '  b: 2'])
  })

  it('keeps comments opaque', () => {
    const fm = parseFrontmatter(doc('---', '# a comment', 'title: ok', '---'))
    expect(fm.fields.map((f) => f.key)).toEqual(['title'])
    expect(fm.opaque).toEqual(['# a comment'])
  })

  it('handles unicode keys and values', () => {
    const fm = parseFrontmatter(doc('---', 'название: заметка', '---'))
    expect(fm.fields[0]?.value).toBe('заметка')
  })
})

describe('setField', () => {
  it('replaces an existing value in place, leaving everything else alone', () => {
    const before = doc('---', 'title: old', 'order: 3', '---', '', '# Body', 'text')
    expect(setField(before, 'title', 'new')).toBe(doc('---', 'title: new', 'order: 3', '---', '', '# Body', 'text'))
  })

  it('appends a new key inside the block', () => {
    const before = doc('---', 'title: t', '---', '# Body')
    expect(setField(before, 'order', 5)).toBe(doc('---', 'title: t', 'order: 5', '---', '# Body'))
  })

  it('creates the block when the file has none', () => {
    expect(setField('# Body', 'title', 't')).toBe(doc('---', 'title: t', '---', '', '# Body'))
  })

  it('never touches the body', () => {
    const body = doc('# Heading', '', 'A paragraph with --- dashes and a [[link]].', '', '```', 'code', '```')
    const before = doc('---', 'title: t', '---', '', body)
    expect(bodyOf(setField(before, 'order', 1))).toBe(doc('', body))
  })

  it('preserves nested structures it does not understand', () => {
    const before = doc('---', 'nested:', '  a: 1', 'title: t', '---', '# Body')
    const after = setField(before, 'title', 'changed')
    expect(after).toContain('nested:')
    expect(after).toContain('  a: 1')
    expect(after).toContain('title: changed')
  })

  it('round-trips every type', () => {
    let text = '# Body'
    text = setField(text, 'text', 'hello')
    text = setField(text, 'num', 42)
    text = setField(text, 'bool', false)
    text = setField(text, 'list', ['a', 'b'])
    const fields = parseFrontmatter(text).fields
    expect(fields.map((f) => [f.key, f.value])).toEqual([
      ['text', 'hello'],
      ['num', 42],
      ['bool', false],
      ['list', ['a', 'b']],
    ])
  })

  it('quotes a string that would otherwise change type on the way back', () => {
    // Without quoting, reading this back would give the number 3.
    const text = setField('# Body', 'version', '3')
    expect(text).toContain('version: "3"')
    expect(parseFrontmatter(text).fields[0]?.value).toBe('3')
    expect(parseFrontmatter(text).fields[0]?.type).toBe('text')
  })

  it('quotes a string containing a colon-space, which would otherwise parse as a key', () => {
    const text = setField('# Body', 'note', 'see: this')
    expect(parseFrontmatter(text).fields[0]?.value).toBe('see: this')
  })

  it('writes an empty value rather than dropping the key', () => {
    const text = setField(doc('---', 'a: 1', '---'), 'a', null)
    expect(parseFrontmatter(text).fields.map((f) => [f.key, f.type])).toEqual([['a', 'empty']])
  })
})

describe('removeField', () => {
  it('removes one key and keeps the rest', () => {
    const before = doc('---', 'a: 1', 'b: 2', '---', '# Body')
    expect(removeField(before, 'a')).toBe(doc('---', 'b: 2', '---', '# Body'))
  })

  it('removes the whole block when the last key goes', () => {
    const before = doc('---', 'a: 1', '---', '', '# Body')
    expect(removeField(before, 'a')).toBe('# Body')
  })

  it('keeps the block when opaque lines remain', () => {
    const before = doc('---', 'a: 1', 'nested:', '  x: 1', '---', '# Body')
    const after = removeField(before, 'a')
    expect(after).toContain('nested:')
    expect(after).toContain('---')
  })

  it('is a no-op for a key that is not there', () => {
    const before = doc('---', 'a: 1', '---', '# Body')
    expect(removeField(before, 'zzz')).toBe(before)
    expect(removeField('# Body', 'a')).toBe('# Body')
  })
})

describe('renameField', () => {
  it('renames in place, keeping the value and position', () => {
    const before = doc('---', 'a: 1', 'b: 2', '---')
    expect(renameField(before, 'a', 'z')).toBe(doc('---', 'z: 1', 'b: 2', '---'))
  })

  it('refuses to rename onto an existing key rather than clobbering it', () => {
    const before = doc('---', 'a: 1', 'b: 2', '---')
    expect(renameField(before, 'a', 'b')).toBe(before)
  })
})

describe('serialize', () => {
  it('renders each type', () => {
    expect(serialize('text')).toBe('text')
    expect(serialize(7)).toBe('7')
    expect(serialize(true)).toBe('true')
    expect(serialize(['a', 'b'])).toBe('[a, b]')
    expect(serialize(null)).toBe('')
  })

  it('drops empty list entries', () => {
    expect(serialize(['a', '', ' ', 'b'])).toBe('[a, b]')
  })
})

describe('unicode keys', () => {
  it('treats a Cyrillic key as an editable field, not opaque text', () => {
    // An ASCII-only key pattern silently demotes these to read-only.
    const fm = parseFrontmatter(doc('---', 'название: заметка', 'приоритет: 3', '---'))
    expect(fm.opaque).toEqual([])
    expect(fm.fields.map((f) => [f.key, f.value])).toEqual([
      ['название', 'заметка'],
      ['приоритет', 3],
    ])
  })

  it('can set and remove a unicode key', () => {
    let text = setField('# Body', 'дата', '2026-09-12')
    expect(parseFrontmatter(text).fields[0]?.type).toBe('date')
    text = setField(text, 'тема', 'работа')
    expect(parseFrontmatter(text).fields.map((f) => f.key)).toEqual(['дата', 'тема'])
    expect(parseFrontmatter(removeField(text, 'дата')).fields.map((f) => f.key)).toEqual(['тема'])
  })
})

describe('links in properties', () => {
  const field = (text: string, key: string) => parseFrontmatter(text).fields.find((f) => f.key === key)

  it('reads an unquoted wikilink as a link, not as a mangled list', () => {
    expect(field('---\nrelated: [[Q4 plan]]\n---\n', 'related')).toMatchObject({ type: 'link', value: '[[Q4 plan]]' })
  })

  it('reads a quoted wikilink as a link', () => {
    expect(field('---\nrelated: "[[Q4 plan]]"\n---\n', 'related')).toMatchObject({ type: 'link', value: '[[Q4 plan]]' })
  })

  it('reads several links in one value as a link', () => {
    expect(field('---\nsee: [[a]], [[b]]\n---\n', 'see')?.type).toBe('link')
  })

  it('writes a link back quoted, so other YAML readers see a string', () => {
    const text = setField('---\n---\n', 'related', '[[Q4 plan]]')
    expect(text).toContain('related: "[[Q4 plan]]"')
    expect(field(text, 'related')).toMatchObject({ type: 'link', value: '[[Q4 plan]]' })
  })

  /** Unquoted, `[[[a]], [[b]]]` is a list of lists to every YAML parser. */
  it('quotes links inside a list', () => {
    const text = setField('---\n---\n', 'refs', ['[[a]]', '[[b]]', 'plain'])
    expect(text).toContain('refs: ["[[a]]", "[[b]]", plain]')
    expect(field(text, 'refs')?.value).toEqual(['[[a]]', '[[b]]', 'plain'])
  })

  it('does not split a quoted item on its own comma', () => {
    expect(field('---\nrefs: ["[[Plan, v2]]", other]\n---\n', 'refs')?.value).toEqual(['[[Plan, v2]]', 'other'])
  })

  it('leaves text that merely contains a link as text', () => {
    expect(field('---\nnote: see [[a]] later\n---\n', 'note')?.type).toBe('text')
  })
})

describe('block lists, as Obsidian writes them', () => {
  const note = ['---', 'tags:', '  - learning', '  - maths', 'status: draft', '---', '# Body'].join('\n')

  it('reads an indented list as an editable list, not locked text', () => {
    const fm = parseFrontmatter(note)
    expect(fm.opaque).toEqual([])
    expect(fm.fields.find((f) => f.key === 'tags')).toMatchObject({ type: 'list', value: ['learning', 'maths'], span: 3 })
    expect(fm.fields.find((f) => f.key === 'status')).toMatchObject({ value: 'draft', line: 3 })
  })

  /** Rewriting it inline would churn every synced note on its first edit. */
  it('writes an edit back as a block list, at the same indentation', () => {
    const edited = setField(note, 'tags', ['learning', 'algebra', 'maths'])
    expect(edited).toBe(['---', 'tags:', '  - learning', '  - algebra', '  - maths', 'status: draft', '---', '# Body'].join('\n'))
  })

  it('keeps the other properties and the body untouched when the list shrinks', () => {
    const edited = setField(note, 'tags', ['maths'])
    expect(edited).toBe(['---', 'tags:', '  - maths', 'status: draft', '---', '# Body'].join('\n'))
  })

  it('removes the key and all its items', () => {
    expect(removeField(note, 'tags')).toBe(['---', 'status: draft', '---', '# Body'].join('\n'))
  })

  it('renames only the key line', () => {
    expect(renameField(note, 'tags', 'topics')).toBe(note.replace('tags:', 'topics:'))
  })

  it('reads quoted items and four-space indents', () => {
    const fm = parseFrontmatter(['---', 'aliases:', '    - "Q4, plan"', "    - 'draft'", '---'].join('\n'))
    expect(fm.fields[0]).toMatchObject({ value: ['Q4, plan', 'draft'] })
    expect(setField(['---', 'aliases:', '    - x', '---'].join('\n'), 'aliases', ['x', 'y'])).toContain('    - y')
  })

  it('reads a block list of links as links', () => {
    const fm = parseFrontmatter(['---', 'related:', '  - "[[Recto]]"', '---'].join('\n'))
    expect(fm.fields[0]).toMatchObject({ type: 'link', value: '[[Recto]]' })
  })

  /** A nested map is not a list; editing it here would flatten it. */
  it('still leaves a nested map alone', () => {
    const fm = parseFrontmatter(['---', 'author:', '  name: Ada', '  born: 1815', 'status: done', '---'].join('\n'))
    expect(fm.fields.map((f) => f.key)).toEqual(['status'])
    expect(fm.opaque).toEqual(['author:', '  name: Ada', '  born: 1815'])
  })
})

describe('finding the closing fence', () => {
  it('returns the index of the closing ---', () => {
    expect(frontmatterClose(['---', 'a: 1', '---', 'body'])).toBe(2)
    expect(frontmatterClose(['---', '---'])).toBe(1)
  })

  it('allows trailing spaces on the fences', () => {
    expect(frontmatterClose(['---  ', 'a: 1', '--- '])).toBe(2)
  })

  it('is -1 without an opening fence, or when it never closes', () => {
    expect(frontmatterClose([])).toBe(-1)
    expect(frontmatterClose(['body', '---', 'x', '---'])).toBe(-1)
    expect(frontmatterClose(['---', 'a: 1', 'body'])).toBe(-1)
  })
})

describe('replacing the body', () => {
  it('keeps the frontmatter byte for byte, and a body read and written back is the note', () => {
    const note = '---\npriority: high # keep\ntags: [a]\n---\n\nOld text.\n- [ ] one\n'
    expect(withBody(note, bodyOf(note))).toBe(note)
    expect(withBody(note, '\nNew text.\n')).toBe('---\npriority: high # keep\ntags: [a]\n---\n\nNew text.\n')
    expect(withBody('No frontmatter.', 'Other.')).toBe('Other.')
  })
})

describe('a note that starts with a byte order mark', () => {
  const bom = '\uFEFF'
  it('its properties are read, and setting one changes them - no second block above', () => {
    const text = `${bom}---\nstatus: draft\n---\n# Note\n`
    expect(parseFrontmatter(text).fields.map((f) => [f.key, f.value])).toEqual([['status', 'draft']])
    const after = setField(text, 'status', 'done')
    // One block: its opening fence (the BOM kept before it) and its closing one - no second block above.
    expect(after.match(/^\uFEFF?---$/gm)).toHaveLength(2)
    expect(after.startsWith(`${bom}---\n`)).toBe(true)
    expect(after).toContain('status: done')
    expect(after).not.toContain('draft')
  })
})

describe('multi-line values', () => {
  const note = doc('---', 'title: Plan', 'description: |', '  First line', '  second line', 'status: draft', '---', '# Body')

  it('a block scalar is kept whole and read-only, not read as the text "|"', () => {
    const fm = parseFrontmatter(note)
    expect(fm.fields.map((f) => f.key)).toEqual(['title', 'status'])
    expect(fm.opaque).toEqual(['description: |', '  First line', '  second line'])
  })

  it('editing or removing a neighbour leaves it intact', () => {
    expect(setField(note, 'status', 'done')).toBe(note.replace('status: draft', 'status: done'))
    expect(removeField(note, 'title')).toBe(note.replace('title: Plan\n', ''))
  })

  it('setting its key does not add a second one', () => {
    expect(setField(note, 'description', 'short')).toBe(note)
    const folded = doc('---', 'summary: >', '  long text', '---', '')
    expect(setField(folded, 'summary', 'x')).toBe(folded)
  })

  it('a flow list across lines is kept whole too', () => {
    const flow = doc('---', 'tags: [a,', '  b]', 'n: 1', '---', '')
    expect(parseFrontmatter(flow).fields.map((f) => f.key)).toEqual(['n'])
    expect(setField(flow, 'n', 2)).toBe(flow.replace('n: 1', 'n: 2'))
  })
})

describe('values Obsidian would read differently unless quoted', () => {
  const back = (value: string): unknown => parseFrontmatter(setField('', 'p', value)).fields[0]?.value

  it('quotes a comment, a leading # or -, ? and quote marks, and reads them back the same', () => {
    for (const value of ['C# notes', 'a #tag', '#idea', '- item', '? why', ': x', '"quoted"', "'single'", ',lead'])
      expect(back(value), value).toBe(value)
    expect(setField('', 'p', 'a #tag')).toContain('p: "a #tag"')
  })

  it('escapes backslashes and quotes, and unescapes them on read', () => {
    for (const value of ['C:\\Users\\me', 'say "hi"', 'end\\']) expect(back(value), value).toBe(value)
  })

  it('quotes list items with ] or #', () => {
    const list = parseFrontmatter(setField('', 'p', ['a]b', '#x', 'plain'])).fields[0]
    expect(list?.value).toEqual(['a]b', '#x', 'plain'])
  })
})

describe('moveField', () => {
  const note = '---\ntitle: Plan\ntags:\n  - a\n  - b\nstatus: draft\n---\n\n# Plan\n'

  it('moves a key before another, every line as written', () => {
    expect(moveField(note, 'status', 'title')).toBe('---\nstatus: draft\ntitle: Plan\ntags:\n  - a\n  - b\n---\n\n# Plan\n')
  })

  it('moves a block list whole, down or to the end', () => {
    expect(moveField(note, 'tags', 'status')).toBe(note)
    expect(moveField(note, 'tags', null)).toBe('---\ntitle: Plan\nstatus: draft\ntags:\n  - a\n  - b\n---\n\n# Plan\n')
    expect(moveField(note, 'title', null)).toBe('---\ntags:\n  - a\n  - b\nstatus: draft\ntitle: Plan\n---\n\n# Plan\n')
  })

  it('leaves the text as it is for a key that is not there, or onto itself', () => {
    expect(moveField(note, 'nope', 'title')).toBe(note)
    expect(moveField(note, 'title', 'nope')).toBe(note)
    expect(moveField(note, 'title', 'title')).toBe(note)
  })

  it('keeps CRLF line endings', () => {
    const crlf = note.replace(/\n/g, '\r\n')
    expect(moveField(crlf, 'status', 'title')).toBe('---\r\nstatus: draft\r\ntitle: Plan\r\ntags:\r\n  - a\r\n  - b\r\n---\r\n\r\n# Plan\r\n')
  })
})
