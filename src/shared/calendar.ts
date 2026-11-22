/**
 * Calendars and their events, as Recto reads and changes them: the Mac's
 * calendars (every account added to the Calendar app) through the EventKit
 * helper in native/calendar. Events stay in the calendar; nothing is copied
 * into the vault.
 *
 * Times are ISO 8601 with an offset. An all-day event runs from the start of
 * its first day to the start of the day after its last.
 */

/** Whether Recto may read and change the calendars; `unavailable`: no helper (not a Mac, or it is not built). */
export type CalendarAccess = 'granted' | 'not-asked' | 'denied' | 'restricted' | 'write-only' | 'unavailable' | 'unknown'

export type CalendarInfo = {
  id: string
  title: string
  /** `#rrggbb`, the calendar's own colour. */
  color: string
  writable: boolean
  /** The account it belongs to: iCloud, a Google address, Exchange... */
  account: string
}

export type CalendarEvent = {
  id: string
  /** The start of this occurrence, as first scheduled: tells one occurrence of a repeating event from the others. */
  occurrence: string
  calendar: string
  title: string
  start: string
  end: string
  allDay: boolean
  repeats: boolean
  writable: boolean
  location?: string
  notes?: string
  url?: string
}

/** One event, by its id and, for a repeating one, its occurrence. */
export type EventRef = { id: string; occurrence: string }

export type NewEvent = { calendar: string; title: string; start: string; end: string; allDay: boolean }

/** What may change in an event; `all`: every later occurrence of a repeating one, not only this. */
export type EventChange = EventRef & Partial<Pick<CalendarEvent, 'title' | 'start' | 'end' | 'allDay' | 'location' | 'calendar'>> & { all?: boolean }

export type CalendarResult<T> = ({ ok: true } & T) | { ok: false; error: string }

/** A ```calendar block's settings, as written in the note. */
export type CalendarBlock = {
  /** month or week. */
  view: 'month' | 'week'
  /** Calendars shown, by title; empty: all of them. */
  calendars: string[]
  /** Notes shown on the grid: those with this date property (and in `notes` when given: a folder). */
  date: string
  notes: string | null
  /** The grid's height in pixels, as it was dragged to; null: as tall as it needs. */
  height: number | null
}

/** How short and how tall a calendar's grid may be dragged. */
export const CALENDAR_HEIGHT = { min: 160, max: 1200 } as const

/** A ```calendar block's lines (`key: value`), read; anything unknown is ignored, anything missing takes its default. */
export function parseCalendarBlock(source: string): CalendarBlock {
  const block: CalendarBlock = { view: 'month', calendars: [], date: 'date', notes: null, height: null }
  for (const line of source.split(/\r?\n/)) {
    const m = /^\s*([a-z]+)\s*:\s*(.*?)\s*$/i.exec(line)
    if (m === null) continue
    const key = m[1]!.toLowerCase()
    const value = m[2]!
    if (key === 'view' && (value === 'month' || value === 'week')) block.view = value
    else if (key === 'calendars') block.calendars = value.split(',').map((c) => c.trim()).filter((c) => c !== '')
    else if (key === 'date' && value !== '') block.date = value
    else if (key === 'notes' && value !== '') block.notes = value.replace(/^\/+|\/+$/g, '')
    else if (key === 'height' && /^\d+$/.test(value)) block.height = Math.min(CALENDAR_HEIGHT.max, Math.max(CALENDAR_HEIGHT.min, Number(value)))
  }
  return block
}

/** A block's lines with one setting given a value: its line changed, or added at the end. */
export function withCalendarSetting(source: string, key: string, value: string): string {
  const lines = source === '' ? [] : source.split('\n')
  const at = lines.findIndex((line) => new RegExp(`^\\s*${key}\\s*:`, 'i').test(line))
  if (at === -1) lines.push(`${key}: ${value}`)
  else lines[at] = `${key}: ${value}`
  return lines.join('\n')
}

/** The days a month view shows: whole weeks, Monday first, from the week holding the 1st to the week holding the last day. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1)
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7))
  const last = new Date(year, month + 1, 0)
  const end = new Date(year, month + 1, 0 + (6 - ((last.getDay() + 6) % 7)))
  const days: Date[] = []
  for (let d = new Date(start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d)
  return days
}

/** The Monday of the week holding `day`. */
export const weekStart = (day: Date): Date => new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7))

/** `YYYY-MM-DD` of a local date. */
export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** A local date and time as ISO 8601 with the local offset, as the helper reads it. */
export function isoLocal(d: Date): string {
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** The days an event covers, as `YYYY-MM-DD`: an all-day event ends the day before its end. */
export function eventDays(event: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>): string[] {
  const start = new Date(event.start)
  const endRaw = new Date(event.end)
  const end = event.allDay || (endRaw.getHours() === 0 && endRaw.getMinutes() === 0 && endRaw > start) ? new Date(endRaw.getTime() - 1) : endRaw
  const days: string[] = []
  for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    days.push(dayKey(d))
  return days.length === 0 ? [dayKey(start)] : days
}

/** The same event moved by whole days, its length kept. */
export function shiftDays(event: Pick<CalendarEvent, 'start' | 'end'>, days: number): { start: string; end: string } {
  const move = (iso: string): string => {
    const d = new Date(iso)
    return isoLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds()))
  }
  return { start: move(event.start), end: move(event.end) }
}
