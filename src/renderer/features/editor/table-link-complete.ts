import type { EditorView } from '@codemirror/view'
import { writeLink } from '../../app/link-writer'
import { fuzzyFilter } from '../../ui/fuzzy'
import { linkSources, middleEllipsis, OPEN_LINK, type LinkCandidate } from './link-complete'

/**
 * `[[` in a table cell being edited: the same list of notes as in the text.
 *
 * A cell is edited in its own `contenteditable` span, not in CodeMirror's text,
 * so the editor's autocomplete never sees it. This is that list for a cell: the
 * candidates come from the editor (`linkSources`), the look is the editor's own
 * (complete.css styles `.cm-tooltip-autocomplete.glass-surface` inside
 * `.cm-editor`, so the list is put there), and a pick writes the link Obsidian
 * would write, as the text's completion does. ↑ ↓ choose, Enter or Tab puts the
 * link in, Escape closes the list and leaves the cell as it is.
 */

const LIMIT = 12
const PATH_CHARS = 36

export type CellLinks = {
  /** A key while the list is open: true when the list took it (the table must not act on it). */
  onKey(event: KeyboardEvent): boolean
  close(): void
}

/** The text before the caret in the cell, when the caret is a plain caret inside it. */
function beforeCaret(el: HTMLElement): { text: string; range: Range } | null {
  const selection = el.ownerDocument.getSelection()
  if (selection === null || selection.rangeCount === 0 || !selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!el.contains(range.startContainer)) return null
  const head = el.ownerDocument.createRange()
  head.selectNodeContents(el)
  head.setEnd(range.startContainer, range.startOffset)
  return { text: head.toString(), range }
}

export function attachCellLinks(view: EditorView, el: HTMLElement): CellLinks {
  const sources = view.state.facet(linkSources)
  let list: HTMLElement | null = null
  let options: LinkCandidate[] = []
  let selected = 0

  const close = (): void => {
    list?.remove()
    list = null
    options = []
  }

  const render = (caret: DOMRect): void => {
    if (list === null) {
      list = document.createElement('div')
      list.className = 'cm-tooltip cm-tooltip-autocomplete glass-surface cm-tbl-links'
      list.setAttribute('role', 'listbox')
      list.setAttribute('aria-label', 'Notes')
      // Pressed, not clicked: a click would first take the caret out of the cell.
      list.addEventListener('mousedown', (event) => {
        event.preventDefault()
        const li = (event.target as HTMLElement).closest('li')
        const at = li === null ? -1 : Number(li.dataset['index'])
        if (at >= 0) pick(at)
      })
      view.dom.append(list)
    }
    const ul = document.createElement('ul')
    options.forEach((option, i) => {
      const li = document.createElement('li')
      li.setAttribute('role', 'option')
      li.dataset['index'] = String(i)
      if (i === selected) li.setAttribute('aria-selected', 'true')
      const label = document.createElement('span')
      label.className = 'cm-completionLabel'
      label.textContent = option.name
      li.append(label)
      if (option.folder !== '') {
        const folder = document.createElement('span')
        folder.className = 'cm-completionPath'
        folder.textContent = middleEllipsis(option.folder, PATH_CHARS)
        folder.title = option.folder
        li.append(folder)
      }
      ul.append(li)
    })
    list.replaceChildren(ul)
    Object.assign(list.style, { position: 'fixed', left: `${Math.round(caret.left)}px`, top: `${Math.round(caret.bottom + 4)}px` })
    ul.children[selected]?.scrollIntoView({ block: 'nearest' })
  }

  /** What is typed now: the list for an open `[[`, or none. */
  const refresh = (): void => {
    const at = beforeCaret(el)
    const match = at === null || sources === null ? null : OPEN_LINK.exec(at.text)
    const typed = match?.[1] ?? null
    // Past the note's name (`#heading`, `|alias`): no list, as in the text.
    if (at === null || sources === null || typed === null || typed.includes('#') || typed.includes('|')) return close()
    const all = sources.candidates()
    options = (typed === '' ? all.slice(0, LIMIT) : fuzzyFilter(typed, all, (c) => c.name).map((s) => s.item)).slice(0, LIMIT)
    if (options.length === 0) return close()
    selected = Math.min(selected, options.length - 1)
    render(at.range.getBoundingClientRect())
  }

  /** The `[[typed` before the caret becomes the whole link, closed once. */
  const pick = (index: number): void => {
    const option = options[index]
    const at = beforeCaret(el)
    const match = at === null ? null : OPEN_LINK.exec(at.text)
    if (option === undefined || at === null || match === null || sources === null) return close()
    const text = el.textContent ?? ''
    const end = at.text.length
    const start = end - match[0].length
    const after = text.slice(end)
    const rest = after.startsWith(']]') ? after.slice(2) : after
    const link = writeLink(option.path, sources.source(), sources.candidates())
    el.textContent = text.slice(0, start) + link + rest
    // The caret after the link, as after picking one in the text.
    const node = el.firstChild
    if (node !== null) {
      const caret = document.createRange()
      caret.setStart(node, start + link.length)
      caret.collapse(true)
      const selection = el.ownerDocument.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(caret)
    }
    close()
  }

  const onInput = (): void => {
    selected = 0
    refresh()
  }
  el.addEventListener('input', onInput)
  el.addEventListener('blur', close)

  return {
    onKey(event) {
      if (list === null) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        selected = (selected + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length
        refresh()
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        pick(selected)
      } else if (event.key === 'Escape') {
        close()
      } else {
        return false
      }
      event.preventDefault()
      event.stopPropagation()
      return true
    },
    close() {
      el.removeEventListener('input', onInput)
      el.removeEventListener('blur', close)
      close()
    },
  }
}
