import { completionStatus, startCompletion } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { StateEffect, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ContextMenu, type MenuItem } from '../../ui/ContextMenu'
import { Icon } from '../../ui/Icon'
import { openLayer } from '../../ui/menu-host'
import { pressOrDrag } from '../../ui/press-or-drag'
import { trimEnd } from './folding'
import { isLivePreviewOn } from './live-preview-state'
import { splitPrefix } from './markdown-actions'

/**
 * Notion's handles beside the block under the pointer, in Live Preview: `+`
 * puts an empty line below it with the `/` menu open (slash-menu.ts), `⋮⋮`
 * drags the block somewhere else in the note, or, clicked, opens a menu:
 * delete, duplicate, turn into.
 *
 * A block is what Markdown makes one: a paragraph, a heading, a list item with
 * what is nested under it, a quote, a table, a code, maths or calendar block
 * whole. Moving one moves its lines; the note stays plain Markdown.
 *
 * One pair of handles for the whole editor, placed where the pointer is,
 * rather than a widget on every line: nothing in the text moves when they
 * appear, and the fold arrows keep the column next to the text.
 */

/** A block, by its lines: from the start of its first to the end of its last. */
export type Block = {
  from: number
  to: number
  /** `list`: a list item; `text`: a paragraph, heading or quote; `whole`: anything else; `empty`: a blank line. */
  kind: 'list' | 'text' | 'whole' | 'empty'
}

