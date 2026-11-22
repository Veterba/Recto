import { useMemo, useRef, useState } from 'react'
import { api } from '../../app/api'
import { IPC } from '@shared/ipc'
import {
  CALENDAR_HEIGHT,
  dayKey,
  eventDays,
  isoLocal,
  monthGrid,
  parseCalendarBlock,
  shiftDays,
  weekStart,
  type CalendarEvent,
  type CalendarInfo,
} from '@shared/calendar'
import { setField } from '@shared/frontmatter'
import type { DatedNote } from '@shared/indexer-protocol'
import { Icon } from '../../ui/Icon'
import { useCalendar } from './use-calendar'

/**
 * A ```calendar block, drawn: the Mac's calendars and the notes dated in the
 * range, side by side, as Notion's calendar view. Events are the calendar's
 * own - made, moved, resized, renamed and deleted here, and kept there; a note
 * can be made for one (Open notes), linked by its `event` property.
 *
 * Month: a click on a day makes an all-day event, an event is dragged to
 * another day. Week: hours down the side; a click makes a one-hour event,
 * an event is dragged to another time or day, and its foot to a new length.
 */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOUR_PX = 40
const SNAP_MIN = 30
const MONTH_MAX = 4

export type CalendarBlockProps = {
  /** The block's lines, between its fences. */
  source: string
  /** The note it is in: new notes for events go beside it unless the block names a folder. */
  notePath: string
  openFile: (path: string) => void
  /** Show the block as text, to change its settings. */
  onEditSource: () => void
  /** Its grid dragged to this height, in pixels. */
  onResize: (height: number) => void
}

type Draft =
  | { kind: 'event'; event: CalendarEvent }
  | { kind: 'new'; start: Date; end: Date; allDay: boolean }

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const time = (iso: string): string => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const minutesOf = (d: Date): number => d.getHours() * 60 + d.getMinutes()
const folderOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

