import type { TipPlacement } from './Tip'

/**
 * Where each shortcut of the hint overlay goes, so the keys read as tidy rows
 * beside their controls rather than a heap.
 *
 * Controls side by side on one line are one bar. A bar's keys go in a single
 * straight row on one side of it, each centred on its control and slid
 * sideways only as far as the neighbours need - never so far that it stops
 * covering its control's middle, where its pointer is. When one row cannot
 * hold them, they alternate above and below. A bar of tall controls (the
 * sidebar's sections) may bring its row down onto its own edge, up to half a
 * key over the buttons' empty top or bottom, when the space beside it is taken
 * (the vault's name, the hide-sidebar button). A bar keeps its keys together on its own
 * side even over the edge of a control with no key of its own, rather than
 * turning its row round or breaking it up. A key never sits on a control's
 * middle, nor on one with a key. What still does not fit goes one at a
 * time, and may slide along its control as long as its pointer stays over it;
 * failing that, the bar's row is tried again over the controls and windows
 * around it, and then each key takes the spot that covers least of them. It is left out only
 * when every spot would be on another key or outside the window. A key is
 * never stacked a second row out.
 *
 * The side is the one the control's tip uses (upward near the window's foot,
 * round when its own has no room); a key must stay inside the window, clear of other keys, other
 * controls and any window (Settings, a note window) its bar is not in.
 *
 * Pure, for tests: boxes in, spots out.
 */

export type Box = { left: number; top: number; width: number; height: number }
export type HintItem = { anchor: Box; width: number; height: number; side: TipPlacement; avoid?: readonly Box[] }
/** `tail`: where the pointer goes, from the key's left edge; -1 for none. */
export type HintSpot = { x: number; y: number; side: TipPlacement; tail: number }

/** From the control to the key: room for the pointer. */
const GAP = 7
/** Between keys in a row. */
const SPACE = 4
const MARGIN = 4
/** How far inside its key a control's middle must be, for the pointer. */
const TAIL = 8
/** Controls closer than this on one line are one bar. */
const JOIN = 24
/** The outer part of the window, where a key turns inward. */
const EDGE = 0.12
/** A control this many times its key's height may have its key come down onto its edge. */
const TALL = 2.5
/** How far a key coming down onto its control may brush the edge of what is beside it. */
const BRUSH = 4
/** Steps a lone key slides by, along its control. */
const NUDGE = 3

const OPPOSITE: Record<TipPlacement, TipPlacement> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
const middle = (a: Box): number => a.left + a.width / 2
const across = (side: TipPlacement): boolean => side === 'top' || side === 'bottom'

/** Bars: controls on one line whose tips go above or below, next to each other. Others are alone. */
function bars(items: readonly HintItem[]): number[][] {
  const found: number[][] = []
  const order = items.map((_, i) => i).sort((i, j) => items[i]!.anchor.left - items[j]!.anchor.left)
  for (const i of order) {
    const a = items[i]!
    const bar = across(a.side)
      ? found.find((members) => {
          const last = items[members.at(-1)!]!
          if (!across(last.side)) return false
          const gap = a.anchor.left - (last.anchor.left + last.anchor.width)
          const line = Math.abs(a.anchor.top + a.anchor.height / 2 - (last.anchor.top + last.anchor.height / 2))
          return gap >= -2 && gap <= JOIN && line <= 4 && Math.abs(a.anchor.height - last.anchor.height) <= 8
        })
      : undefined
    if (bar === undefined) found.push([i])
    else bar.push(i)
  }
  return found
}

/**
 * Lefts for keys of these widths, wanting to be centred on these points, in
 * order: none overlapping, all inside [lo, hi]. Neighbours that would overlap
 * move as one cluster to where its members are, on average, best centred.
 * Null when they do not fit between lo and hi at all.
 */