/** The block on this line, or null for the front matter. */
export function blockAt(state: EditorState, lineNumber: number): Block | null {
  const { doc } = state
  // The front matter is the properties panel, not a block.
  if (doc.lines >= 2 && /^---\s*$/.test(doc.line(1).text)) {
    for (let n = 2; n <= doc.lines; n++) {
      if (!/^---\s*$/.test(doc.line(n).text)) continue
      if (lineNumber <= n) return null
      break
    }
  }
  const line = doc.line(lineNumber)
  if (line.text.trim() === '') return { from: line.from, to: line.to, kind: 'empty' }
  const lead = /^\s*/.exec(line.text)?.[0].length ?? 0
  let item = null
  let top = null
  for (let node = syntaxTree(state).resolveInner(line.from + lead, 1); node.parent !== null; node = node.parent) {
    if (item === null && node.name === 'ListItem') item = node
    top = node
  }
  // Text straight in the document, outside any block the parser made.
  if (top === null) return { from: line.from, to: line.to, kind: 'text' }
  const node = item ?? top
  const from = state.doc.lineAt(node.from).from
  // A node may end just past its last line's break; its last line is the one before that.
  const to = trimEnd(state, from, state.doc.lineAt(node.to > node.from ? node.to - 1 : node.to).to)
  const kind = item !== null ? 'list' : /^(Paragraph|ATXHeading\d|Blockquote)$/.test(top.name) && !/^\s*>\s*\[!/.test(line.text) ? 'text' : 'whole'
  return { from, to: Math.max(to, line.to), kind }
}

const indentOf = (text: string): number => /^[ \t]*/.exec(text)?.[0].replace(/\t/g, '    ').length ?? 0

function reindent(text: string, by: number): string {
  if (by === 0) return text
  return text
    .split('\n')
    .map((l) => (by > 0 ? (l === '' ? l : ' '.repeat(by) + l) : l.replace(new RegExp(`^ {0,${-by}}`), '')))
    .join('\n')
}

/** What taking a block out removes: its lines, and one blank line beside it so no double gap is left. */
function removal(state: EditorState, block: Block): { from: number; to: number } {
  const { doc } = state
  if (block.to >= doc.length) {
    // The last block: back to the end of the last line with something on it before it.
    let from = block.from
    while (from > 0) {
      const prev = doc.lineAt(from - 1)
      from = prev.text.trim() === '' ? prev.from : prev.to
      if (prev.text.trim() !== '') break
    }
    return { from, to: block.to }
  }
  const to = block.to + 1
  if (block.kind === 'list') return { from: block.from, to }
  const after = doc.lineAt(to)
  if (after.text.trim() === '' && after.to < doc.length) return { from: block.from, to: after.to + 1 }
  const before = block.from > 0 ? doc.lineAt(block.from - 1) : null
  if (before !== null && before.text.trim() === '') return { from: before.from, to }
  return { from: block.from, to }
}

/**
 * The block's text put in at `at` (the start of a line, or the end of the
 * note): a list item among list items as it is, indented as `beside` is;
 * anything else with a blank line either side, or it would run into its
 * neighbours as one paragraph.
 */
function placed(state: EditorState, text: string, block: Block, at: number, beside: Block): string {
  const { doc } = state
  const atEnd = at === doc.length && doc.lineAt(at).from !== at
  if (block.kind === 'list' && beside.kind === 'list') {
    const by = indentOf(doc.lineAt(beside.from).text) - indentOf(doc.lineAt(block.from).text)
    const moved = reindent(text, by)
    return atEnd ? `\n${moved}` : `${moved}\n`
  }
  const above = at > 0 ? doc.lineAt(atEnd ? at : at - 1) : null
  const below = atEnd || at >= doc.length ? null : doc.lineAt(at)
  const gapAbove = above !== null && above.text.trim() !== '' ? '\n' : ''
  const gapBelow = below !== null && below.text.trim() !== '' ? '\n' : ''
  return atEnd ? `\n${gapAbove}${text}` : `${gapAbove}${text}\n${gapBelow}`
}

/** The block moved to `at`, beside the block `beside`; null where it already is. */
export function moveBlock(state: EditorState, block: Block, at: number, beside: Block): TransactionSpec | null {
  const gone = removal(state, block)
  if (at >= gone.from && at <= gone.to) return null
  const text = state.doc.sliceString(block.from, block.to)
  return {
    changes: [
      { from: gone.from, to: gone.to },
      { from: at, insert: placed(state, text, block, at, beside) },
    ],
    userEvent: 'move.block',
  }
}

export function deleteBlock(state: EditorState, block: Block): TransactionSpec {
  return { changes: removal(state, block), userEvent: 'delete.block' }
}

export function duplicateBlock(state: EditorState, block: Block): TransactionSpec {
  const text = state.doc.sliceString(block.from, block.to)
  return { changes: { from: block.to, insert: block.kind === 'list' ? `\n${text}` : `\n\n${text}` }, userEvent: 'input.block' }
}

const TURN_INTO: readonly { label: string; icon: string; prefix: (i: number) => string }[] = [
  { label: 'Text', icon: 'type', prefix: () => '' },
  { label: 'Heading 1', icon: 'heading-1', prefix: () => '# ' },
  { label: 'Heading 2', icon: 'heading-2', prefix: () => '## ' },
  { label: 'Heading 3', icon: 'heading-3', prefix: () => '### ' },
  { label: 'Bulleted list', icon: 'list', prefix: () => '- ' },
  { label: 'Numbered list', icon: 'list-ordered', prefix: (i) => `${i + 1}. ` },
  { label: 'To-do list', icon: 'list-checks', prefix: () => '- [ ] ' },
  { label: 'Quote', icon: 'quote', prefix: () => '> ' },
]

/** A text block given another prefix: every line of a paragraph or quote, the first of a list item. */
export function turnInto(state: EditorState, block: Block, prefix: (i: number) => string): TransactionSpec {
  const first = state.doc.lineAt(block.from).number
  const last = block.kind === 'list' ? first : state.doc.lineAt(block.to).number
  const changes = []
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n)
    const { indent, body } = splitPrefix(line.text)
    const next = `${indent}${prefix(n - first)}${body}`
    if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
  }
  return { changes, userEvent: 'input.format' }
}

/** An empty line below the block, the `/` menu open on it; on a blank line, that line. */
/** What `+` put in, to take back if the `/` menu closes with nothing chosen. */
const putIn = StateEffect.define<{ from: number; text: string; was: string }>()

