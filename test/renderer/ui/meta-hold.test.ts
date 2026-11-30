import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMetaHold, HOLD_MS } from '../../../src/renderer/ui/meta-hold'

/**
 * The ⌘ overlay's trigger: ⌘ held alone for HOLD_MS shows it; a chord, a
 * click, a scroll or losing the window never lets it flash.
 */

const meta = { type: 'keydown', key: 'Meta', metaKey: true }
const metaUp = { type: 'keyup', key: 'Meta', metaKey: false }
const keyWithMeta = (key: string) => ({ type: 'keydown', key, metaKey: true })

let changes: boolean[] = []
const hold = () => createMetaHold((shown) => changes.push(shown))

beforeEach(() => {
  vi.useFakeTimers()
  changes = []
})
afterEach(() => vi.useRealTimers())

describe('the ⌘ hold', () => {
  it('shows once ⌘ has been held alone for the delay, not before', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS - 1)
    expect(h.shown()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(h.shown()).toBe(true)
    expect(changes).toEqual([true])
  })

  it('goes the moment ⌘ is let go, and never shows if let go early', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS)
    h.handle(metaUp)
    expect(changes).toEqual([true, false])

    changes = []
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS / 2)
    h.handle(metaUp)
    vi.advanceTimersByTime(HOLD_MS * 2)
    expect(changes).toEqual([])
  })

  it('⌘S cancels it, and ⌘ still held after the S does not bring it back', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(100)
    h.handle(keyWithMeta('s'))
    h.handle({ type: 'keyup', key: 's', metaKey: true })
    vi.advanceTimersByTime(HOLD_MS * 3)
    expect(changes).toEqual([])
    // A fresh press arms it again.
    h.handle(metaUp)
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS)
    expect(changes).toEqual([true])
  })

  it('a key pressed while it shows puts it away', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS)
    h.handle(keyWithMeta('z'))
    expect(changes).toEqual([true, false])
  })

  it('⌘-click, ⌘-drag and ⌘-scroll cancel it', () => {
    for (const type of ['pointerdown', 'wheel']) {
      changes = []
      const h = hold()
      h.handle(meta)
      vi.advanceTimersByTime(100)
      h.handle({ type, metaKey: true })
      vi.advanceTimersByTime(HOLD_MS * 2)
      expect(changes).toEqual([])
    }
  })

  it('losing the window hides it, as does a pointer that comes back without ⌘', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS)
    h.handle({ type: 'blur' })
    expect(changes).toEqual([true, false])

    changes = []
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS)
    // Moving with ⌘ still down changes nothing.
    h.handle({ type: 'pointermove', metaKey: true })
    expect(h.shown()).toBe(true)
    h.handle({ type: 'pointermove', metaKey: false })
    expect(changes).toEqual([true, false])
  })

  it('⌘ added to another modifier is a chord, not ⌘ alone', () => {
    const h = hold()
    h.handle({ ...meta, shiftKey: true })
    vi.advanceTimersByTime(HOLD_MS * 2)
    expect(changes).toEqual([])
    // ⇧ after ⌘ cancels too.
    h.handle(metaUp)
    h.handle(meta)
    h.handle({ type: 'keydown', key: 'Shift', metaKey: true, shiftKey: true })
    vi.advanceTimersByTime(HOLD_MS * 2)
    expect(changes).toEqual([])
  })

  it('a repeated ⌘ keydown does not restart the wait', () => {
    const h = hold()
    h.handle(meta)
    vi.advanceTimersByTime(HOLD_MS - 100)
    h.handle({ ...meta, repeat: true })
    vi.advanceTimersByTime(100)
    expect(changes).toEqual([true])
  })
})
