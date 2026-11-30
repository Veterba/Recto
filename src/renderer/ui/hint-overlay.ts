import { layoutHints } from './hint-layout'
import { createMetaHold, type HoldEvent } from './meta-hold'
import type { TipPlacement } from './Tip'

/**
 * Every visible control's shortcut at once, while ⌘ is held alone
 * (meta-hold.ts), gone when it is let go. Only the keys: a control with no
 * shortcut shows nothing, and its name stays with hover + ⌘.
 *
 * Read from the page when it opens, not kept in a registry: a Tip with a
 * `shortcut` marks its wrapper with `data-hint-key` (and `data-hint-at`, the
 * side its tip uses), any other control can carry `data-hint-key` itself, and
 * a native `title` ending in its shortcut, "Outline (⇧⌘O)", gives that. Only
 * controls take part, and only those that can be seen: on screen, not faded
 * out, not covered by a dialog or a pane in front, and inside the menu or
 * modal dialog when one is open. A button whose face already shows its key
 * (the status bar's ⌘P) gets none.
 *
 * Hover + ⌘ still shows one control's full tip: the key of the control under
 * the pointer steps aside for it, as do any keys the tip is over.
 *
 * Cheap to open: every box is read in one pass, the keys are added at once
 * hidden, measured in one pass, and placed in one write (hint-layout.ts).
 */

const SOURCES = '[data-hint-key], [title], [data-tip-title]'
const CONTROLS = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role=button]',
  '[role=tab]',
  '[role=switch]',
  '[role=checkbox]',
  '[role=radio]',
  '[role=menuitem]',
  '[role=menuitemcheckbox]',
  '[role=menuitemradio]',
  '[role=slider]',
].join(', ')
/** A layer that takes over while it is open: then only its own controls get keys. */
const TOP_LAYERS = '[aria-modal="true"], [role="menu"]'
/** Windows and pop-overs over the workspace: a key from outside one keeps off it. */
const WINDOWS = '[role="dialog"]'
/** The shortcut a title ends in, as in "Outline (⇧⌘O)". */
const TITLE_KEY = /\(([⌃⌥⇧⌘][^()]*)\)$/

type Found = { anchor: HTMLElement; key: string; side: TipPlacement; box: DOMRect; avoid: DOMRect[] }

function keyOf(node: HTMLElement): string {
  const key = node.dataset['hintKey']
  if (key !== undefined) return key
  const title = (node.dataset['tipTitle'] ?? node.title).split('\n')[0]!.trim()
  return TITLE_KEY.exec(title)?.[1] ?? ''
}

/**
 * What a key should not cover: a control with no key, and a name or label
 * with a title of its own (the vault's name above the sections) - small, on
 * screen, and not one holding a control with a key (a tab, round its own ×).
 */
function obstacles(found: readonly Found[]): DOMRect[] {
  const boxes: DOMRect[] = []
  for (const element of document.querySelectorAll(`${CONTROLS}, [title], [data-tip-title]`)) {
    if (element.tagName === 'IFRAME' || found.some((item) => element.contains(item.anchor))) continue
    const box = element.getBoundingClientRect()
    if (box.width === 0 || box.height === 0 || box.width > 320 || box.height > 64) continue
    if (box.right < 0 || box.bottom < 0 || box.left > window.innerWidth || box.top > window.innerHeight) continue
    boxes.push(box)
  }
  return boxes
}