export function insertBelow(view: EditorView, block: Block): void {
  const { doc } = view.state
  if (block.kind === 'empty') {
    const was = doc.sliceString(block.from, block.to)
    view.dispatch({
      changes: { from: block.from, to: block.to, insert: '/' },
      selection: { anchor: block.from + 1 },
      effects: putIn.of({ from: block.from, text: '/', was }),
    })
  } else {
    const next = block.to < doc.length ? doc.lineAt(block.to + 1) : null
    const gapBelow = next !== null && next.text.trim() !== '' ? '\n' : ''
    const insert = `\n\n/${gapBelow}`
    view.dispatch({
      changes: { from: block.to, insert },
      selection: { anchor: block.to + 3 },
      scrollIntoView: true,
      effects: putIn.of({ from: block.to, text: insert, was: '' }),
    })
  }
  view.focus()
  startCompletion(view)
}

const icon = (name: string): string => renderToStaticMarkup(createElement(Icon, { name, size: 15 }))

class Handles {
  private readonly box: HTMLDivElement
  private readonly mark: HTMLDivElement
  private readonly line: HTMLDivElement
  private block: Block | null = null
  /** While the menu is open or a block is dragged, the handles stay where they are. */
  private held = false
  /** Where the pointer last was over the note, to place the handles again when the note is laid out anew. */
  private pointerY: number | null = null

  constructor(private readonly view: EditorView) {
    this.box = document.createElement('div')
    this.box.className = 'cm-block-handles'
    const plus = document.createElement('button')
    plus.className = 'cm-block-handle cm-block-handle--plus'
    plus.setAttribute('aria-label', 'Add a block below')
    plus.title = 'Add a block below'
    plus.innerHTML = icon('plus')
    const grip = document.createElement('button')
    grip.className = 'cm-block-handle cm-block-handle--grip'
    grip.setAttribute('aria-label', 'Drag to move, click for more')
    grip.title = 'Drag to move\nClick for more'
    grip.innerHTML = icon('grip-vertical')
    this.box.append(plus, grip)
    // The block being moved, and where it will land.
    this.mark = document.createElement('div')
    this.mark.className = 'cm-block-drag-source'
    this.line = document.createElement('div')
    this.line.className = 'cm-block-drop-line'
    view.scrollDOM.append(this.box, this.mark, this.line)
    this.hide()

    // Pressed, not clicked: a click would first put the caret in the editor.
    plus.addEventListener('mousedown', (e) => {
      e.preventDefault()
      if (this.block !== null) insertBelow(view, this.block)
      this.hide()
    })
    grip.addEventListener('mousedown', (e) => e.preventDefault())
    grip.addEventListener('pointerdown', (e) => {
      const block = this.block
      if (block === null || e.button !== 0) return
      this.held = true
      pressOrDrag(e, {
        onClick: () => this.openMenu(block, grip),
        onDrag: (_x, y) => this.drag(block, y),
      })
    })
    view.scrollDOM.addEventListener('mousemove', this.onMove)
    view.scrollDOM.addEventListener('mouseleave', this.onLeave)
  }

  private readonly onMove = (event: MouseEvent): void => {
    if (this.held) return
    if (event.buttons !== 0 || !isLivePreviewOn(this.view) || !this.view.state.facet(EditorView.editable)) return this.hide()
    if (this.box.contains(event.target as Node)) return
    this.pointerY = event.clientY
    const block = this.blockAtY(event.clientY)
    if (block === null) return this.hide()
    this.show(block)
  }

  private readonly onLeave = (event: MouseEvent): void => {
    if (this.held || (event.relatedTarget instanceof Node && this.view.scrollDOM.contains(event.relatedTarget))) return
    this.pointerY = null
    this.hide()
  }

  /** The note was laid out again (an image loaded, a widget drawn): the handles go back beside the block under the pointer. */
  replace(): void {
    if (this.held || this.box.hidden || this.pointerY === null) return
    const y = this.pointerY
    this.view.requestMeasure({
      read: () => this.blockAtY(y),
      write: (block) => (block === null ? this.hide() : this.show(block)),
    })
  }

  /*
   * Geometry is read from the DOM, not from CodeMirror's height map: a widget
   * that changes size on its own (the properties, a calendar) leaves the map
   * stale until the next edit, and the handles went beside the wrong line.
   */

