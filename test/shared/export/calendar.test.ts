import { describe, expect, it } from 'vitest'
import { isoLocal, parseCalendarBlock, type CalendarEvent } from '../../../src/shared/calendar'
import { calendarBlocks } from '../../../src/shared/export/calendar'
import type { Block, Run } from '../../../src/shared/export/model'
import type { DatedNote } from '../../../src/shared/indexer-protocol'
import { fromMarkdown } from '../../../src/renderer/features/export/from-markdown'

/** A ```calendar block on paper: a month as a table of its weeks, a week as its days. */

const NOW = new Date(2026, 10, 22, 12)
const at = (d: number, h: number, m = 0): string => isoLocal(new Date(2026, 10, d, h, m))
const event = (title: string, start: string, end: string, allDay = false): CalendarEvent => ({
  id: title,
  occurrence: start,
  calendar: 'home',
  title,
  start,
  end,
  allDay,
  repeats: false,
  writable: true,
})
const EVENTS = [
  event('Dentist', at(24, 9, 30), at(24, 10)),
  event('Standup', at(24, 8), at(24, 8, 15)),
  event('Holiday', isoLocal(new Date(2026, 10, 24)), isoLocal(new Date(2026, 10, 25)), true),
]
const NOTES: DatedNote[] = [{ path: 'Seed order.md', title: 'Seed order', date: '2026-11-26' }]
const text = (rs: readonly Run[]): string => rs.map((r) => (r.kind === 'text' ? r.text : r.kind === 'break' ? ' | ' : '')).join('')
const words = (b: Block): string => (b.kind === 'para' ? text(b.runs) : b.kind)

describe('a calendar in a note', () => {
  it('is read as a calendar to fill in, not printed as its settings', () => {
    const [b] = fromMarkdown('```calendar\nview: week\n```\n')
    expect(b).toEqual({ kind: 'calendar', source: 'view: week', line: 0 })
  })
})

describe('a month on paper', () => {
  const blocks = calendarBlocks(parseCalendarBlock('view: month'), NOW, EVENTS, NOTES, 3)
  const table = blocks[0]!

  it('a table captioned with its name: the weekdays, then a row a week', () => {
    expect(blocks).toHaveLength(1)
    expect(table.kind).toBe('table')
    if (table.kind !== 'table') return
    expect(table.caption).toBe('November 2026')
    expect(table.rows[0]!.map(text)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(table.rows.length - 1).toBe(6)
  })

  it('a day’s cell: its number, the all-day events, the timed ones by time, the notes dated that day', () => {
    if (table.kind !== 'table') return
    const cells = table.rows.slice(1).flat().map(text)
    expect(cells).toContain('24 | Holiday | 08:00 Standup | 09:30 Dentist')
    expect(cells).toContain('26 | Seed order')
    expect(cells).toContain('25')
    expect(blocks.every((b) => b.line === 3)).toBe(true)
  })
})

describe('a week on paper', () => {
  it('its days that have something on, each with its events and notes; an empty day left out', () => {
    const blocks = calendarBlocks(parseCalendarBlock('view: week'), NOW, EVENTS, NOTES, 0)
    expect(words(blocks[0]!)).toBe('Week of 16 November – 22 November 2026')
    // The 22nd is a Sunday: its week is the 16th to the 22nd, where nothing is on.
    expect(blocks.map(words)).toEqual(['Week of 16 November – 22 November 2026', 'Nothing on this week.'])
    const next = calendarBlocks(parseCalendarBlock('view: week'), new Date(2026, 10, 24), EVENTS, NOTES, 0)
    expect(next.map(words)).toEqual(['Week of 23 November – 29 November 2026', 'Tuesday 24 November', 'list', 'Thursday 26 November', 'list'])
    const tuesday = next[2]!
    expect(tuesday.kind === 'list' ? tuesday.items.map((i) => words(i.blocks[0]!)) : []).toEqual(['Holiday', '08:00–08:15 Standup', '09:30–10:00 Dentist'])
  })
})
