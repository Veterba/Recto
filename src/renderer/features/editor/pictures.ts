import type { EditorView } from '@codemirror/view'

/**
 * A picture in a note, as `![[pic.png]]` and `![alt](pic.png)` draw it: the
 * image, a size kept from the last time it was seen, and a handle to resize it.
 *
 * - **No false "not found".** Until the vault's file list is read, a name that
 *   isn't found yet is drawn as a quiet empty box, not as missing (the editor
 *   draws it again once the list is there, live-preview.ts). "Not found" is
 *   said only when the file really is not there, or fails to load.
 * - **Shown at once, at its size.** Each picture's own size is remembered once
 *   it has loaded, and given to the next `<img>` of it as its width and height:
 *   the browser keeps that much room before a byte arrives, so the note does
 *   not jump when the picture lands, and decoding happens off the main thread.
 * - **Resized by dragging its corner.** The width is written into the link the
 *   way Obsidian writes it - `![[pic.png|420]]`, `![alt|420](pic.png)` - so the
 *   size travels with the note and reads the same in Obsidian. A double-click
 *   on the handle puts the picture back at its own size.
 */

const MIN_WIDTH = 48

/** Each picture's own size, by URL, once seen. */
const natural = new Map<string, { width: number; height: number }>()

/** `alt|420` -> the alt and the width, Obsidian's way of sizing a markdown image. */
export function splitAlt(alt: string): { alt: string; width: number | null } {
  const m = /^(.*?)\|(\d+)(?:x\d+)?$/.exec(alt)
  return m === null ? { alt, width: null } : { alt: m[1] ?? '', width: Number(m[2]) }
}

/** `420` or `420x300` (Obsidian's two forms) -> 420. */
export function widthOf(size: string | null): number | null {
  if (size === null) return null
  const width = Number.parseInt(size, 10)
  return Number.isFinite(width) && width > 0 ? width : null
}

/**
 * The picture's link with its width set (or taken away, for null), from the text
 * at `from` where its widget starts. Null when the text there is not a picture.
 */
export function withWidth(text: string, width: number | null): string | null {
  const embed = /^!\[\[([^\]|]+?)(\\?)(?:\|[^\]]*)?\]\]/.exec(text)
  // `\|` is a table cell's escaped pipe: kept as it was.
  if (embed !== null) return `![[${embed[1]}${width === null ? '' : `${embed[2]}|${width}`}]]`
  const image = /^!\[([^\]]*)\]\(([^)\s]+)\)/.exec(text)
  if (image !== null) {
    const { alt } = splitAlt(image[1] ?? '')
    return `![${alt}${width === null ? '' : `|${width}`}](${image[2]})`
  }
  return null
}

/** Write the width into the link the widget `dom` stands for: one undo step. */
function writeWidth(view: EditorView, dom: HTMLElement, width: number | null): void {
  const from = view.posAtDOM(dom)
  const line = view.state.doc.lineAt(from)
  const text = view.state.doc.sliceString(from, line.to)
  const next = withWidth(text, width)
  if (next === null) return
  const old = /^!\[\[[^\]]*\]\]|^!\[[^\]]*\]\([^)\s]+\)/.exec(text)?.[0] ?? ''
  if (old === next) return
  view.dispatch({ changes: { from, to: from + old.length, insert: next }, userEvent: 'input.resize' })
}

/** The quiet box drawn while the vault's file list is still being read. */
export function waitingPicture(wrap: HTMLElement): HTMLElement {
  wrap.classList.add('is-waiting')
  return wrap
}

/** Fill `wrap` with the picture at `url`, at `width` (or its own size), with its resize handle. */
export function drawPicture(view: EditorView, wrap: HTMLElement, url: string, alt: string, width: number | null, missing: string): HTMLElement {
  const img = document.createElement('img')
  img.alt = alt
  img.decoding = 'async'
  const known = natural.get(url)
  // Room kept for it before it loads: its own size, scaled by max-width and the width set.
  if (known !== undefined) {
    img.width = known.width
    img.height = known.height
  }
  if (width !== null) img.style.width = `${width}px`
  img.addEventListener('load', () => natural.set(url, { width: img.naturalWidth, height: img.naturalHeight }))
  img.addEventListener('error', () => {
    wrap.classList.add('is-missing')
    wrap.textContent = missing
  })
  img.src = url
  wrap.append(img)

  // The corner handle: drag to resize, double-click for the picture's own size.
  const handle = document.createElement('span')
  handle.className = 'cm-image-resize'
  handle.setAttribute('role', 'slider')
  handle.setAttribute('aria-label', 'Resize the picture')
  handle.title = 'Drag to resize\nDouble-click for its own size'
  wrap.append(handle)
  const stop = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
  }
  handle.addEventListener('mousedown', stop)
  handle.addEventListener('dblclick', (event) => {
    stop(event)
    writeWidth(view, wrap, null)
  })
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    stop(event)
    handle.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startWidth = img.getBoundingClientRect().width
    const most = view.contentDOM.clientWidth
    let next = Math.round(startWidth)
    wrap.classList.add('is-resizing')
    const move = (e: PointerEvent): void => {
      next = Math.round(Math.max(MIN_WIDTH, Math.min(most, startWidth + e.clientX - startX)))
      img.style.width = `${next}px`
      wrap.dataset['size'] = `${next} px`
    }
    const up = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      wrap.classList.remove('is-resizing')
      delete wrap.dataset['size']
      if (next !== Math.round(startWidth)) writeWidth(view, wrap, next)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  })
  return wrap
}
