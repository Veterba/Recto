import { insertCompletionText, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { commands } from '../../app/commands'
import { Icon } from '../../ui/Icon'
import * as md from './markdown-actions'
import { openLayer } from '../../ui/menu-host'
import { TablePicker } from './components/TablePicker'
import { insertTableSpec } from './table-editor'

/**
 * `/` at the start of a line, or after a space: the blocks a note can hold,
 * to put one in without knowing its Markdown - Notion's slash menu, in the
 * same glass list as `[[` (link-complete.ts). Typing after the `/` filters;
 * Enter puts the block in place of what was typed. The note stays plain
 * Markdown: a table is a pipe table, a calendar a ```calendar block.
 */

type Block = {
  label: string
  /** Shown under the label: what it is, or its shortcut. */
  detail: string
  icon: string
  /** The change, made where the `/` was, once the `/` and what was typed after it are gone. */
  make: (state: EditorState) => TransactionSpec | null
  /** Instead: a command that asks for something first (a picture's file). */
  command?: string
  /** Or something asked at the caret first (a table's size). */
  ask?: (view: EditorView) => void
}

/** The table's size, picked at the caret (TablePicker, as an 8 × 8 grid); Esc puts nothing in. */
function askTableSize(view: EditorView): void {
  const at = view.coordsAtPos(view.state.selection.main.head)
  if (at === null) return
  const anchor = new DOMRect(at.left, at.top, 0, at.bottom - at.top)
  openLayer((close) =>
    createElement(TablePicker, {
      anchor,
      trigger: null,
      onClose: () => {
        close()
        view.focus()
      },
      onPick: (columns: number, rows: number) => {
        close()
        view.dispatch(insertTableSpec(view.state, columns, rows))
        view.focus()
      },
    }),
  )
}

/** A block of lines put in on its own line, the caret at `caret` within it. */
function block(text: string, caret: number): (state: EditorState) => TransactionSpec {
  return (state) => {
    const at = state.selection.main.head
    const line = state.doc.lineAt(at)
    // On an empty line it takes the line; after words it goes on the next one.
    const empty = line.text.trim() === ''
    const insert = empty ? text : `\n${text}`
    const from = empty ? line.from : line.to
    return { changes: { from, to: empty ? line.to : line.to, insert }, selection: { anchor: from + (empty ? 0 : 1) + caret } }
  }
}

const CALENDAR = '```calendar\nview: month\n```\n'

export const BLOCKS: readonly Block[] = [
  { label: 'Text', detail: 'Plain text', icon: 'type', make: () => null },
  { label: 'Heading 1', detail: 'Big section heading', icon: 'heading-1', make: (s) => md.toggleHeading(s, 1) },
  { label: 'Heading 2', detail: 'Medium section heading', icon: 'heading-2', make: (s) => md.toggleHeading(s, 2) },
  { label: 'Heading 3', detail: 'Small section heading', icon: 'heading-3', make: (s) => md.toggleHeading(s, 3) },
  { label: 'Bulleted list', detail: 'A simple list', icon: 'list', make: md.toggleBulletList },
  { label: 'Numbered list', detail: 'A list with numbers', icon: 'list-ordered', make: md.toggleNumberedList },
  { label: 'To-do list', detail: 'Tasks with checkboxes', icon: 'list-checks', make: md.toggleChecklist },
  { label: 'Quote', detail: 'A quoted passage', icon: 'quote', make: md.toggleQuote },
  { label: 'Callout', detail: 'A boxed note', icon: 'info', make: block('> [!note]\n> ', 12) },
  { label: 'Code', detail: 'A block of code', icon: 'square-code', make: md.insertCodeBlock },
  { label: 'Table', detail: 'Rows and columns', icon: 'table', make: () => null, ask: askTableSize },
  { label: 'Calendar', detail: 'Events and dated notes', icon: 'calendar', make: block(CALENDAR, CALENDAR.length) },
  { label: 'Maths', detail: 'A block of LaTeX', icon: 'sigma', make: md.insertMathBlock },
  { label: 'Divider', detail: 'A line across', icon: 'minus', make: md.insertHorizontalRule },
  { label: 'Image', detail: 'A picture from your Mac', icon: 'image', make: () => null, command: 'editor:image' },
]

/** `/` and what has been typed after it, at the caret: at a line's start or after a space, not in code. */
const SLASH = /(?:^|\s)\/([\p{L}\p{N} -]{0,24})$/u

function inCode(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent !== null; node = node.parent)
    if (/^(FencedCode|CodeBlock|InlineCode|CodeText|HTMLBlock|MathBlock)$/.test(node.name)) return true
  return false
}

type BlockCompletion = Completion & { icon?: string }

/** The `/` menu as a completion source, for the editor's one autocomplete (link-complete.ts). */
export function slashCompletion(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos)
  const before = context.state.doc.sliceString(line.from, context.pos)
  const match = SLASH.exec(before)
  if (match === null || inCode(context.state, context.pos)) return null
  const typed = match[1] ?? ''
  // Words with a space in them stop it: `/` then a sentence is a sentence.
  if (/\s{2}/.test(typed)) return null
  const slashAt = context.pos - typed.length - 1
  const options: BlockCompletion[] = BLOCKS.map((b, i) => ({
    label: b.label,
    detail: b.detail,
    icon: b.icon,
    // In this order, as Notion lists them, not alphabetically; a better match still comes first.
    boost: (BLOCKS.length - i) / BLOCKS.length,
    apply: (view: EditorView, _c: Completion, _start: number, end: number) => {
      // The `/` and what followed it go first; then the block, where they were.
      view.dispatch(insertCompletionText(view.state, '', slashAt, end))
      const spec = b.make(view.state)
      if (spec !== null) {
        view.dispatch(spec)
        // A prefix put in front of the line (`# `, `- [ ] `) leaves the caret before it: after it, to type.
        if (spec.selection === undefined) view.dispatch({ selection: { anchor: view.state.doc.lineAt(view.state.selection.main.head).to } })
      }
      if (b.command !== undefined) void commands.run(b.command)
      view.focus()
      b.ask?.(view)
    },
  }))
  return { from: slashAt + 1, options, filter: true }
}

const markup = new Map<string, string>()
/** An icon as SVG text, drawn once: the list is CodeMirror's, not React's. */
const iconMarkup = (name: string): string => {
  let svg = markup.get(name)
  if (svg === undefined) {
    svg = renderToStaticMarkup(createElement(Icon, { name, size: 15 }))
    markup.set(name, svg)
  }
  return svg
}

/** The icon before a block's name in the list. */
export function renderBlockIcon(completion: Completion): Node | null {
  const icon = (completion as BlockCompletion).icon
  if (icon === undefined) return null
  const span = document.createElement('span')
  span.className = 'cm-completionBlockIcon'
  span.innerHTML = iconMarkup(icon)
  return span
}
