import type { ChangeSpec, EditorState, TransactionSpec } from '@codemirror/state'

/**
 * The markdown editing operations, as pure state transforms.
 *
 * Every one takes an `EditorState` and returns a `TransactionSpec`, so they are
 * testable in plain Node with no DOM and no editor view. That matters because
 * this is where the fiddly behaviour lives: toggling off as well as on, acting
 * on every line of a multi-line selection, and putting the cursor somewhere
 * sensible afterwards.
 *
 * CodeMirror types appear in these signatures. The rest of the app reaches the
 * editor through the wrapper in `codemirror.ts` (`createEditor`, `EditorHandle`),
 * not through these.
 */

/** Lines touched by any selection range, de-duplicated. */
export function selectedLines(state: EditorState): { from: number; to: number; text: string; number: number }[] {
  const lines = new Map<number, { from: number; to: number; text: string; number: number }>()
  for (const range of state.selection.ranges) {
    const start = state.doc.lineAt(range.from)
    const end = state.doc.lineAt(range.to)
    for (let n = start.number; n <= end.number; n++) {
      const line = state.doc.line(n)
      lines.set(n, { from: line.from, to: line.to, text: line.text, number: n })
    }
  }
  return [...lines.values()].sort((a, b) => a.number - b.number)
}

/** Existing markdown prefix on a line, e.g. '## ', '- [ ] ', '> '. */
const PREFIX = /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+|>\s+)?/

export function splitPrefix(text: string): { indent: string; prefix: string; body: string } {
  const match = PREFIX.exec(text)
  const indent = match?.[1] ?? ''
  const prefix = match?.[2] ?? ''
  return { indent, prefix, body: text.slice(indent.length + prefix.length) }
}

/**
 * Replace the block prefix on every selected line.
 *
 * Toggling: if every selected line already has exactly this prefix, it is
 * removed instead. Without that, "make this a heading" would be a one-way door.
 */
function setLinePrefix(state: EditorState, prefix: string): TransactionSpec {
  const lines = selectedLines(state)
  const allHave = lines.length > 0 && lines.every((line) => splitPrefix(line.text).prefix === prefix)
  const changes: ChangeSpec[] = []

  for (const line of lines) {
    const { indent, body } = splitPrefix(line.text)
    const next = allHave ? `${indent}${body}` : `${indent}${prefix}${body}`
    if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
  }

  return { changes, scrollIntoView: true, userEvent: 'input.format' }
}

export const toggleHeading = (state: EditorState, level: 1 | 2 | 3 | 4 | 5 | 6): TransactionSpec =>
  setLinePrefix(state, `${'#'.repeat(level)} `)

export const toggleBulletList = (state: EditorState): TransactionSpec => setLinePrefix(state, '- ')
export const toggleQuote = (state: EditorState): TransactionSpec => setLinePrefix(state, '> ')

/**
 * Ordered lists renumber per line, so this cannot go through setLinePrefix.
 */
export function toggleNumberedList(state: EditorState): TransactionSpec {
  const lines = selectedLines(state)
  const allHave = lines.length > 0 && lines.every((line) => /^\s*\d+\.\s+/.test(line.text))
  const changes: ChangeSpec[] = []

  lines.forEach((line, i) => {
    const { indent, body } = splitPrefix(line.text)
    const next = allHave ? `${indent}${body}` : `${indent}${i + 1}. ${body}`
    if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
  })

  return { changes, scrollIntoView: true, userEvent: 'input.format' }
}

/**
 * Checklists are three-state, not two: a plain line becomes `- [ ]`, an
 * unchecked box becomes checked, and a checked box goes back to a plain line.
 * Cycling through "done" is what people actually want from one keystroke.
 */
