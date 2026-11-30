import { describe, expect, it } from 'vitest'
import { layoutHints, spread, type Box, type HintItem, type HintSpot } from '../../../src/renderer/ui/hint-layout'

/**
 * Keys of the ⌘ overlay: one straight row beside each bar, each key on its
 * own control, above and below in turn only when one row is too tight, never
 * on top of each other.
 */

const VIEW = { width: 1200, height: 800 }
const H = 16

const button = (left: number, top: number, size = 28): Box => ({ left, top, width: size, height: size })
const item = (anchor: Box, width: number, side: HintItem['side'] = 'bottom', avoid?: Box[]): HintItem => ({
  anchor,
  width,
  height: H,
  side,
  ...(avoid === undefined ? {} : { avoid }),
})
const boxOf = (items: HintItem[], spots: (HintSpot | null)[], i: number): Box => ({
  left: spots[i]!.x,
  top: spots[i]!.y,
  width: items[i]!.width,
  height: items[i]!.height,
})
const overlap = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
/** Every key covers its control's middle, where its pointer is. */
const onItsControl = (items: HintItem[], spots: (HintSpot | null)[]): void => {
  spots.forEach((spot, i) => {
    const box = boxOf(items, spots, i)
    const middle = items[i]!.anchor.left + items[i]!.anchor.width / 2
    expect(middle).toBeGreaterThan(box.left)
    expect(middle).toBeLessThan(box.left + box.width)
    expect(spot!.x + spot!.tail).toBeCloseTo(middle, -0.5)
  })
}
const apart = (items: HintItem[], spots: (HintSpot | null)[]): void => {
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++) expect(overlap(boxOf(items, spots, i), boxOf(items, spots, j))).toBe(false)
}

describe('spread', () => {
  it('leaves keys that fit where they want to be, and slides neighbours apart evenly', () => {
    expect(spread([100, 300], [40, 40], 0, 1000)).toEqual([80, 280])
    // Two 60 px keys wanting centres 30 px apart: moved apart around their midpoint.
    expect(spread([100, 130], [60, 60], 0, 1000)).toEqual([53, 117])
  })

  it('keeps them inside the bounds, or says they do not fit', () => {
    expect(spread([10], [60], 4, 1000)).toEqual([4])
    expect(spread([500, 510], [600, 600], 0, 1000)).toBeNull()
  })
})

