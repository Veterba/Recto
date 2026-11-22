import { describe, expect, it, vi } from 'vitest'
import { fakeCalendar } from '../../src/main/calendar/fake'
import { isoLocal } from '../../src/shared/calendar'

/** The stand-in calendar tests and screenshots use: it behaves as the Mac's does where Recto can tell. */

describe('the stand-in calendar', () => {
  const day = '2026-09-20'
  const at = (d: number, h = 0): string => isoLocal(new Date(2026, 8, d, h))

  it('lists the events in a range, and says when something changed', async () => {
    const changed = vi.fn()
    const cal = fakeCalendar(day, changed)
    const listed = await cal.events(at(20), at(27))
    expect(listed.ok && listed.events.map((e) => e.title)).toEqual(['Dentist', 'Garden club'])
    const made = await cal.create({ calendar: 'personal', title: 'Seeds', start: at(22, 9), end: at(22, 10), allDay: false })
    expect(made.ok).toBe(true)
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('moves, renames and deletes an event of a calendar that can be changed', async () => {
    const cal = fakeCalendar(day, () => {})
    const listed = await cal.events(at(21), at(22))
    const dentist = listed.ok ? listed.events[0]! : null
    const moved = await cal.update({ id: dentist!.id, occurrence: dentist!.occurrence, start: at(23, 9), end: at(23, 10), title: 'Dentist (moved)' })
    expect(moved.ok && { title: moved.event.title, start: moved.event.start }).toEqual({ title: 'Dentist (moved)', start: at(23, 9) })
    expect((await cal.remove({ id: dentist!.id, occurrence: at(23, 9) })).ok).toBe(true)
    const after = await cal.events(at(20), at(30))
    expect(after.ok && after.events.map((e) => e.title)).not.toContain('Dentist (moved)')
  })

  it('refuses to change a calendar that cannot be changed', async () => {
    const cal = fakeCalendar(day, () => {})
    expect(await cal.create({ calendar: 'holidays', title: 'x', start: at(22), end: at(23), allDay: true })).toEqual({ ok: false, error: "That calendar can't be changed." })
    const listed = await cal.events(at(17), at(20))
    const holiday = listed.ok ? listed.events.find((e) => e.calendar === 'holidays')! : null
    expect((await cal.remove({ id: holiday!.id, occurrence: holiday!.occurrence })).ok).toBe(false)
  })
})