export function toggleChecklist(state: EditorState): TransactionSpec {
  const lines = selectedLines(state)
  const changes: ChangeSpec[] = []

  const allUnchecked = lines.length > 0 && lines.every((line) => /^\s*[-*+]\s+\[ \]\s+/.test(line.text))
  const allChecked = lines.length > 0 && lines.every((line) => /^\s*[-*+]\s+\[[xX]\]\s+/.test(line.text))

  for (const line of lines) {
    const { indent, body } = splitPrefix(line.text)
    let next: string
    if (allChecked) next = `${indent}${body}`
    else if (allUnchecked) next = `${indent}- [x] ${body}`
    else next = `${indent}- [ ] ${body}`
    if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
  }

  return { changes, scrollIntoView: true, userEvent: 'input.format' }
}

/**
 * Wrap (or unwrap) each selection range in a marker.
 *
 * An empty selection inserts the markers and places the cursor between them, so
 * `⌘B` then typing works the way it does in every other editor.
 */
function toggleWrap(state: EditorState, open: string, close = open): TransactionSpec {
  const changes: ChangeSpec[] = []
  const ranges: { anchor: number; head: number }[] = []
  let offset = 0

  for (const range of state.selection.ranges) {
    const before = state.doc.sliceString(Math.max(0, range.from - open.length), range.from)
    const after = state.doc.sliceString(range.to, Math.min(state.doc.length, range.to + close.length))
    const selected = state.doc.sliceString(range.from, range.to)

    // Markers just outside the selection: unwrap.
    if (before === open && after === close) {
      changes.push({ from: range.from - open.length, to: range.from, insert: '' })
      changes.push({ from: range.to, to: range.to + close.length, insert: '' })
      ranges.push({ anchor: range.from + offset - open.length, head: range.to + offset - open.length })
      offset -= open.length + close.length
      continue
    }

    // Markers inside the selection: unwrap.
    if (selected.length >= open.length + close.length && selected.startsWith(open) && selected.endsWith(close)) {
      const inner = selected.slice(open.length, selected.length - close.length)
      changes.push({ from: range.from, to: range.to, insert: inner })
      ranges.push({ anchor: range.from + offset, head: range.from + offset + inner.length })
      offset -= open.length + close.length
      continue
    }

    changes.push({ from: range.from, insert: open })
    changes.push({ from: range.to, insert: close })
    ranges.push({
      anchor: range.from + offset + open.length,
      head: range.to + offset + open.length,
    })
    offset += open.length + close.length
  }

  return {
    changes,
    selection: ranges.length > 0 ? { anchor: ranges[0]!.anchor, head: ranges[0]!.head } : undefined,
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

export const toggleBold = (state: EditorState): TransactionSpec => toggleWrap(state, '**')
export const toggleItalic = (state: EditorState): TransactionSpec => toggleWrap(state, '*')
export const toggleInlineCode = (state: EditorState): TransactionSpec => toggleWrap(state, '`')
export const toggleStrikethrough = (state: EditorState): TransactionSpec => toggleWrap(state, '~~')
/** Highlights, colours included, are in highlights.ts. */
export { toggleHighlight } from './highlights'
/** `$x^2$` — the syntax every markdown renderer with maths agrees on. */
export const toggleMath = (state: EditorState): TransactionSpec => toggleWrap(state, '$')

/**
 * A display maths block, on its own lines.
 *
 * Separate from inline `$...$` because `$$` in the middle of a paragraph is not
 * a block anywhere - it has to start a line, and getting that wrong produces a
 * literal `$$` in every reader.
 */
export function insertMathBlock(state: EditorState): TransactionSpec {
  const range = state.selection.main
  const selected = state.doc.sliceString(range.from, range.to)
  const line = state.doc.lineAt(range.from)
  const lead = range.from === line.from ? '' : '\n'
  const insert = `${lead}$$\n${selected}\n$$\n`
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + lead.length + 3 + selected.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/** `[text](url)` with the cursor left in the url, or in the text if empty. */
export function insertLink(state: EditorState): TransactionSpec {
  const range = state.selection.main
  const text = state.doc.sliceString(range.from, range.to)
  const insert = `[${text}]()`
  return {
    changes: { from: range.from, to: range.to, insert },
    // Cursor inside the parentheses, ready for a URL.
    selection: { anchor: range.from + insert.length - 1 },
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/** `[[target]]`, cursor inside the brackets when nothing was selected. */
export function insertWikiLink(state: EditorState): TransactionSpec {
  const range = state.selection.main
  const text = state.doc.sliceString(range.from, range.to)
  const insert = `[[${text}]]`
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + 2 + text.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/** A fenced block around the selection, or an empty one with the cursor inside. */
export function insertCodeBlock(state: EditorState): TransactionSpec {
  const range = state.selection.main
  const selected = state.doc.sliceString(range.from, range.to)
  const line = state.doc.lineAt(range.from)
  const atLineStart = range.from === line.from
  const lead = atLineStart ? '' : '\n'
  const insert = `${lead}\`\`\`\n${selected}\n\`\`\`\n`
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + lead.length + 4 + selected.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/**
 * A horizontal rule.
 *
 * The blank line before it is not cosmetic. `---` directly under a line of text
 * is a *setext heading* in CommonMark - it turns the paragraph above into an
 * H2 instead of drawing a rule. That is why the old version appeared to "just
 * write ---" and do nothing: it wrote a heading marker.
 *
 * `***` would dodge the ambiguity, but `---` is what every other editor writes
 * and what the user will see elsewhere, so the fix is the blank line.
 */
export function insertHorizontalRule(state: EditorState): TransactionSpec {
  const line = state.doc.lineAt(state.selection.main.head)
  const emptyHere = line.text.trim() === ''
  const previousBlank = line.number === 1 || state.doc.line(line.number - 1).text.trim() === ''
  const next = line.number < state.doc.lines ? state.doc.line(line.number + 1) : null

  // Exactly one blank line above the rule. Sitting on a blank line is not
  // enough on its own: `text` / `` / `---` is fine, but `text` / `---` is a
  // setext heading, and the cursor's own blank line is where the rule goes.
  const before = emptyHere ? (previousBlank ? '' : '\n') : '\n\n'
  // The insert lands at the END of the current line, so the document's own
  // newline already follows it - adding another would leave a stray blank.
  const after = next !== null && next.text.trim() === '' ? '' : '\n'
  const insert = `${before}---${after}`

  return {
    changes: { from: line.to, insert },
    selection: { anchor: line.to + insert.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/*
 * Paragraph alignment lived here and has been removed.
 *
 * Markdown has no syntax for it, so the only portable implementation writes a
 * `<div align="...">` wrapper - and raw HTML in the file was rejected: it reads
 * as a bug rather than a feature when you open the note. There is no alternative
 * that both survives outside this app and stays out of the source, so the
 * feature is out rather than half-there. Revisit if a format ever gains it.
 */

/** Move the selected lines up or down, keeping the selection on them. */
export function moveLines(state: EditorState, direction: -1 | 1): TransactionSpec | null {
  const lines = selectedLines(state)
  const first = lines[0]
  const last = lines[lines.length - 1]
  if (!first || !last) return null

  const targetNumber = direction === -1 ? first.number - 1 : last.number + 1
  if (targetNumber < 1 || targetNumber > state.doc.lines) return null

  const target = state.doc.line(targetNumber)
  const block = state.doc.sliceString(first.from, last.to)
  const shift = direction === -1 ? -(target.text.length + 1) : target.text.length + 1

  const insert = direction === -1 ? `${block}\n${target.text}` : `${target.text}\n${block}`
  const from = direction === -1 ? target.from : first.from
  const to = direction === -1 ? last.to : target.to

  return {
    changes: { from, to, insert },
    selection: { anchor: first.from + shift, head: last.to + shift },
    scrollIntoView: true,
    userEvent: 'move.line',
  }
}