export function CalendarBlock({ source, notePath, openFile, onEditSource, onResize }: CalendarBlockProps): React.ReactElement {
  const block = useMemo(() => parseCalendarBlock(source), [source])
  const [view, setView] = useState(block.view)
  const [anchor, setAnchor] = useState(() => new Date())
  const [draft, setDraft] = useState<Draft | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  /** The height while its edge is dragged; otherwise the block's own. */
  const [dragged, setDragged] = useState<number | null>(null)
  const height = dragged ?? block.height
  const root = useRef<HTMLDivElement | null>(null)

  const resize = (e: React.PointerEvent): void => {
    const grid = root.current?.querySelector<HTMLElement>('.cal-month, .cal-week__body')
    if (grid === null || grid === undefined || e.button !== 0) return
    e.preventDefault()
    const startY = e.clientY
    const startHeight = grid.getBoundingClientRect().height
    let last = Math.round(startHeight)
    const move = (m: PointerEvent): void => {
      last = Math.round(Math.min(CALENDAR_HEIGHT.max, Math.max(CALENDAR_HEIGHT.min, startHeight + m.clientY - startY)))
      setDragged(last)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('is-resizing-calendar')
      if (last !== Math.round(startHeight)) onResize(last)
      setDragged(null)
    }
    document.body.classList.add('is-resizing-calendar')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const days = useMemo(
    () => (view === 'month' ? monthGrid(anchor.getFullYear(), anchor.getMonth()) : Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i))),
    [view, anchor],
  )
  const from = isoLocal(days[0]!)
  const to = isoLocal(addDays(days[days.length - 1]!, 1))
  const data = useCalendar(from, to, block.date, block.notes)

  const shownCalendars = useMemo(
    () => (block.calendars.length === 0 ? data.calendars : data.calendars.filter((c) => block.calendars.some((t) => t.toLowerCase() === c.title.toLowerCase()))),
    [block.calendars, data.calendars],
  )
  const events = useMemo(() => data.events.filter((e) => shownCalendars.some((c) => c.id === e.calendar)), [data.events, shownCalendars])
  const calendarOf = (event: Pick<CalendarEvent, 'calendar'>): CalendarInfo | undefined => data.calendars.find((c) => c.id === event.calendar)
  const writable = shownCalendars.filter((c) => c.writable)

  const run = async (work: Promise<{ ok: boolean; error?: string }>): Promise<boolean> => {
    const done = await work
    if (!done.ok) setSaid(done.error ?? 'The calendar could not do that.')
    else setSaid(null)
    data.reload()
    return done.ok
  }
  const move = (event: CalendarEvent, start: string, end: string): void => {
    void run(api.invoke(IPC.calendarUpdate, { id: event.id, occurrence: event.occurrence, start, end }))
  }

  const step = (n: number): void =>
    setAnchor((a) => (view === 'month' ? new Date(a.getFullYear(), a.getMonth() + n, 1) : addDays(a, 7 * n)))
  const title =
    view === 'month'
      ? anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : `${days[0]!.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${days[6]!.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`

  return (
    <div
      className="cal"
      data-view={view}
      ref={root}
      data-sized={height === null ? undefined : ''}
      style={height === null ? undefined : ({ '--cal-height': `${height}px` } as React.CSSProperties)}
    >
      <div className="cal__bar">
        <span className="cal__title">{title}</span>
        <button className="cal__btn" aria-label="Previous" onClick={() => step(-1)}>
          <Icon name="chevron-left" size={14} />
        </button>
        <button className="cal__btn cal__btn--text" onClick={() => setAnchor(new Date())}>
          Today
        </button>
        <button className="cal__btn" aria-label="Next" onClick={() => step(1)}>
          <Icon name="chevron-right" size={14} />
        </button>
        <span className="cal__gap" />
        <div className="cal__views" role="tablist" aria-label="View">
          {(['month', 'week'] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} className={`cal__view${view === v ? ' is-on' : ''}`} onClick={() => setView(v)}>
              {v === 'month' ? 'Month' : 'Week'}
            </button>
          ))}
        </div>
        <button className="cal__btn" aria-label="Edit the calendar's settings" title="Settings (as text)" onClick={onEditSource}>
          <Icon name="settings" size={13} />
        </button>
      </div>

      <AccessNotice access={data.access} onAsk={() => void data.askAccess()} />
      {(said ?? data.error) !== null && (
        <p className="cal__said" role="status">
          {said ?? data.error}
        </p>
      )}

      {draft !== null && (
        <EventPanel
          draft={draft}
          calendars={writable}
          calendarOf={calendarOf}
          onClose={() => setDraft(null)}
          onSave={async (change) => {
            const ok =
              draft.kind === 'new'
                ? await run(api.invoke(IPC.calendarCreate, change.create!))
                : await run(api.invoke(IPC.calendarUpdate, { id: draft.event.id, occurrence: draft.event.occurrence, ...change.update! }))
            if (ok) setDraft(null)
          }}
          onDelete={async (all) => {
            if (draft.kind !== 'event') return
            if (await run(api.invoke(IPC.calendarDelete, { id: draft.event.id, occurrence: draft.event.occurrence, all }))) setDraft(null)
          }}
          onOpenNotes={async () => {
            if (draft.kind !== 'event') return
            const path = await notesFor(draft.event, calendarOf(draft.event), block.notes ?? folderOf(notePath))
            if (path === null) setSaid('The note could not be made.')
            else openFile(path)
          }}
        />
      )}

      {view === 'month' ? (
        <MonthView
          days={days}
          month={anchor.getMonth()}
          events={events}
          notes={data.notes}
          colourOf={(e) => calendarOf(e)?.color ?? '#888888'}
          canMake={data.access === 'granted' && writable.length > 0}
          onMake={(day) => setDraft({ kind: 'new', start: day, end: addDays(day, 1), allDay: true })}
          onOpen={(event) => setDraft({ kind: 'event', event })}
          onMove={(event, toDay) => {
            const fromDay = new Date(event.start)
            const diff = Math.round((new Date(toDay.getFullYear(), toDay.getMonth(), toDay.getDate()).getTime() - new Date(fromDay.getFullYear(), fromDay.getMonth(), fromDay.getDate()).getTime()) / 86_400_000)
            if (diff === 0) return
            const moved = shiftDays(event, diff)
            move(event, moved.start, moved.end)
          }}
          onOpenNote={openFile}
          onShowWeek={(day) => {
            setAnchor(day)
            setView('week')
          }}
        />
      ) : (
        <WeekView
          days={days}
          events={events}
          notes={data.notes}
          colourOf={(e) => calendarOf(e)?.color ?? '#888888'}
          canMake={data.access === 'granted' && writable.length > 0}
          onMake={(start, end, allDay) => setDraft({ kind: 'new', start, end, allDay })}
          onOpen={(event) => setDraft({ kind: 'event', event })}
          onMove={move}
          onOpenNote={openFile}
        />
      )}
      <div className="cal__resize" role="separator" aria-orientation="horizontal" aria-label="Drag to resize the calendar" title="Drag to resize" onPointerDown={resize} />
    </div>
  )
}

