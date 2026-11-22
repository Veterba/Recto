import { app, BrowserWindow, shell } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { CalendarAccess, CalendarEvent, CalendarInfo, CalendarResult, EventChange, EventRef, NewEvent } from '../../shared/calendar'
import { IPC_EVENT } from '../../shared/ipc'
import { calendarFake } from '../config'
import { sendEvent } from '../events'
import { fakeCalendar, type CalendarBackend } from './fake'

/**
 * The Mac's calendars, through the EventKit helper (native/calendar, built into
 * resources/bin by scripts/build-calendar.cjs): started the first time it is
 * needed and kept, one JSON request per line, answers matched by id. When the
 * calendars change - here, in the Calendar app, on a phone - the helper says
 * so and every window is told to read again.
 *
 * With RECTO_CALENDAR_FAKE (tests, the snapshot script) an in-memory stand-in
 * answers instead, and the Mac's calendars are never touched.
 */

const helperPath = (): string =>
  app.isPackaged ? path.join(process.resourcesPath, 'bin', 'recto-calendar') : path.join(app.getAppPath(), 'resources', 'bin', 'recto-calendar')

let child: ChildProcessWithoutNullStreams | null = null
let nextId = 1
const waiting = new Map<number, (answer: Record<string, unknown>) => void>()

function changed(): void {
  for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) sendEvent(window, IPC_EVENT.calendarChanged)
}

function helper(): ChildProcessWithoutNullStreams | null {
  if (child !== null) return child
  const file = helperPath()
  if (process.platform !== 'darwin' || !fs.existsSync(file)) return null
  const proc = spawn(file, [], { stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let at: number
    while ((at = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (line === '') continue
      let message: Record<string, unknown>
      try {
        message = JSON.parse(line) as Record<string, unknown>
      } catch {
        continue
      }
      if (message['event'] === 'changed') {
        changed()
        continue
      }
      const id = typeof message['id'] === 'number' ? message['id'] : -1
      waiting.get(id)?.(message)
      waiting.delete(id)
    }
  })
  proc.stderr.on('data', (chunk: Buffer) => console.error('[calendar]', chunk.toString().trim()))
  proc.on('exit', () => {
    if (child === proc) child = null
    for (const [id, resolve] of waiting) {
      resolve({ ok: false, error: 'The calendar helper stopped.' })
      waiting.delete(id)
    }
  })
  child = proc
  return proc
}

/** One request to the helper; access asked for waits as long as the person takes with macOS's dialog. */
function ask(request: Record<string, unknown>, timeoutMs = 20_000): Promise<Record<string, unknown>> {
  const proc = helper()
  if (proc === null) return Promise.resolve({ ok: false, error: 'Calendars are not available here.', unavailable: true })
  const id = nextId++
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      resolve({ ok: false, error: 'The calendars did not answer.' })
    }, timeoutMs)
    waiting.set(id, (answer) => {
      clearTimeout(timer)
      resolve(answer)
    })
    proc.stdin.write(`${JSON.stringify({ ...request, id })}\n`)
  })
}

const result = <T>(answer: Record<string, unknown>, pick: (a: Record<string, unknown>) => T): CalendarResult<T> =>
  answer['ok'] === true ? { ok: true, ...pick(answer) } : { ok: false, error: typeof answer['error'] === 'string' ? answer['error'] : 'The calendars could not do that.' }

const macBackend: CalendarBackend = {
  async access() {
    const answer = await ask({ kind: 'status' })
    if (answer['unavailable'] === true) return 'unavailable'
    return (typeof answer['status'] === 'string' ? answer['status'] : 'unknown') as CalendarAccess
  },
  async requestAccess() {
    const answer = await ask({ kind: 'request' }, 10 * 60_000)
    if (answer['unavailable'] === true) return 'unavailable'
    return (typeof answer['status'] === 'string' ? answer['status'] : 'unknown') as CalendarAccess
  },
  async calendars() {
    return result(await ask({ kind: 'calendars' }), (a) => ({ calendars: a['calendars'] as CalendarInfo[] }))
  },
  async events(from, to) {
    return result(await ask({ kind: 'events', from, to }), (a) => ({ events: a['events'] as CalendarEvent[] }))
  },
  async create(event) {
    return result(await ask({ kind: 'create', ...event }), (a) => ({ event: a['event'] as CalendarEvent }))
  },
  async update(change) {
    return result(await ask({ kind: 'update', ...change }), (a) => ({ event: a['event'] as CalendarEvent }))
  },
  async remove(ref) {
    return result(await ask({ kind: 'delete', ...ref }), () => ({}))
  },
}

let fake: CalendarBackend | null = null
const backend = (): CalendarBackend => {
  const day = calendarFake()
  if (day === undefined) return macBackend
  fake ??= fakeCalendar(day, changed)
  return fake
}

export const calendarAccess = (): Promise<CalendarAccess> => backend().access()
export const requestCalendarAccess = (): Promise<CalendarAccess> => backend().requestAccess()
export const listCalendars = (): Promise<CalendarResult<{ calendars: CalendarInfo[] }>> => backend().calendars()
export const listEvents = (from: string, to: string): Promise<CalendarResult<{ events: CalendarEvent[] }>> => backend().events(from, to)
export const createEvent = (event: NewEvent): Promise<CalendarResult<{ event: CalendarEvent }>> => backend().create(event)
export const updateEvent = (change: EventChange): Promise<CalendarResult<{ event: CalendarEvent }>> => backend().update(change)
export const deleteEvent = (ref: EventRef & { all?: boolean }): Promise<CalendarResult<object>> => backend().remove(ref)

/** System Settings at Privacy → Calendars, where access said no to is turned on. */
export const openCalendarSettings = (): void =>
  void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars')

app.on('will-quit', () => {
  child?.kill()
  child = null
})
