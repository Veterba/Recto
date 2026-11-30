import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** Between the pop-over and what opened it, and from the window's edges. */
const GAP = 6
const MARGIN = 8

type Props = Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> & {
  /** What opened it: it is drawn under it, or over it when there is no room below. */
  anchor: HTMLElement
  /** At least the anchor's width (an option list under its value); else its own. */
  matchWidth?: boolean
  /** Lined up with the anchor's right edge, opening leftwards: for what opens from the row's last column. */
  align?: 'start' | 'end'
  /** Closes it: the note scrolled, or what opened it out of sight. */
  onClose: () => void
  ref?: React.Ref<HTMLDivElement>
}

/**
 * A pop-over of the properties - the type menu, an option list, the date
 * picker, a row's menu - as glass floating over the note, in the find bar's
 * material: drawn in the page's body, placed under what opened it (over it
 * when there is no room below), and kept there while the note scrolls.
 *
 * They used to sit inside the panel: each pushed the rows under it down, and
 * was too flat for glass, which needs something under it to blur.
 *
 * Scrolling the note closes it, as a menu of the system's does. It used to
 * follow what opened it up the page and stay on, over the tab bar, once that
 * had gone under it. A scroll inside it (a long option list) is its own.
 */
export function Floating({ anchor, matchWidth = false, align = 'start', onClose, className, children, ref, ...rest }: Props): React.ReactElement {
  const own = useRef<HTMLDivElement | null>(null)
  const [at, setAt] = useState<{ left: number; top: number; minWidth?: number; above: boolean } | null>(null)

  useLayoutEffect(() => {
    let frame = 0
    const place = (): void => {
      const layer = own.current
      if (layer === null) return
      const a = anchor.getBoundingClientRect()
      const { width, height } = layer.getBoundingClientRect()
      const below = window.innerHeight - a.bottom - GAP - MARGIN
      const above = height > below && a.top - GAP - MARGIN > below
      const wide = Math.max(width, matchWidth ? a.width : 0)
      const left = Math.max(MARGIN, Math.min(align === 'end' ? a.right - wide : a.left, window.innerWidth - wide - MARGIN))
      setAt({ left, top: above ? a.top - GAP - height : a.bottom + GAP, above, ...(matchWidth ? { minWidth: a.width } : {}) })
    }
    const soon = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    place()
    // The note scrolls under it, and it grows as it is used (an option opened to edit): it follows.
    window.addEventListener('scroll', soon, true)
    window.addEventListener('resize', soon)
    const watch = new ResizeObserver(soon)
    if (own.current !== null) watch.observe(own.current)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon, true)
      window.removeEventListener('resize', soon)
      watch.disconnect()
    }
  }, [anchor, matchWidth, align])

  // The latest, so the listeners below are set once and still call what closes it now.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // The wheel (a trackpad's swipe too) anywhere but over it: the person is moving the page, not using it.
    const wheel = (event: WheelEvent): void => {
      if (!(own.current?.contains(event.target as Node) ?? false)) close.current()
    }
    window.addEventListener('wheel', wheel, { capture: true, passive: true })
    // What opened it gone from sight however the note moved (keys, a jump to a heading): closed with it.
    const sight = new IntersectionObserver(([entry]) => {
      if (entry !== undefined && !entry.isIntersecting) close.current()
    })
    sight.observe(anchor)
    return () => {
      window.removeEventListener('wheel', wheel, { capture: true })
      sight.disconnect()
    }
  }, [anchor])

  return createPortal(
    <div
      {...rest}
      ref={(el) => {
        own.current = el
        if (typeof ref === 'function') ref(el)
        else if (ref != null) ref.current = el
      }}
      className={`prop-pop glass-surface${at?.above === true ? ' is-above' : ''}${align === 'end' ? ' is-end' : ''}${className === undefined ? '' : ` ${className}`}`}
      // Measured once drawn and placed before the first paint (a layout effect), so it never shows at the corner.
      // Not hidden meanwhile: a hidden element takes no focus, and the field or menu in it is focused as it opens.
      style={at === null ? { left: 0, top: 0 } : { left: at.left, top: at.top, minWidth: at.minWidth }}
    >
      {children}
    </div>,
    document.body,
  )
}