/** Whether Recto may read the calendars, and how to let it. Notes show whatever the answer. */
function AccessNotice({ access, onAsk }: { access: string | null; onAsk: () => void }): React.ReactElement | null {
  if (access === null || access === 'granted') return null
  if (access === 'not-asked')
    return (
      <div className="cal__access">
        <span>Show the events of the calendars on this Mac (iCloud, Google, Exchange…) here, and make and move them.</span>
        <button className="btn btn--sm btn--primary" onClick={onAsk}>
          Allow calendars
        </button>
      </div>
    )
  if (access === 'unavailable') return <div className="cal__access">Calendars are not available on this computer. Notes with a date still show.</div>
  return (
    <div className="cal__access">
      <span>Recto may not read your calendars. Turn on Recto under Privacy → Calendars.</span>
      <button className="btn btn--sm" onClick={() => void api.invoke(IPC.calendarOpenSettings)}>
        Open System Settings
      </button>
    </div>
  )
}

/** The note for an event: the one whose `event` property is its id, else a new one beside the calendar, opened. */
async function notesFor(event: CalendarEvent, calendar: CalendarInfo | undefined, folder: string): Promise<string | null> {
  const found = await api.invoke(IPC.indexNotesWith, 'event', event.id)
  if (found[0] !== undefined) return found[0]
  const name = (event.title.trim() || 'Event').replace(/[\\/:]/g, ' ')
  const made = await api.invoke(IPC.fsCreate, folder, `${name}.md`, 'file', 'number')
  if (!made.ok) return null
  let text = setField('', 'event', event.id)
  if (calendar !== undefined) text = setField(text, 'calendar', calendar.title)
  text = setField(text, 'date', event.allDay ? event.start.slice(0, 10) : event.start.slice(0, 16))
  const written = await api.invoke(IPC.fsWrite, made.path, text)
  return written.ok ? made.path : null
}

function EventChip({
  event,
  colour,
  onOpen,
  onPress,
}: {
  event: CalendarEvent
  colour: string
  onOpen: () => void
  /** Pressed: a drag may start (month view); a press that does not move is a click. */
  onPress?: (e: React.PointerEvent) => void
}): React.ReactElement {
  return (
    <button
      className={`cal-ev${event.allDay ? ' is-all-day' : ''}${onPress !== undefined && event.writable ? ' is-movable' : ''}`}
      style={{ '--ev': colour } as React.CSSProperties}
      onPointerDown={onPress}
      onClick={(e) => {
        e.stopPropagation()
        if (onPress === undefined) onOpen()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onPress !== undefined) onOpen()
      }}
      title={event.title}
    >
      {!event.allDay && <span className="cal-ev__time">{time(event.start)}</span>}
      <span className="cal-ev__title">{event.title || 'Untitled'}</span>
    </button>
  )
}

