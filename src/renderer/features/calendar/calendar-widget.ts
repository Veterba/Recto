import { WidgetType, type EditorView } from '@codemirror/view'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { embedSource } from '../editor/rich-widgets'
import { parseCalendarBlock, withCalendarSetting } from '@shared/calendar'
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
const observers = new WeakMap<HTMLElement, ResizeObserver>()
/** The block each element shows now: `updateDOM` gives an element a new block. */
const sources = new WeakMap<HTMLElement, string>()

/**
 * Each calendar's height as last drawn, by its block's text. CodeMirror drops a block's DOM once it is
 * scrolled far out of view and draws it again on the way back; told nothing, it guessed the height from
 * the block's few lines of text, then found the real one, and corrected the scroll by the difference -
 * which pushed the calendar out of view again, over and over, scrolling up towards it.
 */
const heights = new Map<string, number>()

/** Before a calendar is first drawn: its bar over the grid, and each view's grid as tall as it needs (measured). */
const BAR_PX = 43
const GRID_PX = { month: 578, week: 539 } as const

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

  /** As tall as it was last drawn - or, not drawn yet, as its view and `height:` make it - so the scroll is right before it is drawn. */
  override get estimatedHeight(): number {
    const drawn = heights.get(this.source)
    if (drawn !== undefined) return drawn
    const block = parseCalendarBlock(this.source)
    return (block.height ?? GRID_PX[block.view]) + BAR_PX
  }

  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    this.render(dom, view)
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div')
    dom.className = 'cm-calendar'
    // Drawn now, not on React's next turn: CodeMirror measures the block as soon as it is in the page, and
    // an empty one measured is a wrong height to correct later.
    flushSync(() => this.render(dom, view))
    const observer = new ResizeObserver(() => {
      const source = sources.get(dom)
      if (source !== undefined && dom.isConnected && dom.offsetHeight > 0) heights.set(source, dom.offsetHeight)
    })
    observer.observe(dom)
    observers.set(dom, observer)
    return dom
  }

  private render(dom: HTMLElement, view: EditorView): void {
    sources.set(dom, this.source)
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
    observers.get(dom)?.disconnect()
    observers.delete(dom)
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