export function spread(centres: readonly number[], widths: readonly number[], lo: number, hi: number): number[] | null {
  type Cluster = { first: number; last: number; left: number; width: number }
  const clusters: Cluster[] = []
  for (let i = 0; i < centres.length; i++) {
    let cluster: Cluster = { first: i, last: i, left: centres[i]! - widths[i]! / 2, width: widths[i]! }
    while (clusters.length > 0) {
      const prev = clusters.at(-1)!
      if (prev.left + prev.width + SPACE <= cluster.left) break
      clusters.pop()
      let offset = 0
      let sum = 0
      for (let j = prev.first; j <= cluster.last; j++) {
        sum += centres[j]! - widths[j]! / 2 - offset
        offset += widths[j]! + SPACE
      }
      cluster = {
        first: prev.first,
        last: cluster.last,
        left: sum / (cluster.last - prev.first + 1),
        width: prev.width + SPACE + cluster.width,
      }
    }
    clusters.push(cluster)
  }
  const lefts: number[] = []
  for (const cluster of clusters) {
    let x = cluster.left
    for (let j = cluster.first; j <= cluster.last; j++) {
      lefts[j] = x
      x += widths[j]! + SPACE
    }
  }
  // Inside the window: pushed in from the left, then from the right.
  for (let i = 0; i < lefts.length; i++) lefts[i] = Math.max(lefts[i]!, i === 0 ? lo : lefts[i - 1]! + widths[i - 1]! + SPACE)
  for (let i = lefts.length - 1; i >= 0; i--)
    lefts[i] = Math.min(lefts[i]!, i === lefts.length - 1 ? hi - widths[i]! : lefts[i + 1]! - SPACE - widths[i]!)
  return lefts.length > 0 && lefts[0]! < lo ? null : lefts
}

type Context = {
  items: readonly HintItem[]
  viewport: { width: number; height: number }
  placed: Box[]
  obstacles: readonly Box[]
}

/**
 * How much a key may cover: nothing but the window's own empty space; also
 * controls and labels with no key ('over-plain', a bar keeping its row
 * together); or anything but another key ('over-all', the last try).
 */
type Strictness = 'clean' | 'over-plain' | 'over-all'

/**
 * May this key go here: inside the window, clear of every key, and of what
 * `strictness` keeps it off? `brush`: how far it may reach over the edge of a
 * control or label (never a key or a window).
 */
function free(box: Box, i: number, own: ReadonlySet<number>, ctx: Context, strictness: Strictness, brush = 0): boolean {
  const { items, viewport } = ctx
  const shrunk = (b: Box): Box => ({ left: b.left + brush, top: b.top + brush, width: b.width - 2 * brush, height: b.height - 2 * brush })
  if (box.top < MARGIN || box.top + box.height > viewport.height - MARGIN) return false
  if (box.left < MARGIN || box.left + box.width > viewport.width - MARGIN) return false
  if (ctx.placed.some((other) => overlaps(box, other))) return false
  if (strictness === 'over-all') return true
  if ((items[i]!.avoid ?? []).some((other) => overlaps(box, other))) return false
  if (strictness === 'clean' && ctx.obstacles.some((other) => overlaps(box, shrunk(other)))) return false
  return !items.some((other, j) => !own.has(j) && overlaps(box, shrunk(other.anchor)))
}

/**
 * The members' keys in one straight row per side, or null if any does not fit.
 * `slide`: a row of tall controls may come down onto their edge, as far as it
 * must to clear what is beside them - brushing its edge by up to BRUSH - but
 * no more than half a key: the sidebar's sections under the vault's name. A
 * key resting on its control needs no pointer.
 */
