import { useCallback, useEffect, useState } from 'react'
import { api } from '../../app/api'
import { IPC, IPC_EVENT } from '@shared/ipc'
import type { CalendarAccess, CalendarEvent, CalendarInfo } from '@shared/calendar'
import type { DatedNote } from '@shared/indexer-protocol'
import { useNoteBus } from '../../app/note-bus'

type Loaded = { access: CalendarAccess | null; calendars: CalendarInfo[]; events: CalendarEvent[]; error: string | null }

/**
 * What was last read for a range, and for a range's dated notes: a calendar drawn again - scrolled back
 * into view, the note reopened - starts from it at its full height, then reads afresh.
 */
const loaded = new Map<string, Loaded>()
const datedNotes = new Map<string, DatedNote[]>()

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
  const range = `${from}|${to}`
  const notesKey = `${noteKey}|${from}|${to}|${folder ?? ''}`
  const [access, setAccess] = useState<CalendarAccess | null>(() => loaded.get(range)?.access ?? null)
  const [calendars, setCalendars] = useState<CalendarInfo[]>(() => loaded.get(range)?.calendars ?? [])
  const [events, setEvents] = useState<CalendarEvent[]>(() => loaded.get(range)?.events ?? [])
  const [notes, setNotes] = useState<DatedNote[]>(() => datedNotes.get(notesKey) ?? [])
  const [error, setError] = useState<string | null>(() => loaded.get(range)?.error ?? null)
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
      if (state !== 'granted') {
        loaded.set(range, { access: state, calendars: [], events: [], error: null })
        return
      }
      const [cals, evs] = await Promise.all([api.invoke(IPC.calendarList), api.invoke(IPC.calendarEvents, from, to)])
      if (!live) return
      const before = loaded.get(range)
      const next: Loaded = {
        access: state,
        calendars: cals.ok ? cals.calendars : (before?.calendars ?? []),
        events: evs.ok ? evs.events : (before?.events ?? []),
        error: !cals.ok ? cals.error : !evs.ok ? evs.error : null,
      }
      loaded.set(range, next)
      if (cals.ok) setCalendars(next.calendars)
      if (evs.ok) setEvents(next.events)
      setError(next.error)
    })()
    return () => {
      live = false
    }
  }, [from, to, range, tick])

  useEffect(() => {
    let live = true
    void api.invoke(IPC.indexDatedNotes, noteKey, from.slice(0, 10), to.slice(0, 10), folder).then((found) => {
      datedNotes.set(notesKey, found)
      if (live) setNotes(found)
    })
    return () => {
      live = false
    }
  }, [noteKey, from, to, folder, notesKey, revision, tick])

  const askAccess = useCallback(async () => {
    setAccess(await api.invoke(IPC.calendarRequestAccess))
    reload()
  }, [reload])

  return { access, calendars, events, notes, error, reload, askAccess }
}
