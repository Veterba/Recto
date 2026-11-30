import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { IconPick, TreeIcon } from '@shared/tree-icons'
import { Icon } from '../../../ui/Icon'
import { findIcons } from '../../../ui/icon-choices'
import { StrengthSlider } from '../../../ui/StrengthSlider'
import { colorAt, padPosition, saturationOf, tintCss, type PadRange } from '../../../ui/tint'
import { previewTreeIcon, setTreeIcon, useTreeIcons } from '../tree-icons-store'

/**
 * A file's or folder's own icon and colour, picked from its menu in the sidebar (the file tree, the
 * canvases, the boards). The colour comes from the sidebar's own pad (ui/tint.ts), small and with one
 * colour: across is hue, down is lightness, the saturation fixed. It is applied when the pointer lets
 * go and the picker stays, so an icon can follow; an icon picked closes it. Reset puts back the kind's
 * own icon in the theme's colour.
 */

/** The colour a picked one is drawn in. */
export const colourStyle = (look: TreeIcon | undefined): React.CSSProperties | undefined =>
  look?.color === undefined ? undefined : { color: look.color }

/**
 * The pad's part of colour space: narrower than the sidebar's at the light end, since a 14px line
 * icon, not a wash, has to read on the light panel and the dark one alike. Its saturation is the
 * slider's (0 black and white, 100 fully saturated), starting at 70.
 */
const padRange = (saturation: number): PadRange => ({ top: 0.72, bottom: 0.4, saturation: saturation / 100 })
const SATURATION = 70
/** How long the slider rests before its colour is saved: it reports every frame of a drag or glide. */
const SAVE_AFTER_MS = 250

/**
 * A point on the pad, kept inside it however far the pointer goes. Not quite to the right edge: hue 360
 * is red again, which reads back as the left edge.
 */
export const padPoint = (x: number, y: number): { x: number; y: number } => ({
  x: Math.min(0.985, Math.max(0, x)),
  y: Math.min(1, Math.max(0, y)),
})

const titled = (name: string): string => name[0]!.toUpperCase() + name.slice(1).replace(/-/g, ' ')

const pickOf = (icon: string | undefined, color: string | undefined): IconPick => ({
  ...(icon !== undefined ? { icon } : {}),
  ...(color !== undefined ? { color } : {}),
})

const MARGIN = 8

type Props = {
  path: string
  /** The item's own icon, drawn while none is picked. */
  fallback: string
  /** Where it opens: where its menu was. */
  at: { x: number; y: number }
  onClose: () => void
}