function collect(): Found[] {
  // Portalled last, so on top.
  const layer = [...document.querySelectorAll(TOP_LAYERS)].filter((element) => element.checkVisibility()).at(-1) ?? null
  const windows = [...document.querySelectorAll(WINDOWS)]
    .filter((element) => element.checkVisibility())
    .map((element) => ({ element, box: element.getBoundingClientRect() }))
  const width = window.innerWidth
  const height = window.innerHeight
  const seen = new Set<Element>()
  const found: Found[] = []
  for (const node of document.querySelectorAll<HTMLElement>(SOURCES)) {
    // A frame's title names the document inside it.
    if (node.tagName === 'IFRAME') continue
    // A Tip's wrapper has no box of its own; the control is its child. It
    // comes before that child in the page, so its key wins over a title.
    const anchor = node.classList.contains('tip__anchor') ? node.firstElementChild : node
    if (!(anchor instanceof HTMLElement) || seen.has(anchor)) continue
    seen.add(anchor)
    const key = keyOf(node)
    if (key === '' || !anchor.matches(CONTROLS)) continue
    if (layer !== null && !layer.contains(anchor)) continue
    if ((anchor.textContent ?? '').trim() === key) continue
    const box = anchor.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (box.width === 0 || box.height === 0 || x < 0 || y < 0 || x >= width || y >= height) continue
    if (!anchor.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // Covered - by a dialog's backdrop, a menu, a pane in front - or scrolled
    // out of its list, so something else is at its middle.
    const hit = document.elementFromPoint(x, y)
    if (hit === null || !anchor.contains(hit)) continue
    const avoid = windows.filter((w) => !w.element.contains(anchor)).map((w) => w.box)
    found.push({ anchor, key, side: (node.dataset['hintAt'] as TipPlacement | undefined) ?? 'bottom', box, avoid })
  }
  return found
}

export function installHintOverlay(): void {
  let root: HTMLDivElement | null = null
  const badges = new Map<HTMLElement, HTMLElement>()
  /** Where the pointer is: that control shows its full tip (hover + ⌘), not a key. */
  let under: EventTarget | null = null
  let settle = 0

  /**
   * While a full tip shows, its control's key and every key it is over
   * step aside (their pointers would peek out from under it). No tip, no
   * change: a button just clicked shows none until the pointer comes back.
   */
  const cover = (): void => {
    const tip = document.querySelector('.tip')?.getBoundingClientRect() ?? null
    for (const [anchor, badge] of badges) {
      let covered = false
      if (tip !== null) {
        const box = badge.getBoundingClientRect()
        // Grown by the pointer's reach.
        covered =
          (under instanceof Node && anchor.contains(under)) ||
          (box.left < tip.right && tip.left < box.right && box.top - 5 < tip.bottom && tip.top < box.bottom + 5)
      }
      badge.classList.toggle('is-covered', covered)
    }
  }

  const hide = (): void => {
    root?.remove()
    root = null
    badges.clear()
  }

  const show = (): void => {
    hide()
    const found = collect()
    if (found.length === 0) return
    const layer = document.createElement('div')
    layer.className = 'key-hints is-measuring'
    // The controls already carry their names for a screen reader.
    layer.setAttribute('aria-hidden', 'true')
    const made = found.map((item) => {
      const badge = document.createElement('kbd')
      badge.className = 'key-hint'
      badge.textContent = item.key
      layer.append(badge)
      return badge
    })
    const blocked = obstacles(found)
    document.body.append(layer)
    const sizes = made.map((badge) => badge.getBoundingClientRect())
    const spots = layoutHints(
      found.map((item, i) => ({ anchor: item.box, width: sizes[i]!.width, height: sizes[i]!.height, side: item.side, avoid: item.avoid })),
      { width: window.innerWidth, height: window.innerHeight },
      blocked,
    )
    spots.forEach((spot, i) => {
      const badge = made[i]!
      if (spot === null) return badge.remove()
      badge.style.left = `${spot.x}px`
      badge.style.top = `${spot.y}px`
      badge.classList.add(`is-${spot.side}`)
      if (spot.tail >= 0) badge.style.setProperty('--tail', `${spot.tail}px`)
      badges.set(found[i]!.anchor, badge)
    })
    cover()
    layer.classList.remove('is-measuring')
    root = layer
  }

  const hold = createMetaHold((shown) => (shown ? show() : hide()))
  const pass = (event: Event): void => hold.handle(event as HoldEvent)
  window.addEventListener('keydown', pass, true)
  window.addEventListener('keyup', pass, true)
  window.addEventListener('pointerdown', pass, true)
  window.addEventListener('pointermove', pass, true)
  window.addEventListener('wheel', pass, { capture: true, passive: true })
  window.addEventListener('blur', pass)
  document.addEventListener(
    'pointerover',
    (event) => {
      under = event.target
      if (root === null) return
      // The tip for where the pointer went is drawn a moment later.
      window.clearTimeout(settle)
      settle = window.setTimeout(cover, 30)
    },
    true,
  )
}