function NoteChip({ note, onOpen }: { note: DatedNote; onOpen: (path: string) => void }): React.ReactElement {
  return (
    <button
      className="cal-note"
      onClick={(e) => {
        e.stopPropagation()
        onOpen(note.path)
      }}
      title={note.path}
    >
      <Icon name="file-text" size={11} />
      <span className="cal-ev__title">{note.title || note.path.slice(note.path.lastIndexOf('/') + 1).replace(/\.md$/i, '')}</span>
    </button>
  )
}

function MonthView({
  days,
  month,
  events,
  notes,
  colourOf,
  canMake,
  onMake,
  onOpen,
  onMove,
  onOpenNote,
  onShowWeek,
}: {
  days: Date[]
  month: number
  events: CalendarEvent[]
  notes: DatedNote[]
  colourOf: (e: CalendarEvent) => string
  canMake: boolean
  onMake: (day: Date) => void
  onOpen: (e: CalendarEvent) => void
  onMove: (e: CalendarEvent, day: Date) => void
  onOpenNote: (path: string) => void
  onShowWeek: (day: Date) => void
}): React.ReactElement {
  /** An event pressed: moved to the day under the pointer when let go there, opened when let go where it was. */
  const [drag, setDrag] = useState<{ event: CalendarEvent; x: number; y: number; moved: boolean } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const dayAt = (x: number, y: number): string | null =>
    (document.elementFromPoint(x, y)?.closest('.cal-day') as HTMLElement | null)?.dataset['day'] ?? null
  const today = dayKey(new Date())
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const e of events) for (const d of eventDays(e)) map.set(d, [...(map.get(d) ?? []), e])
    for (const list of map.values()) list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start))
    return map
  }, [events])
  return (
    <div
      className={`cal-month${drag?.moved === true ? ' is-dragging' : ''}`}
      role="grid"
      aria-label="Month"
      onPointerMove={(e) => {
        if (drag === null) return
        const moved = drag.moved || Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4
        if (moved !== drag.moved) setDrag({ ...drag, moved })
        if (moved) setOver(dayAt(e.clientX, e.clientY))
      }}
      onPointerUp={(e) => {
        if (drag === null) return
        const d = drag
        setDrag(null)
        setOver(null)
        if (!d.moved) {
          onOpen(d.event)
          return
        }
        const key = dayAt(e.clientX, e.clientY)
        const target = days.find((day) => dayKey(day) === key)
        if (target !== undefined) onMove(d.event, target)
      }}
    >
      {WEEKDAYS.map((d) => (
        <span key={d} className="cal-month__weekday" role="columnheader">
          {d}
        </span>
      ))}
      {days.map((day) => {
        const key = dayKey(day)
        const evs = byDay.get(key) ?? []
        const ns = notes.filter((n) => n.date.slice(0, 10) === key)
        const items = evs.length + ns.length
        return (
          <div
            key={key}
            role="gridcell"
            data-day={key}
            aria-label={day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            className={`cal-day${day.getMonth() !== month ? ' is-other' : ''}${key === today ? ' is-today' : ''}${over === key ? ' is-over' : ''}`}
            onClick={() => canMake && drag === null && onMake(day)}
          >
            <span className="cal-day__num">{day.getDate()}</span>
            {evs.slice(0, MONTH_MAX).map((e) => (
              <EventChip
                key={`${e.id}|${e.occurrence}`}
                event={e}
                colour={colourOf(e)}
                onOpen={() => onOpen(e)}
                onPress={(p) => {
                  p.stopPropagation()
                  if (!e.writable) {
                    onOpen(e)
                    return
                  }
                  p.currentTarget.releasePointerCapture?.(p.pointerId)
                  setDrag({ event: e, x: p.clientX, y: p.clientY, moved: false })
                }}
              />
            ))}
            {ns.slice(0, Math.max(0, MONTH_MAX - evs.length)).map((n) => (
              <NoteChip key={n.path} note={n} onOpen={onOpenNote} />
            ))}
            {items > MONTH_MAX && (
              <button
                className="cal-day__more"
                onClick={(e) => {
                  e.stopPropagation()
                  onShowWeek(day)
                }}
              >
                +{items - MONTH_MAX} more
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

type WeekDrag = { event: CalendarEvent; mode: 'move' | 'resize'; x: number; y: number; minutes: number; days: number; moved: boolean }

function WeekView({
  days,
  events,
  notes,
  colourOf,
  canMake,
  onMake,
  onOpen,
  onMove,
  onOpenNote,
}: {
  days: Date[]
  events: CalendarEvent[]
  notes: DatedNote[]
  colourOf: (e: CalendarEvent) => string
  canMake: boolean
  onMake: (start: Date, end: Date, allDay: boolean) => void
  onOpen: (e: CalendarEvent) => void
  onMove: (e: CalendarEvent, start: string, end: string) => void
  onOpenNote: (path: string) => void
}): React.ReactElement {
  const grid = useRef<HTMLDivElement | null>(null)
  const [drag, setDrag] = useState<WeekDrag | null>(null)
  const today = dayKey(new Date())
  const scrolled = useRef(false)
  const columnWidth = (): number => (grid.current === null ? 1 : grid.current.querySelector('.cal-week__col')?.getBoundingClientRect().width ?? 1)

  const timed = events.filter((e) => !e.allDay && eventDays(e).length === 1)
  const allDay = events.filter((e) => e.allDay || eventDays(e).length > 1)

  const shown = (e: CalendarEvent): { start: Date; end: Date } => {
    const start = new Date(e.start)
    const end = new Date(e.end)
    if (drag === null || drag.event.id !== e.id || drag.event.occurrence !== e.occurrence) return { start, end }
    if (drag.mode === 'move') {
      const s = new Date(start.getFullYear(), start.getMonth(), start.getDate() + drag.days, start.getHours(), start.getMinutes() + drag.minutes)
      return { start: s, end: new Date(s.getTime() + (end.getTime() - start.getTime())) }
    }
    const e2 = new Date(end.getTime() + drag.minutes * 60_000)
    return { start, end: e2.getTime() - start.getTime() < SNAP_MIN * 60_000 ? new Date(start.getTime() + SNAP_MIN * 60_000) : e2 }
  }

  const begin = (event: CalendarEvent, mode: 'move' | 'resize', e: React.PointerEvent): void => {
    e.stopPropagation()
    if (!event.writable) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ event, mode, x: e.clientX, y: e.clientY, minutes: 0, days: 0, moved: false })
  }
  const track = (e: React.PointerEvent): void => {
    if (drag === null) return
    const minutes = Math.round(((e.clientY - drag.y) / HOUR_PX) * 60 / SNAP_MIN) * SNAP_MIN
    const dayShift = drag.mode === 'move' ? Math.round((e.clientX - drag.x) / columnWidth()) : 0
    if (minutes !== drag.minutes || dayShift !== drag.days) setDrag({ ...drag, minutes, days: dayShift, moved: true })
  }
  const finish = (): void => {
    if (drag === null) return
    const d = drag
    setDrag(null)
    if (!d.moved || (d.minutes === 0 && d.days === 0)) {
      onOpen(d.event)
      return
    }
    const next = shown(d.event)
    onMove(d.event, isoLocal(next.start), isoLocal(next.end))
  }

  return (
    <div className="cal-week">
      <div className="cal-week__head">
        <span />
        {days.map((day) => (
          <span key={dayKey(day)} className={`cal-week__day${dayKey(day) === today ? ' is-today' : ''}`}>
            {day.toLocaleDateString(undefined, { weekday: 'short' })} <b>{day.getDate()}</b>
          </span>
        ))}
      </div>
      <div className="cal-week__allday">
        <span className="cal-week__label">all-day</span>
        {days.map((day) => {
          const key = dayKey(day)
          return (
            <div key={key} className="cal-week__allcell" onClick={() => canMake && onMake(day, addDays(day, 1), true)}>
              {allDay
                .filter((e) => eventDays(e).includes(key))
                .map((e) => (
                  <EventChip key={`${e.id}|${e.occurrence}`} event={e} colour={colourOf(e)} onOpen={() => onOpen(e)} />
                ))}
              {notes
                .filter((n) => n.date.slice(0, 10) === key)
                .map((n) => (
                  <NoteChip key={n.path} note={n} onOpen={onOpenNote} />
                ))}
            </div>
          )
        })}
      </div>
      <div
        className="cal-week__body"
        ref={(el) => {
          // Opened at the working day, not at midnight.
          if (el !== null && !scrolled.current) {
            scrolled.current = true
            el.scrollTop = 7 * HOUR_PX
          }
        }}
      >
        <div className="cal-week__grid" ref={grid} onPointerMove={track} onPointerUp={finish}>
          <div className="cal-week__hours">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="cal-week__hour" style={{ height: HOUR_PX }}>
                {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const key = dayKey(day)
            return (
              <div
                key={key}
                className="cal-week__col"
                style={{ height: 24 * HOUR_PX }}
                onClick={(e) => {
                  if (!canMake || drag !== null) return
                  const top = e.currentTarget.getBoundingClientRect().top
                  const minutes = Math.floor(((e.clientY - top) / HOUR_PX) * 60 / SNAP_MIN) * SNAP_MIN
                  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes)
                  onMake(start, new Date(start.getTime() + 60 * 60_000), false)
                }}
              >
                {timed
                  .map((e) => ({ e, at: shown(e) }))
                  .filter(({ at }) => dayKey(at.start) === key)
                  .map(({ e, at }) => {
                    const top = (minutesOf(at.start) / 60) * HOUR_PX
                    const height = Math.max(18, ((at.end.getTime() - at.start.getTime()) / 3_600_000) * HOUR_PX)
                    return (
                      <div
                        key={`${e.id}|${e.occurrence}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${e.title || 'Untitled'}, ${time(isoLocal(at.start))}–${time(isoLocal(at.end))}`}
                        className={`cal-block${drag?.event.id === e.id ? ' is-dragging' : ''}${e.writable ? '' : ' is-fixed'}`}
                        style={{ top, height, '--ev': colourOf(e) } as React.CSSProperties}
                        onClick={(c) => c.stopPropagation()}
                        onPointerDown={(p) => begin(e, 'move', p)}
                        onKeyDown={(k) => k.key === 'Enter' && onOpen(e)}
                      >
                        {/* The title first, its start beside it; the whole span under it when the event is tall enough. */}
                        <span className="cal-block__title">
                          {e.title || 'Untitled'} <span className="cal-block__time">{time(isoLocal(at.start))}</span>
                        </span>
                        {height >= 44 && (
                          <span className="cal-block__span">
                            {time(isoLocal(at.start))}–{time(isoLocal(at.end))}
                          </span>
                        )}
                        {e.writable && <span className="cal-block__resize" aria-hidden="true" onPointerDown={(p) => begin(e, 'resize', p)} />}
                      </div>
                    )
                  })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** A date for an input: `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with a time. */
const inputValue = (d: Date, withTime: boolean): string => (withTime ? isoLocal(d).slice(0, 16) : dayKey(d))
const fromInput = (value: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value)
  return m === null ? null : new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0))
}

/** An event to make or change: its title, calendar, whether it lasts all day, and when. */
function EventPanel({
  draft,
  calendars,
  calendarOf,
  onClose,
  onSave,
  onDelete,
  onOpenNotes,
}: {
  draft: Draft
  calendars: CalendarInfo[]
  calendarOf: (e: CalendarEvent) => CalendarInfo | undefined
  onClose: () => void
  onSave: (change: {
    create?: { calendar: string; title: string; start: string; end: string; allDay: boolean }
    update?: { title: string; start: string; end: string; allDay: boolean; all?: boolean }
  }) => Promise<void>
  onDelete: (all: boolean) => Promise<void>
  onOpenNotes: () => Promise<void>
}): React.ReactElement {
  const existing = draft.kind === 'event' ? draft.event : null
  const [title, setTitle] = useState(existing?.title ?? '')
  const [calendar, setCalendar] = useState(existing?.calendar ?? calendars[0]?.id ?? '')
  const [allDay, setAllDay] = useState(existing?.allDay ?? (draft.kind === 'new' && draft.allDay))
  const startDate = existing === null ? (draft as { start: Date }).start : new Date(existing.start)
  const endRaw = existing === null ? (draft as { end: Date }).end : new Date(existing.end)
  // An all-day event is shown ending on its last day, not the day after.
  const endDate = allDay ? addDays(endRaw, -1) : endRaw
  const [start, setStart] = useState(inputValue(startDate, !allDay))
  const [end, setEnd] = useState(inputValue(endDate, !allDay))
  const [all, setAll] = useState(false)
  const fixed = existing !== null && !existing.writable

  const save = (): void => {
    const s = fromInput(start)
    const e = fromInput(end)
    if (s === null || e === null) return
    const endAt = allDay ? new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1) : e
    const startAt = allDay ? new Date(s.getFullYear(), s.getMonth(), s.getDate()) : s
    if (endAt < startAt) return
    const times = { title: title.trim(), start: isoLocal(startAt), end: isoLocal(endAt), allDay }
    void onSave(existing === null ? { create: { calendar, ...times } } : { update: { ...times, ...(existing.repeats && all ? { all: true } : {}) } })
  }

  return (
    <div className="cal-panel" role="dialog" aria-label={existing === null ? 'New event' : 'Event'}>
      <input
        className="cal-panel__title"
        aria-label="Event title"
        placeholder="New event"
        value={title}
        autoFocus
        disabled={fixed}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') onClose()
        }}
      />
      <div className="cal-panel__row">
        {existing === null ? (
          <select className="cal-panel__field" aria-label="Calendar" value={calendar} onChange={(e) => setCalendar(e.target.value)}>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        ) : (
          <span className="cal-panel__calendar" style={{ '--ev': calendarOf(existing)?.color ?? '#888' } as React.CSSProperties}>
            {calendarOf(existing)?.title ?? ''}
          </span>
        )}
        <label className="cal-panel__check">
          <input
            type="checkbox"
            checked={allDay}
            disabled={fixed}
            onChange={(e) => {
              const on = e.target.checked
              setAllDay(on)
              const s = fromInput(start) ?? startDate
              const en = fromInput(end) ?? endDate
              setStart(inputValue(on ? s : new Date(s.getFullYear(), s.getMonth(), s.getDate(), 9), !on))
              setEnd(inputValue(on ? en : new Date(s.getFullYear(), s.getMonth(), s.getDate(), 10), !on))
            }}
          />
          All day
        </label>
      </div>
      <div className="cal-panel__row">
        <input className="cal-panel__field" aria-label="Starts" type={allDay ? 'date' : 'datetime-local'} value={start} disabled={fixed} onChange={(e) => setStart(e.target.value)} />
        <span className="cal-panel__to">to</span>
        <input className="cal-panel__field" aria-label="Ends" type={allDay ? 'date' : 'datetime-local'} value={end} disabled={fixed} onChange={(e) => setEnd(e.target.value)} />
      </div>
      {existing?.repeats === true && !fixed && (
        <label className="cal-panel__check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Also every later time it repeats
        </label>
      )}
      {fixed && <p className="cal-panel__note">This calendar can't be changed from Recto.</p>}
      <div className="cal-panel__actions">
        {existing !== null && (
          <button className="btn btn--sm" onClick={() => void onOpenNotes()}>
            <Icon name="file-text" size={12} /> Open notes
          </button>
        )}
        {existing !== null && !fixed && (
          <button className="btn btn--sm btn--danger" onClick={() => void onDelete(all)}>
            Delete
          </button>
        )}
        <span className="cal__gap" />
        <button className="btn btn--sm btn--ghost" onClick={onClose}>
          {fixed ? 'Close' : 'Cancel'}
        </button>
        {!fixed && (
          <button className="btn btn--sm btn--primary" onClick={save} disabled={existing === null && calendar === ''}>
            {existing === null ? 'Add' : 'Save'}
          </button>
        )}
      </div>
    </div>
  )
}
