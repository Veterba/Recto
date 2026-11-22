import { describe, expect, it } from 'vitest'
import { dayKey, eventDays, isoLocal, monthGrid, parseCalendarBlock, shiftDays, weekStart, withCalendarSetting } from '../../src/shared/calendar'

describe('a ```calendar block', () => {
  it('reads its settings, the rest left at their defaults', () => {
    expect(parseCalendarBlock('')).toEqual({ view: 'month', calendars: [], date: 'date', notes: null, height: null })
    expect(parseCalendarBlock('view: week\ncalendars: Personal, Work\ndate: due\nnotes: /Projects/Trips/\nnonsense here')).toEqual({
      view: 'week',
      calendars: ['Personal', 'Work'],
      date: 'due',
      notes: 'Projects/Trips',
      height: null,
    })
    expect(parseCalendarBlock('view: year').view).toBe('month')
  })

  it('keeps the height it was dragged to, within bounds', () => {
    expect(parseCalendarBlock('height: 420').height).toBe(420)
    expect(parseCalendarBlock('height: 20').height).toBe(160)
    expect(parseCalendarBlock('height: tall').height).toBeNull()
  })

  it('has one setting changed in place, or added at the end', () => {
    expect(withCalendarSetting('view: week\nheight: 300', 'height', '420')).toBe('view: week\nheight: 420')
    expect(withCalendarSetting('view: week', 'height', '420')).toBe('view: week\nheight: 420')
    expect(withCalendarSetting('', 'height', '420')).toBe('height: 420')
  })
})

describe('the grid', () => {
  it('a month is whole weeks, Monday first', () => {
    const days = monthGrid(2026, 10) // November 2026: the 1st is a Sunday
    expect(dayKey(days[0]!)).toBe('2026-10-26')
    expect(dayKey(days[days.length - 1]!)).toBe('2026-12-06')
    expect(days.length % 7).toBe(0)
  })

  it('a week starts on its Monday', () => {
    expect(dayKey(weekStart(new Date(2026, 10, 22)))).toBe('2026-11-16')
    expect(dayKey(weekStart(new Date(2026, 10, 16)))).toBe('2026-11-16')
  })
})

describe('an event', () => {
  const at = (y: number, m: number, d: number, h = 0, min = 0): string => isoLocal(new Date(y, m - 1, d, h, min))

  it('covers the days it runs on; an all-day one ends the day before its end', () => {
    expect(eventDays({ start: at(2026, 11, 22, 9), end: at(2026, 11, 22, 10), allDay: false })).toEqual(['2026-11-22'])
    expect(eventDays({ start: at(2026, 11, 22), end: at(2026, 11, 25), allDay: true })).toEqual(['2026-11-22', '2026-11-23', '2026-11-24'])
    expect(eventDays({ start: at(2026, 11, 22, 22), end: at(2026, 11, 23, 1), allDay: false })).toEqual(['2026-11-22', '2026-11-23'])
    // Ending at midnight: not on the next day.
    expect(eventDays({ start: at(2026, 11, 22, 20), end: at(2026, 11, 23), allDay: false })).toEqual(['2026-11-22'])
  })

  it('moved by days keeps its times and length', () => {
    expect(shiftDays({ start: at(2026, 11, 30, 9, 30), end: at(2026, 11, 30, 10, 15) }, 2)).toEqual({ start: at(2026, 12, 2, 9, 30), end: at(2026, 12, 2, 10, 15) })
  })

  it('is written with the local offset, as the helper reads it', () => {
    expect(isoLocal(new Date(2026, 0, 5, 7, 4, 3))).toMatch(/^2026-01-05T07:04:03[+-]\d{2}:\d{2}$/)
  })
})
