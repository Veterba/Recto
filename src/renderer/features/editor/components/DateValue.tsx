import { useMemo, useRef, useState } from 'react'
import type { Field } from '@shared/frontmatter'
import { dayKey, monthGrid } from '@shared/calendar'
import { fromTyped } from '@shared/property-types'
import { Icon } from '../../../ui/Icon'
import { Floating } from './Floating'

/** `2026-11-28` (and any time after it) as the day it names, at local midnight. */
const dayOf = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return match === null ? null : new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** As it reads: `28 Nov 2026`, with its time when it has one. */
function shown(value: string): string {
  const day = dayOf(value)
  if (day === null) return value
  const time = /[T ](\d{2}):(\d{2})/.exec(value)
  const date = day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  return time === null ? date : `${date}, ${time[1]}:${time[2]}`
}

/**
 * A date, read as one - `28 Nov 2026` - not the browser's date field with its
 * `dd/mm/yyyy` and its own calendar button. A click opens a calendar of the
 * app's own, glass like the other pop-overs; a day picked keeps the time the
 * date had. The date can be typed there too, for one far away.
 */
export function DateValue({ value, onChange }: { value: string; onChange: (value: Field['value']) => void }): React.ReactElement {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <button
        ref={button}
        className={`prop-date${value === '' ? ' is-empty' : ''}`}
        aria-label="Choose a date"
        aria-expanded={open}
        // Pressed while open, the focus stays in the calendar: it closes on the click, not reopens.
        onMouseDown={(event) => {
          if (open) event.preventDefault()
        }}
        onClick={() => setOpen(!open)}
      >
        {value === '' ? 'Empty' : shown(value)}
      </button>
      {open && button.current !== null && (
        <Calendar
          anchor={button.current}
          value={value}
          onPick={(next) => {
            setOpen(false)
            onChange(next)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function Calendar({
  anchor,
  value,
  onPick,
  onClose,
}: {
  anchor: HTMLElement
  value: string
  onPick: (value: Field['value']) => void
  onClose: () => void
}): React.ReactElement {
  const picked = dayOf(value)
  const today = new Date()
  const [month, setMonth] = useState(() => {
    const at = picked ?? today
    return { year: at.getFullYear(), month: at.getMonth() }
  })
  /** Which way the last step went, for the grid to slide in from that side. */
  const [step, setStep] = useState<'next' | 'prev' | null>(null)
  const days = useMemo(() => monthGrid(month.year, month.month), [month])
  const weekdays = useMemo(() => days.slice(0, 7).map((d) => d.toLocaleDateString(undefined, { weekday: 'narrow' })), [days])
  // The time a date had stays with it, whichever day is picked.
  const time = value.slice(10)

  const move = (by: number): void => {
    setStep(by > 0 ? 'next' : 'prev')
    setMonth(({ year, month: m }) => {
      const d = new Date(year, m + by, 1)
      return { year: d.getFullYear(), month: d.getMonth() }
    })
  }

  return (
    <Floating
      anchor={anchor}
      onClose={onClose}
      className="prop-cal"
      role="dialog"
      aria-label="Calendar"
      tabIndex={-1}
      ref={(el) => el?.focus()}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <input
        className="prop-pop__field"
        aria-label="Date"
        placeholder="YYYY-MM-DD"
        defaultValue={value}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.stopPropagation()
          onPick(fromTyped('date', event.currentTarget.value))
        }}
      />
      <div className="prop-cal__head">
        <span className="prop-cal__month">{new Date(month.year, month.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <span className="prop-cal__steps">
          <button className="prop-cal__step" aria-label="Previous month" onClick={() => move(-1)}>
            <Icon name="chevron-left" size={14} />
          </button>
          <button className="prop-cal__step" aria-label="Next month" onClick={() => move(1)}>
            <Icon name="chevron-right" size={14} />
          </button>
        </span>
      </div>
      <div className="prop-cal__grid">
        {weekdays.map((w, i) => (
          <span key={i} className="prop-cal__weekday">
            {w}
          </span>
        ))}
      </div>
      {/* Keyed by the month, so a step draws it anew and it slides in from the side it came. */}
      <div key={`${month.year}-${month.month}`} className={`prop-cal__grid${step === null ? '' : ` is-${step}`}`} role="grid">
        {days.map((d) => {
          const key = dayKey(d)
          const classes = [
            'prop-cal__day',
            d.getMonth() !== month.month ? 'is-outside' : '',
            key === dayKey(today) ? 'is-today' : '',
            picked !== null && key === dayKey(picked) ? 'is-picked' : '',
          ]
          return (
            <button
              key={key}
              className={classes.filter((c) => c !== '').join(' ')}
              aria-label={d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
              aria-pressed={picked !== null && key === dayKey(picked)}
              onClick={() => onPick(key + time)}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
      <div className="prop-cal__foot">
        <button className="prop-pop__item" onClick={() => onPick(dayKey(today) + time)}>
          Today
        </button>
        {value !== '' && (
          <button className="prop-pop__item" onClick={() => onPick(null)}>
            Clear
          </button>
        )}
      </div>
    </Floating>
  )
}