describe('layoutHints', () => {
  it('puts a lone key centred on its side of the control, its pointer at the middle', () => {
    expect(layoutHints([item(button(100, 100), 30)], VIEW)).toEqual([{ x: 99, y: 135, side: 'bottom', tail: 15 }])
  })

  it('a bar with room: one straight row, each key on its button', () => {
    // The canvas tools: 40 px apart, one letter each.
    const items = Array.from({ length: 11 }, (_, i) => item(button(300 + i * 40, 700), 18, 'top'))
    const spots = layoutHints(items, VIEW)
    expect(spots.every((s) => s?.side === 'top')).toBe(true)
    expect(new Set(spots.map((s) => s!.y)).size).toBe(1)
    onItsControl(items, spots)
    apart(items, spots)
  })

  it('a dense bar: above and below in turn, never a second row out, none overlapping, each on its button', () => {
    // The formatting bar: twenty 28 px buttons, keys a little wider than them.
    const items = Array.from({ length: 20 }, (_, i) => item(button(300 + i * 30, 400), 34, 'top'))
    const spots = layoutHints(items, VIEW)
    expect(spots.every((s) => s !== null)).toBe(true)
    expect(new Set(spots.map((s) => s!.y)).size).toBe(2)
    onItsControl(items, spots)
    apart(items, spots)
    // Nothing covers the bar.
    spots.forEach((_, i) => items.forEach((other) => expect(overlap(boxOf(items, spots, i), other.anchor)).toBe(false)))
  })

  it('turns inward near the window’s edge, and holds a key inside it sideways', () => {
    // A footer button whose tip goes below, near the bottom: its key goes above.
    const [low] = layoutHints([item(button(100, VIEW.height - 60), 30)], VIEW)
    expect(low!.side).toBe('top')
    const items = [item(button(VIEW.width - 22, 300, 18), 40)]
    const spots = layoutHints(items, VIEW)
    expect(spots[0]!.x + 40).toBeLessThanOrEqual(VIEW.width)
    onItsControl(items, spots)
  })

  /** Sidebar sections: one straight row above, each centred on its button, at most half a key onto it. */
  const sectionsAbove = (items: HintItem[], spots: (HintSpot | null)[], clear: Box[]): void => {
    expect(spots.every((s) => s?.side === 'top')).toBe(true)
    expect(new Set(spots.map((s) => s!.y)).size).toBe(1)
    spots.forEach((spot, i) => {
      const { anchor } = items[i]!
      expect(Math.abs(spot!.x + items[i]!.width / 2 - (anchor.left + anchor.width / 2))).toBeLessThanOrEqual(1)
      expect(spot!.y + H).toBeLessThanOrEqual(anchor.top + H / 2)
      // At most brushing the edge of what is beside them.
      for (const other of clear) {
        const inner = { left: other.left + 4, top: other.top + 4, width: other.width - 8, height: other.height - 8 }
        expect(overlap(boxOf(items, spots, i), inner)).toBe(false)
      }
    })
    apart(items, spots)
  }

  it('the sidebar sections: keys in one straight row above, centred, come down just clear of the vault’s name', () => {
    // 260 px sidebar: three 78 px buttons, their tips above, the vault's name and the hide-sidebar button over them.
    const search: Box = { left: 12, top: 133, width: 236, height: 30 }
    const name: Box = { left: 12, top: 41, width: 41, height: 16 }
    const hide: Box = { left: 229, top: 38, width: 22, height: 22 }
    const items = [0, 1, 2].map((i) => item({ left: 11 + i * 80, top: 71, width: 78, height: 51 }, 28, 'top'))
    const spots = layoutHints(items, VIEW, [search, name, hide])
    sectionsAbove(items, spots, [name, hide, search])
    // Brushing the name's foot, no lower: level with the buttons' top.
    expect(spots[0]!.y).toBe(53)
  })

  it('the narrowest sidebar the same: one straight row above, Tasks too, clear of the hide-sidebar button', () => {
    // 180 px sidebar: three 51 px buttons, the hide-sidebar button over Tasks' right half.
    const search: Box = { left: 8, top: 133, width: 164, height: 30 }
    const name: Box = { left: 12, top: 41, width: 41, height: 16 }
    const hide: Box = { left: 149, top: 38, width: 22, height: 22 }
    const items = [0, 1, 2].map((i) => item({ left: 11 + i * 53, top: 71, width: 51, height: 51 }, 28, 'top'))
    const spots = layoutHints(items, VIEW, [search, name, hide])
    sectionsAbove(items, spots, [name, hide, search])
  })

  it('small buttons never carry their keys on their own edge: a key there would sit on the icon', () => {
    // 28 px buttons with something right above them.
    const roof: Box = { left: 0, top: 70, width: 1200, height: 28 }
    const items = [0, 1, 2].map((i) => item(button(300 + i * 40, 100), 22, 'top'))
    const spots = layoutHints(items, VIEW, [roof])
    spots.forEach((_, i) => items.forEach((other) => expect(overlap(boxOf(items, spots, i), other.anchor)).toBe(false)))
  })

  it('a key with no clean spot takes the one that covers least, rather than going missing', () => {
    // Small controls above and below, a thin one to the right of where the key would sit.
    const above: Box = { left: 60, top: 60, width: 120, height: 30 }
    const below: Box = { left: 60, top: 130, width: 120, height: 30 }
    const [spot] = layoutHints([item(button(100, 100), 30)], VIEW, [above, { ...below, left: 112, width: 4 }])
    expect(spot).not.toBeNull()
    expect(spot!.side).toBe('bottom')
  })

  it('keeps off other controls, and off a window its control is not in', () => {
    // A button with another control right under it: the key goes above.
    const [above] = layoutHints([item(button(100, 100), 30)], VIEW, [{ left: 80, top: 132, width: 100, height: 30 }])
    expect(above!.side).toBe('top')
    // Settings starts just below the button: above again.
    const settings: Box = { left: 0, top: 140, width: 1200, height: 600 }
    const [clear] = layoutHints([item(button(100, 100), 30, 'bottom', [settings])], VIEW)
    expect(clear!.y + H).toBeLessThanOrEqual(100)
    // Nowhere else: over the window, rather than missing.
    const [over] = layoutHints([item(button(100, 10), 30, 'bottom', [{ left: 0, top: 0, width: 1200, height: 800 }])], VIEW)
    expect(over).not.toBeNull()
    // Only no room in the window at all leaves it out.
    const [none] = layoutHints([item(button(5, 5, 20), 40)], { width: 30, height: 30 })
    expect(none).toBeNull()
  })
})
