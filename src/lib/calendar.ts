/**
 * Builds a monthly recurring reminder as an .ics file (works with Google, Apple and Outlook calendars).
 * With `early`, a second event a few days ahead is added, as its own event because some calendars
 * drop the alarms of an imported file and only show the events.
 */

/** A day counted from the month's end (-1 is the last day) when it is not positive. */
type MonthDay = number

/** The day of the month `days` before `day`, running back into the month before when needed. */
export function monthDayBefore(day: number, days: number): MonthDay {
  const d = day - days
  return d >= 1 ? d : d - 1
}

const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate()

/** Where a month day falls in one month; the 29th–31st move back to the last day of a shorter month. */
function dateIn(year: number, month: number, day: MonthDay): Date {
  const last = daysIn(year, month)
  return new Date(year, month, day > 0 ? Math.min(day, last) : Math.max(1, last + 1 + day))
}

/** "Every month on this day", written so that the 29th–31st fall on the last day of shorter months. */
export function monthlyRule(day: MonthDay): string {
  if (day <= 28) return `FREQ=MONTHLY;BYMONTHDAY=${day}`
  const days = Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')
  return `FREQ=MONTHLY;BYMONTHDAY=${days};BYSETPOS=-1`
}

export function buildReminderIcs(opts: {
  day: number
  title: string
  description: string
  url: string
  /** An extra event this many days before `day`, under its own title. */
  early?: { days: number; title: string }
  now?: Date
}): string {
  const now = opts.now ?? new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n')

  const event = (day: MonthDay, title: string) => {
    // First occurrence: this month if the day hasn't passed yet, otherwise next month.
    let start = dateIn(now.getFullYear(), now.getMonth(), day)
    if (start < today) start = dateIn(now.getFullYear(), now.getMonth() + 1, day)
    const next = new Date(start)
    next.setDate(next.getDate() + 1)
    return [
      'BEGIN:VEVENT',
      `UID:${crypto.randomUUID()}@dpdc-bill-check`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date(start)}`,
      `DTEND;VALUE=DATE:${date(next)}`,
      `RRULE:${monthlyRule(day)}`,
      `SUMMARY:${escape(title)}`,
      `DESCRIPTION:${escape(opts.description)}`,
      `URL:${opts.url}`,
      'BEGIN:VALARM',
      'TRIGGER:PT9H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escape(title)}`,
      'END:VALARM',
      'END:VEVENT',
    ]
  }

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DPDC Bill Check//EN',
    'CALSCALE:GREGORIAN',
    ...(opts.early && opts.early.days > 0 ? event(monthDayBefore(opts.day, opts.early.days), opts.early.title) : []),
    ...event(opts.day, opts.title),
    'END:VCALENDAR',
  ].join('\r\n')
}

export function downloadFile(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
