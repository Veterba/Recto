/**
 * When ⌘ counts as held on its own - the trigger for the hint overlay
 * (hint-overlay.ts).
 *
 * Every chord starts the same way: ⌘S, ⌘Z, ⌘C while typing, ⌘-click to open in
 * a new tab, ⌘-drag. So the overlay waits until ⌘ has been down alone for
 * HOLD_MS, and anything else in that time - another key (a modifier too), a
 * mouse button, a scroll - calls it off until ⌘ is let go and pressed again.
 * Letting go, or the window losing focus (⌘-Tab), puts it away at once.
 *
 * Pure apart from the timer, so the timing can be tested without a window.
 */

export const HOLD_MS = 400

/** The parts of a DOM event this reads; a real KeyboardEvent, PointerEvent or WheelEvent fits. */
export type HoldEvent = {
  type: string
  key?: string
  repeat?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
}

export type MetaHold = {
  handle: (event: HoldEvent) => void
  shown: () => boolean
}

export function createMetaHold(onChange: (shown: boolean) => void, delayMs = HOLD_MS): MetaHold {
  let state: 'idle' | 'waiting' | 'shown' = 'idle'
  let timer: ReturnType<typeof setTimeout> | undefined

  const reset = (): void => {
    clearTimeout(timer)
    timer = undefined
    const was = state
    state = 'idle'
    if (was === 'shown') onChange(false)
  }

  const handle = (event: HoldEvent): void => {
    switch (event.type) {
      case 'keydown':
        if (event.key === 'Meta') {
          if (event.repeat === true) return
          // ⌘ added to ⇧, ⌥ or ⌃ is a chord being made, not ⌘ alone.
          if (event.shiftKey === true || event.altKey === true || event.ctrlKey === true) return reset()
          if (state !== 'idle') return
          state = 'waiting'
          timer = setTimeout(() => {
            timer = undefined
            if (state !== 'waiting') return
            state = 'shown'
            onChange(true)
          }, delayMs)
          return
        }
        // Any other key. Showing again needs a fresh ⌘ press, which a held ⌘
        // does not send (modifiers do not repeat), so idle is enough.
        return reset()
      case 'keyup':
        if (event.key === 'Meta' || event.metaKey !== true) reset()
        return
      case 'pointermove':
        // ⌘ let go while another app had the keyboard: no keyup ever comes.
        if (event.metaKey !== true) reset()
        return
      case 'pointerdown':
      case 'wheel':
      case 'blur':
        return reset()
    }
  }

  return { handle, shown: () => state === 'shown' }
}