function row(
  members: readonly number[],
  sideOf: (k: number) => TipPlacement,
  ctx: Context,
  strictness: Strictness = 'clean',
  slide = false,
): Map<number, HintSpot> | null {
  const { items, viewport } = ctx
  const top = Math.min(...members.map((i) => items[i]!.anchor.top))
  const bottom = Math.max(...members.map((i) => items[i]!.anchor.top + items[i]!.anchor.height))
  const own = new Set(members)
  const spots = new Map<number, HintSpot>()
  const boxes: Box[] = []

  for (const side of new Set(members.map((_, k) => sideOf(k)))) {
    const on = members.filter((_, k) => sideOf(k) === side)
    let lefts: number[]
    // The heights the row may sit at, the first that is clear wins.
    let heights: number[][]
    if (across(side)) {
      const spreadOut = spread(
        on.map((i) => middle(items[i]!.anchor)),
        on.map((i) => items[i]!.width),
        MARGIN,
        viewport.width - MARGIN,
      )
      if (spreadOut === null) return null
      lefts = spreadOut
      const height = Math.max(...on.map((i) => items[i]!.height))
      const beside = side === 'top' ? top - GAP - height : bottom + GAP
      const steps = slide ? Math.floor(GAP + height / 2) : 0
      heights = Array.from({ length: steps + 1 }, (_, n) => on.map(() => beside + (side === 'top' ? n : -n)))
    } else {
      lefts = on.map((i) =>
        side === 'left' ? items[i]!.anchor.left - GAP - items[i]!.width : items[i]!.anchor.left + items[i]!.anchor.width + GAP,
      )
      heights = [on.map((i) => items[i]!.anchor.top + items[i]!.anchor.height / 2 - items[i]!.height / 2)]
    }
    const placed = heights
      .map((tops) =>
        on.map((i, k) => {
          const box = { left: lefts[k]!, top: tops[k]!, width: items[i]!.width, height: items[i]!.height }
          const tail = across(side) ? middle(items[i]!.anchor) - box.left : -1
          const reach = Math.min(TAIL, box.width / 2)
          const ok =
            (!across(side) || (tail >= reach && tail <= box.width - reach)) && free(box, i, own, ctx, strictness, slide ? BRUSH : 0)
          const resting = overlaps(box, items[i]!.anchor)
          return {
            i,
            box,
            ok,
            spot: { x: Math.round(box.left), y: Math.round(box.top), side, tail: tail < 0 || resting ? -1 : Math.round(tail) },
          }
        }),
      )
      .find((keys) => keys.every((key) => key.ok))
    if (placed === undefined) return null
    for (const key of placed) {
      boxes.push(key.box)
      spots.set(key.i, key.spot)
    }
  }
  ctx.placed.push(...boxes)
  return spots
}

/**
 * The spots beside a control on one side, its key centred first and then slid
 * further and further along it, as long as its pointer - at the control's
 * middle, held inside the key - stays over the control.
 */
function along(anchor: Box, width: number, height: number, side: TipPlacement): { box: Box; tail: number }[] {
  if (!across(side)) {
    const left = side === 'left' ? anchor.left - GAP - width : anchor.left + anchor.width + GAP
    return [{ box: { left, top: anchor.top + anchor.height / 2 - height / 2, width, height }, tail: -1 }]
  }
  const top = side === 'top' ? anchor.top - GAP - height : anchor.top + anchor.height + GAP
  const reach = Math.min(TAIL, width / 2)
  const spots: { box: Box; tail: number }[] = []
  const reachable = (anchor.width + width) / 2
  for (let step = 0; step * NUDGE <= reachable; step++) {
    for (const sign of step === 0 ? [0] : [1, -1]) {
      const left = middle(anchor) - width / 2 + sign * step * NUDGE
      const pointer = Math.max(left + reach, Math.min(middle(anchor), left + width - reach))
      if (pointer < anchor.left + 2 || pointer > anchor.left + anchor.width - 2) continue
      spots.push({ box: { left, top, width, height }, tail: pointer - left })
    }
  }
  return spots
}

/** One key on its own, on the first side with a clean spot along its control. */
function alone(i: number, sides: readonly TipPlacement[], ctx: Context): Map<number, HintSpot> | null {
  const { anchor, width, height } = ctx.items[i]!
  for (const side of sides) {
    const spot = along(anchor, width, height, side).find(({ box }) => free(box, i, new Set([i]), ctx, 'clean'))
    if (spot === undefined) continue
    ctx.placed.push(spot.box)
    return new Map([
      [i, { x: Math.round(spot.box.left), y: Math.round(spot.box.top), side, tail: spot.tail < 0 ? -1 : Math.round(spot.tail) }],
    ])
  }
  return null
}

const area = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))

/**
 * A key no clean spot would take: beside its control on either side - centred
 * or slid as far as its pointer allows - wherever it covers least of the other
 * controls, and of a window it should keep off (that counts ten times over: a
 * status bar key over Settings' corner only when there is nowhere else).
 * Never on another key or outside the window.
 */
