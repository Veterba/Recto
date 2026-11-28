import { dayKey, eventDays, monthGrid, weekStart, type CalendarBlock, type CalendarEvent } from '../calendar'
import type { DatedNote } from '../indexer-protocol'
import type { Block, Run } from './model'

/**
 * A ```calendar block on paper, as it looks when exported: a month as a table of its weeks, a day's
 * events and dated notes in its cell; a week as its days, each with what is on it. The events are the
 * Mac's calendars' at that moment, the notes those dated by the block's property - what the block in
 * the note shows, read the same way (features/calendar/CalendarBlock.tsx).
 */

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** The days a calendar shows around `now`: a month's grid (six weeks), or a week from Monday. */
export function calendarDays(view: CalendarBlock['view'], now: Date): Date[] {
  return view === 'month' ? monthGrid(now.getFullYear(), now.getMonth()) : Array.from({ length: 7 }, (_, i) => addDays(weekStart(now), i))
}

const time = (iso: string): string => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** What is on a day: all-day events first, then timed ones by start, then the notes dated that day. */
function onDay(key: string, events: readonly CalendarEvent[], notes: readonly DatedNote[], ranges: boolean): string[] {
  const today = events.filter((e) => eventDays(e).includes(key))
  const allDay = today.filter((e) => e.allDay || eventDays(e).length > 1).map((e) => e.title)
  const timed = today
    .filter((e) => !e.allDay && eventDays(e).length === 1)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((e) => `${time(e.start)}${ranges ? `–${time(e.end)}` : ''} ${e.title}`)
  return [...allDay, ...timed, ...notes.filter((n) => n.date.slice(0, 10) === key).map((n) => n.title)]
}

const bold = (text: string): Run => ({ kind: 'text', text, bold: true })
const plain = (text: string): Run => ({ kind: 'text', text })

/** The block as a document's blocks; `line` is the block's own, for each of them. */
export function calendarBlocks(block: CalendarBlock, now: Date, events: readonly CalendarEvent[], notes: readonly DatedNote[], line: number): Block[] {
  const days = calendarDays(block.view, now)
  if (block.view === 'month') {
    const title = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
    const rows: Run[][][] = [DAY_NAMES.map((d) => [plain(d)])]
    for (let w = 0; w < days.length; w += 7)
      rows.push(
        days.slice(w, w + 7).map((d) => {
          const cell: Run[] = [bold(String(d.getDate()))]
          for (const item of onDay(dayKey(d), events, notes, false)) cell.push({ kind: 'break' }, plain(item))
          return cell
        }),
      )
    return [{ kind: 'table', align: DAY_NAMES.map(() => null), rows, caption: title, line }]
  }
  const out: Block[] = []
  for (const d of days) {
    const items = onDay(dayKey(d), events, notes, true)
    if (items.length === 0) continue
    out.push({ kind: 'para', runs: [bold(d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))], line })
    out.push({ kind: 'list', ordered: false, start: 1, items: items.map((text) => ({ task: null, blocks: [{ kind: 'para', runs: [plain(text)], line }] })), line })
  }
  const first = days[0]!
  const range = `${first.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} – ${days[6]!.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
  return [{ kind: 'para', runs: [bold(`Week of ${range}`)], line }, ...(out.length === 0 ? [{ kind: 'para' as const, runs: [plain('Nothing on this week.')], line }] : out)]
}