export function IconPicker({ path, fallback, at, onClose }: Props): React.ReactElement {
  const look = useTreeIcons()[path]
  const [query, setQuery] = useState('')
  const shown = useMemo(() => findIcons(query), [query])
  const ref = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState(at)
  /**
   * Where the handle was put on the pad, kept while the picker is open: read back from the colour, a
   * red dragged to the right end is hue 0 again and would jump to the left one.
   */
  const [placed, setPlaced] = useState<{ x: number; y: number } | null>(null)
  const colour = look?.color
  /** The slider, 0-100 in its steps of 5: read from the saved colour, else the default. */
  const [saturation, setSaturation] = useState(() =>
    look?.color === undefined ? SATURATION : Math.round(saturationOf(look.color) * 20) * 5,
  )
  const range = padRange(saturation)
  const saveTimer = useRef<number | undefined>(undefined)
  // A save still waiting when the picker closes is made then.
  const pending = useRef<(() => void) | null>(null)
  useEffect(
    () => () => {
      window.clearTimeout(saveTimer.current)
      pending.current?.()
    },
    [],
  )

  // On screen, as the menu it replaces: nudged in from the right, flipped above when it would hang off the bottom.
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (box === undefined) return
    const x = Math.min(at.x, window.innerWidth - box.width - MARGIN)
    const y = at.y + box.height > window.innerHeight - MARGIN ? at.y - box.height : at.y
    setPosition({ x: Math.max(MARGIN, x), y: Math.max(MARGIN, y) })
  }, [at])

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      // A right-click elsewhere opens that row's own menu; this one goes either way.
      if (!(event.target instanceof Node) || ref.current?.contains(event.target) !== true) onClose()
    }
    const close = (): void => onClose()
    // On the next macrotask, as the context menu does: the click that chose "Icon and colour…" is still landing.
    const timer = window.setTimeout(() => {
      document.addEventListener('pointerdown', outside, true)
      window.addEventListener('resize', close)
      window.addEventListener('blur', close)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [onClose])

  const pickIcon = (icon: string): void => {
    setTreeIcon(path, pickOf(icon, look?.color))
    onClose()
  }

  // Pressing the pad picks the colour there and dragging moves it, the row taking it as it moves; letting go saves it.
  const pressPad = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const box = event.currentTarget.getBoundingClientRect()
    const icon = look?.icon
    let last = ''
    const to = (e: PointerEvent | React.PointerEvent): void => {
      const point = padPoint((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height)
      last = colorAt(point.x, point.y, range)
      setPlaced(point)
      previewTreeIcon(path, pickOf(icon, last))
    }
    to(event)
    const up = (): void => {
      window.removeEventListener('pointermove', to)
      window.removeEventListener('pointerup', up)
      setTreeIcon(path, pickOf(icon, last))
    }
    window.addEventListener('pointermove', to)
    window.addEventListener('pointerup', up)
  }
  const spot = colour === undefined ? null : (placed ?? padPosition(colour, range))

  // The slider recolours what is picked at once, where its handle is, and saves when it rests.
  const saturate = (next: number): void => {
    setSaturation(next)
    if (colour === undefined || spot === null) return
    const pick = pickOf(look?.icon, colorAt(spot.x, spot.y, padRange(next)))
    setPlaced(spot)
    previewTreeIcon(path, pick)
    window.clearTimeout(saveTimer.current)
    pending.current = () => {
      pending.current = null
      setTreeIcon(path, pick)
    }
    saveTimer.current = window.setTimeout(() => pending.current?.(), SAVE_AFTER_MS)
  }

  return createPortal(
    <div
      ref={ref}
      className="icon-pick glass-surface"
      role="dialog"
      aria-label="Icon and colour"
      style={{ left: position.x, top: position.y }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
    >
      <div
        className="arcpick__pad icon-pick__pad"
        role="slider"
        aria-label="Colour"
        aria-valuetext={colour ?? 'None'}
        style={{ backgroundImage: colour === undefined ? undefined : tintCss({ colors: [colour], strength: 45 }) }}
        onPointerDown={pressPad}
      >
        {spot === null ? (
          <p className="arcpick__hint">Click to pick a colour</p>
        ) : (
          <span className="arcpick__handle is-active" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, background: colour }} />
        )}
        {look?.color !== undefined && (
          <button
            className="icon-pick__clear"
            aria-label="No colour"
            title="No colour"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setPlaced(null)
              setTreeIcon(path, pickOf(look.icon, undefined))
            }}
          >
            <Icon name="x" size={12} />
          </button>
        )}
      </div>
      <div className="icon-pick__saturation">
        <StrengthSlider value={saturation} label="Colour intensity" onChange={saturate} />
      </div>
      <input
        className="icon-pick__search"
        aria-label="Search icons"
        placeholder="Search icons…"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // The first one found, once something is typed: with nothing typed it is just the first in the grid.
          const first = shown[0]
          if (event.key === 'Enter' && query.trim() !== '' && first !== undefined) pickIcon(first.name)
        }}
      />
      <div className="icon-pick__grid" role="group" aria-label="Icons">
        {shown.map((choice) => (
          <button
            key={choice.name}
            className={`icon-pick__icon${look?.icon === choice.name ? ' is-current' : ''}`}
            aria-label={titled(choice.name)}
            aria-pressed={look?.icon === choice.name}
            title={titled(choice.name)}
            style={colourStyle(look)}
            onClick={() => pickIcon(choice.name)}
          >
            <Icon name={choice.name} size={16} />
          </button>
        ))}
        {shown.length === 0 && <p className="icon-pick__none">No icon matches “{query.trim()}”.</p>}
      </div>
      <div className="icon-pick__foot">
        <span className="icon-pick__now" style={colourStyle(look)} aria-hidden>
          <Icon name={look?.icon ?? fallback} size={16} />
        </span>
        <button
          className="icon-pick__reset"
          disabled={look === undefined}
          onClick={() => {
            setTreeIcon(path, null)
            onClose()
          }}
        >
          Reset
        </button>
      </div>
    </div>,
    document.body,
  )
}