function leastCovering(i: number, sides: readonly TipPlacement[], ctx: Context): Map<number, HintSpot> | null {
  const { items, viewport } = ctx
  const { anchor, width, height, avoid = [] } = items[i]!
  const options = sides.flatMap((side) => along(anchor, width, height, side).map((spot) => ({ ...spot, side })))
  const covered = (box: Box): number =>
    ctx.obstacles.reduce((sum, other) => sum + area(box, other), 0) +
    items.reduce((sum, other, j) => (j === i ? sum : sum + area(box, other.anchor)), 0) +
    avoid.reduce((sum, other) => sum + 10 * area(box, other), 0)
  const best = options
    .filter(({ box }) => box.top >= MARGIN && box.top + box.height <= viewport.height - MARGIN)
    .filter(({ box }) => box.left >= MARGIN && box.left + box.width <= viewport.width - MARGIN)
    .filter(({ box }) => !ctx.placed.some((other) => overlaps(box, other)))
    .map((option) => ({ ...option, cost: covered(option.box) }))
    .sort((a, b) => a.cost - b.cost)[0]
  if (best === undefined) return null
  ctx.placed.push(best.box)
  return new Map([
    [i, { x: Math.round(best.box.left), y: Math.round(best.box.top), side: best.side, tail: best.tail < 0 ? -1 : Math.round(best.tail) }],
  ])
}

/**
 * The side a bar's keys go on first: its tips' own - turned upward for a
 * control near the window's foot (the sidebar's footer, whose keys would sit
 * on the status bar), and round to the other side when its own has no room at
 * all (a button against the window's top).
 */
function preferred(members: readonly number[], ctx: Context): TipPlacement {
  const { items, viewport } = ctx
  const { side, anchor: box, width, height } = items[members[0]!]!
  if (side === 'bottom' && box.top + box.height / 2 > viewport.height * (1 - EDGE)) return 'top'
  if (side === 'top' && box.top - GAP - height < MARGIN) return 'bottom'
  if (side === 'right' && box.left + box.width + GAP + width > viewport.width - MARGIN) return 'left'
  if (side === 'left' && box.left - GAP - width < MARGIN) return 'right'
  return side
}

export function layoutHints(
  items: readonly HintItem[],
  viewport: { width: number; height: number },
  obstacles: readonly Box[] = [],
): (HintSpot | null)[] {
  const ctx: Context = { items, viewport, placed: [], obstacles }
  const result: (HintSpot | null)[] = items.map(() => null)
  const take = (spots: Map<number, HintSpot> | null): boolean => {
    if (spots === null) return false
    for (const [i, spot] of spots) result[i] = spot
    return true
  }
  // The densest bars first: they have the fewest ways to fit.
  const all = bars(items).sort(
    (a, b) =>
      b.length - a.length || items[a[0]!]!.anchor.top - items[b[0]!]!.anchor.top || items[a[0]!]!.anchor.left - items[b[0]!]!.anchor.left,
  )

  for (const members of all) {
    const side = preferred(members, ctx)
    const other = OPPOSITE[side]
    const turns = (k: number): TipPlacement => (k % 2 === 0 ? side : other)
    const turnsBack = (k: number): TipPlacement => (k % 2 === 0 ? other : side)
    // A bar keeps its row on its own side over a plain control before turning
    // it round; a lone control turns round instead.
    const bar = members.length > 1
    const tall = across(side) && members.every((i) => items[i]!.anchor.height >= items[i]!.height * TALL)
    const fitted =
      take(row(members, () => side, ctx)) ||
      (tall && take(row(members, () => side, ctx, 'clean', true))) ||
      (bar && take(row(members, () => side, ctx, 'over-plain'))) ||
      take(row(members, () => other, ctx)) ||
      (bar && take(row(members, () => other, ctx, 'over-plain'))) ||
      take(row(members, turns, ctx)) ||
      take(row(members, turnsBack, ctx)) ||
      (bar && (take(row(members, turns, ctx, 'over-plain')) || take(row(members, turnsBack, ctx, 'over-plain'))))
    if (fitted) continue
    // One at a time, where there is room.
    for (const i of members) take(alone(i, [side, other], ctx))
    const left = members.filter((i) => result[i] === null)
    if (left.length === 0) continue
    // A lone key does better choosing what it covers least.
    const overCovered =
      left.length > 1 &&
      (take(row(left, () => side, ctx, 'over-all')) ||
        take(row(left, () => other, ctx, 'over-all')) ||
        take(row(left, turns, ctx, 'over-all')) ||
        take(row(left, turnsBack, ctx, 'over-all')))
    if (!overCovered) for (const i of left) take(leastCovering(i, [side, other], ctx))
  }
  return result
}