  /** The content's child - a line or a block widget - at height `y` in the window. */
  private elementAtY(y: number): HTMLElement | null {
    const content = this.view.contentDOM
    const box = content.getBoundingClientRect()
    if (y < box.top || y > box.bottom) return null
    let hit: Element | null = document.elementFromPoint(box.left + 2, y)
    while (hit !== null && hit.parentElement !== content) hit = hit.parentElement
    if (hit instanceof HTMLElement) return hit
    // In a gap between two lines (a heading's margin), or under something floating: the nearest line.
    let nearest: HTMLElement | null = null
    let distance = Infinity
    for (const child of content.children) {
      const r = child.getBoundingClientRect()
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
      if (d < distance && child instanceof HTMLElement) [nearest, distance] = [child, d]
    }
    return nearest
  }

  private blockAtY(y: number): Block | null {
    const element = this.elementAtY(y)
    // The properties above the first line are no block.
    if (element === null || element.classList.contains('cm-props')) return null
    return blockAt(this.view.state, this.view.state.doc.lineAt(this.view.posAtDOM(element)).number)
  }

  /** The content's child holding the line at `pos`. */
  private elementAt(pos: number): HTMLElement | null {
    const content = this.view.contentDOM
    const { node, offset } = this.view.domAtPos(pos)
    let el: Node | null = node === content ? (content.childNodes[offset] ?? content.lastChild) : node
    while (el !== null && el.parentNode !== content) el = el.parentNode
    return el instanceof HTMLElement ? el : null
  }

  /** The top and bottom of the line at `pos`, in the window. */
  private rectAt(pos: number): { top: number; bottom: number } {
    const rect = this.elementAt(pos)?.getBoundingClientRect()
    return rect === undefined ? { top: 0, bottom: 0 } : { top: rect.top, bottom: rect.bottom }
  }

  /** A height in the window, as a `top` in the scroller the handles are placed in. */
  private inScroller(y: number): number {
    const scroller = this.view.scrollDOM
    return y - scroller.getBoundingClientRect().top + scroller.scrollTop
  }

  /** The middle of a block's first line, in the window. */
  private firstLineMiddle(block: Block): number {
    const { view } = this
    if (block.kind !== 'whole' && block.kind !== 'empty') {
      const text = view.state.doc.lineAt(block.from).text
      const coords = view.coordsAtPos(block.from + (/^\s*/.exec(text)?.[0].length ?? 0), 1)
      if (coords !== null) return (coords.top + coords.bottom) / 2
    }
    const { top, bottom } = this.rectAt(block.from)
    return top + Math.min(bottom - top, view.defaultLineHeight) / 2
  }

  private left(): number {
    const { view } = this
    return view.contentDOM.getBoundingClientRect().left - view.scrollDOM.getBoundingClientRect().left + view.scrollDOM.scrollLeft
  }

  private show(block: Block): void {
    this.block = block
    this.box.style.top = `${Math.round(this.inScroller(this.firstLineMiddle(block)))}px`
    this.box.style.left = `${Math.round(this.left())}px`
    this.box.hidden = false
  }

  hide(): void {
    if (this.held) return
    this.block = null
    this.box.hidden = true
    this.mark.hidden = true
    this.line.hidden = true
  }

  private openMenu(block: Block, grip: HTMLElement): void {
    const { view } = this
    const run = (spec: TransactionSpec): void => {
      view.dispatch(spec)
      view.focus()
    }
    const items: MenuItem[] = [
      { kind: 'item', label: 'Delete', icon: 'trash', danger: true, run: () => run(deleteBlock(view.state, block)) },
    ]
    if (block.kind !== 'empty') items.unshift({ kind: 'item', label: 'Duplicate', icon: 'copy', run: () => run(duplicateBlock(view.state, block)) })
    if (block.kind === 'text' || block.kind === 'list') {
      items.push({ kind: 'separator' }, { kind: 'heading', label: 'Turn into' })
      for (const t of TURN_INTO) items.push({ kind: 'item', label: t.label, icon: t.icon, run: () => run(turnInto(view.state, block, t.prefix)) })
    }
    const rect = grip.getBoundingClientRect()
    grip.classList.add('is-active')
    openLayer(
      (close) => createElement(ContextMenu, { items, at: { x: rect.left, y: rect.bottom + 4 }, onClose: close }),
      () => {
        grip.classList.remove('is-active')
        this.held = false
        this.hide()
      },
    )
  }

