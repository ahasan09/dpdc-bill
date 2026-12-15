import { describe, expect, it } from 'vitest'
import { buildReminderIcs, monthDayBefore, monthlyRule } from './calendar'

const base = { title: 'Pay rent', description: 'Due by the 10th', url: 'https://example.test/#rent' }
const lines = (ics: string, key: string) => ics.split('\r\n').filter((l) => l.startsWith(key))

describe('calendar reminder', () => {
  it('repeats monthly on the day, starting this month or the next', () => {
    const before = buildReminderIcs({ ...base, day: 10, now: new Date(2026, 11, 5, 12) })
    expect(lines(before, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20261210'])
    expect(lines(before, 'RRULE')).toEqual(['RRULE:FREQ=MONTHLY;BYMONTHDAY=10'])
    const after = buildReminderIcs({ ...base, day: 10, now: new Date(2026, 11, 15, 12) })
    expect(lines(after, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20270110'])
  })

  it('adds an earlier event with its own title', () => {
    const ics = buildReminderIcs({ ...base, day: 10, early: { days: 3, title: 'Rent due in 3 days' }, now: new Date(2026, 11, 8, 12) })
    // The 7th has passed this month, the 10th has not.
    expect(lines(ics, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20270107', 'DTSTART;VALUE=DATE:20261210'])
    expect(lines(ics, 'SUMMARY')).toEqual(['SUMMARY:Rent due in 3 days', 'SUMMARY:Pay rent'])
    expect(lines(ics, 'RRULE')[0]).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=7')
    expect(lines(buildReminderIcs({ ...base, day: 10, early: { days: 0, title: 'x' } }), 'BEGIN:VEVENT')).toHaveLength(1)
  })

  it('counts back into the month before from its end', () => {
    expect(monthDayBefore(10, 3)).toBe(7)
    expect(monthDayBefore(3, 3)).toBe(-1)
    expect(monthDayBefore(2, 3)).toBe(-2)
    const ics = buildReminderIcs({ ...base, day: 2, early: { days: 3, title: 'Soon' }, now: new Date(2027, 1, 3, 12) })
    // Three days before 2 March 2027 is 27 February, the second-to-last day of the month.
    expect(lines(ics, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20270227', 'DTSTART;VALUE=DATE:20270302'])
    expect(lines(ics, 'RRULE')[0]).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=-2')
  })

  it('moves the 29th to 31st to the last day of shorter months', () => {
    expect(monthlyRule(28)).toBe('FREQ=MONTHLY;BYMONTHDAY=28')
    expect(monthlyRule(30)).toBe('FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1')
    const ics = buildReminderIcs({ ...base, day: 31, now: new Date(2027, 1, 3, 12) })
    expect(lines(ics, 'DTSTART')).toEqual(['DTSTART;VALUE=DATE:20270228'])
    expect(lines(ics, 'RRULE')).toEqual(['RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1'])
  })
})
