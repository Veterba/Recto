import type { CalendarAccess, CalendarEvent, CalendarInfo, CalendarResult, EventChange, EventRef, NewEvent } from '../../shared/calendar'
import { isoLocal } from '../../shared/calendar'

/** What the calendar code asks of a calendar: the Mac's (index.ts) or the stand-in here. */
export type CalendarBackend = {
  access(): Promise<CalendarAccess>
  requestAccess(): Promise<CalendarAccess>
  calendars(): Promise<CalendarResult<{ calendars: CalendarInfo[] }>>
  events(from: string, to: string): Promise<CalendarResult<{ events: CalendarEvent[] }>>
  create(event: NewEvent): Promise<CalendarResult<{ event: CalendarEvent }>>
  update(change: EventChange): Promise<CalendarResult<{ event: CalendarEvent }>>
  remove(ref: EventRef & { all?: boolean }): Promise<CalendarResult<object>>
}

/**
 * A calendar in memory, for tests and screenshots: two calendars - Personal,
 * which can be changed, and Holidays, which cannot - and a few events around
 * `day` (YYYY-MM-DD). It never touches the Mac's calendars, and answers the
 * same every run.
 */
export function fakeCalendar(day: string, changed: () => void): CalendarBackend {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const at = (offset: number, hour = 0, minute = 0): string => isoLocal(new Date(y, m - 1, d + offset, hour, minute))
  const calendars: CalendarInfo[] = [
    { id: 'personal', title: 'Personal', color: '#2f80ed', writable: true, account: 'On this Mac' },
    { id: 'holidays', title: 'Holidays', color: '#e0453d', writable: false, account: 'Subscribed' },
  ]
  let n = 0
  const make = (calendar: string, title: string, start: string, end: string, allDay: boolean): CalendarEvent => {
    n++
    return { id: `fake-${n}`, occurrence: start, calendar, title, start, end, allDay, repeats: false, writable: calendar === 'personal' }
  }
  const events: CalendarEvent[] = [
    make('personal', 'Dentist', at(1, 9, 30), at(1, 10, 15), false),
    make('personal', 'Garden club', at(3, 18), at(3, 20), false),
    make('personal', 'Trip to Kyoto', at(8), at(12), true),
    make('holidays', 'Autumn holiday', at(-2), at(-1), true),
  ]
  const find = (ref: EventRef): CalendarEvent | undefined => events.find((e) => e.id === ref.id)
  const ok = <T>(value: T): Promise<CalendarResult<T>> => Promise.resolve({ ok: true, ...value })
  const no = (error: string): Promise<CalendarResult<never>> => Promise.resolve({ ok: false, error })

  return {
    access: () => Promise.resolve('granted'),
    requestAccess: () => Promise.resolve('granted'),
    calendars: () => ok({ calendars }),
    events: (from, to) => {
      const a = new Date(from).getTime()
      const b = new Date(to).getTime()
      return ok({ events: events.filter((e) => new Date(e.end).getTime() > a && new Date(e.start).getTime() < b).map((e) => ({ ...e })) })
    },
    create: (event) => {
      const calendar = calendars.find((c) => c.id === event.calendar)
      if (calendar === undefined) return no('No such calendar.')
      if (!calendar.writable) return no("That calendar can't be changed.")
      const made = make(event.calendar, event.title, event.start, event.end, event.allDay)
      events.push(made)
      changed()
      return ok({ event: { ...made } })
    },
    update: (change) => {
      const event = find(change)
      if (event === undefined) return no('That event is gone.')
      if (!event.writable) return no("That calendar can't be changed.")
      for (const key of ['title', 'start', 'end', 'allDay', 'location', 'calendar'] as const) if (change[key] !== undefined) Object.assign(event, { [key]: change[key] })
      event.occurrence = event.start
      changed()
      return ok({ event: { ...event } })
    },
    remove: (ref) => {
      const event = find(ref)
      if (event === undefined) return no('That event is gone.')
      if (!event.writable) return no("That calendar can't be changed.")
      events.splice(events.indexOf(event), 1)
      changed()
      return ok({})
    },
  }
}
