import { WidgetType, type EditorView } from '@codemirror/view'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { embedSource } from '../editor/rich-widgets'
import { withCalendarSetting } from '@shared/calendar'
import { CalendarBlock } from './CalendarBlock'
import './styles/calendar.css'

/**
 * Where a calendar opens a note: the app's own way of opening a file, given
 * once at start (use-register-views.tsx), as other views are given theirs.
 */
let openFile: (path: string) => void = () => {}
export const setCalendarOpenFile = (open: (path: string) => void): void => {
  openFile = open
}

/** A ```calendar fence, ```calendar line to closing fence, drawn as the calendar (CalendarBlock.tsx). */
export const CALENDAR_FENCE = /^\s*(`{3,}|~{3,})\s*calendar\s*$/i

const roots = new WeakMap<HTMLElement, Root>()

export class CalendarWidget extends WidgetType {
  constructor(
    /** The block's lines, between its fences. */
    readonly source: string,
    /** Where its first line starts: the caret goes there to show the block as text. */
    readonly inside: number,
  ) {
    super()
  }

  override eq(other: CalendarWidget): boolean {
    return other.source === this.source && other.inside === this.inside
  }

  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    this.render(dom, view)
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div')
    dom.className = 'cm-calendar'
    this.render(dom, view)
    return dom
  }

  private render(dom: HTMLElement, view: EditorView): void {
    let root = roots.get(dom)
    if (root === undefined) {
      root = createRoot(dom)
      roots.set(dom, root)
    }
    root.render(
      createElement(CalendarBlock, {
        source: this.source,
        notePath: view.state.facet(embedSource)(),
        openFile: (path: string) => openFile(path),
        onEditSource: () => {
          view.dispatch({ selection: { anchor: this.inside } })
          view.focus()
        },
        // Dragged to a new height: written in the block as `height:`, so the note keeps it.
        onResize: (height: number) => {
          const next = withCalendarSetting(this.source, 'height', String(height))
          view.dispatch({
            changes: this.source === '' ? { from: this.inside, insert: `\n${next}` } : { from: this.inside, to: this.inside + this.source.length, insert: next },
            userEvent: 'input.calendar',
          })
        },
      }),
    )
  }

  override destroy(dom: HTMLElement): void {
    const root = roots.get(dom)
    roots.delete(dom)
    // Unmounted after the editor's own update, never inside React's render.
    if (root !== undefined) queueMicrotask(() => root.unmount())
  }

  /** Its clicks, keys and drags are its own: the editor does not move the caret for them. */
  override ignoreEvent(): boolean {
    return true
  }
}