  private drag(block: Block, startY: number): void {
    const { view } = this
    const scroller = view.scrollDOM
    const top = this.rectAt(block.from).top
    this.mark.style.top = `${this.inScroller(top)}px`
    this.mark.style.height = `${this.rectAt(block.to).bottom - top}px`
    this.mark.style.left = `${this.left()}px`
    this.mark.style.width = `${view.contentDOM.clientWidth}px`
    this.mark.hidden = false
    document.body.classList.add('is-dragging-block')

    let target: { at: number; beside: Block } | null = null
    const aim = (y: number): void => {
      // Near the scroller's top or bottom edge, it scrolls.
      const box = scroller.getBoundingClientRect()
      if (y < box.top + 40) scroller.scrollTop -= 12
      else if (y > box.bottom - 40) scroller.scrollTop += 12
      const content = view.contentDOM.getBoundingClientRect()
      const over = this.blockAtY(Math.min(Math.max(y, content.top + 1), content.bottom - 1))
      if (over === null) {
        target = null
        this.line.hidden = true
        return
      }
      const top = this.rectAt(over.from).top
      const bottom = this.rectAt(over.to).bottom
      const before = y < (top + bottom) / 2
      const at = before ? over.from : over.to >= view.state.doc.length ? view.state.doc.length : over.to + 1
      target = moveBlock(view.state, block, at, over) === null ? null : { at, beside: over }
      this.line.hidden = target === null
      this.line.style.top = `${this.inScroller(before ? top : bottom) - 1}px`
      this.line.style.left = `${this.left()}px`
      this.line.style.width = `${view.contentDOM.clientWidth}px`
    }
    const move = (e: PointerEvent): void => aim(e.clientY)
    const end = (drop: boolean): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', key, true)
      document.body.classList.remove('is-dragging-block')
      this.held = false
      this.hide()
      if (drop && target !== null) {
        const spec = moveBlock(view.state, block, target.at, target.beside)
        if (spec !== null) view.dispatch(spec)
      }
    }
    const up = (): void => end(true)
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      end(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', key, true)
    aim(startY)
  }

  destroy(): void {
    this.view.scrollDOM.removeEventListener('mousemove', this.onMove)
    this.view.scrollDOM.removeEventListener('mouseleave', this.onLeave)
    this.box.remove()
    this.mark.remove()
    this.line.remove()
  }
}

export const blockHandles = ViewPlugin.fromClass(
  class {
    readonly handles: Handles
    /** What `+` put in, while its `/` menu is up: `open` once the menu has shown. */
    private pending: { from: number; to: number; text: string; was: string; open: boolean } | null = null
    constructor(view: EditorView) {
      this.handles = new Handles(view)
    }
    update(update: ViewUpdate): void {
      this.takeBackUnused(update)
      // Typed into: the handles were for a block that has changed, and the next pointer move puts them back.
      if (update.docChanged) this.handles.hide()
      else if (update.geometryChanged || update.viewportChanged) this.handles.replace()
    }
    /** The `/` menu from `+` closed with nothing chosen: what `+` put in goes, so no lone `/` is left. */
    private takeBackUnused(update: ViewUpdate): void {
      for (const tr of update.transactions)
        for (const e of tr.effects)
          if (e.is(putIn)) this.pending = { from: e.value.from, to: e.value.from + e.value.text.length, text: e.value.text, was: e.value.was, open: false }
      const p = this.pending
      if (p === null) return
      if (update.docChanged && !update.transactions.some((tr) => tr.effects.some((e) => e.is(putIn))))
        Object.assign(p, { from: update.changes.mapPos(p.from, -1), to: update.changes.mapPos(p.to, 1) })
      if (completionStatus(update.state) !== null) {
        p.open = true
        return
      }
      if (!p.open) return
      this.pending = null
      // Typed after the `/` or a block chosen: the text is not what `+` left, and stays.
      if (update.state.doc.sliceString(p.from, p.to) !== p.text) return
      const view = update.view
      void Promise.resolve().then(() => view.dispatch({ changes: { from: p.from, to: p.to, insert: p.was } }))
    }
    destroy(): void {
      this.handles.destroy()
    }
  },
)
