import { useCallback, useEffect, useState } from 'react'
import { api } from '../../app/api'
import { IPC, IPC_EVENT } from '@shared/ipc'
import type { CalendarAccess, CalendarEvent, CalendarInfo } from '@shared/calendar'
import type { DatedNote } from '@shared/indexer-protocol'
import { useNoteBus } from '../../app/note-bus'

/**
 * What a calendar shows for a range of days: whether Recto may read the Mac's
 * calendars, those calendars, their events, and the notes dated in the range.
 * Read again when the calendars change (in Recto or anywhere else) and when
 * the vault does.
 */
export function useCalendar(
  from: string,
  to: string,
  noteKey: string,
  folder: string | null,
): {
  access: CalendarAccess | null
  calendars: CalendarInfo[]
  events: CalendarEvent[]
  notes: DatedNote[]
  error: string | null
  reload: () => void
  askAccess: () => Promise<void>
} {
  const [access, setAccess] = useState<CalendarAccess | null>(null)
  const [calendars, setCalendars] = useState<CalendarInfo[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [notes, setNotes] = useState<DatedNote[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const { revision } = useNoteBus()
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => api.on(IPC_EVENT.calendarChanged, reload), [reload])

  useEffect(() => {
    let live = true
    void (async () => {
      const state = await api.invoke(IPC.calendarAccess)
      if (!live) return
      setAccess(state)
      if (state !== 'granted') return
      const [cals, evs] = await Promise.all([api.invoke(IPC.calendarList), api.invoke(IPC.calendarEvents, from, to)])
      if (!live) return
      if (cals.ok) setCalendars(cals.calendars)
      if (evs.ok) setEvents(evs.events)
      setError(!cals.ok ? cals.error : !evs.ok ? evs.error : null)
    })()
    return () => {
      live = false
    }
  }, [from, to, tick])

  useEffect(() => {
    let live = true
    void api.invoke(IPC.indexDatedNotes, noteKey, from.slice(0, 10), to.slice(0, 10), folder).then((found) => {
      if (live) setNotes(found)
    })
    return () => {
      live = false
    }
  }, [noteKey, from, to, folder, revision, tick])

  const askAccess = useCallback(async () => {
    setAccess(await api.invoke(IPC.calendarRequestAccess))
    reload()
  }, [reload])

  return { access, calendars, events, notes, error, reload, askAccess }
}
