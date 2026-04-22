import { parseISO, format, startOfDay, addDays, differenceInCalendarDays } from 'date-fns'

export function isWeekendDate(d: Date): boolean {
  const dow = d.getDay()
  return dow === 0 || dow === 6
}

/** First Mon–Fri on or after `d` (calendar day). */
export function snapToNextBusinessDay(d: Date): Date {
  let x = startOfDay(d)
  while (isWeekendDate(x)) x = addDays(x, 1)
  return x
}

/**
 * Map a CPM day index to a calendar date when indices count business days from `anchor`.
 * Index 0 is `anchor`; each +1 moves to the next weekday.
 */
export function businessIndexToDate(anchor: Date, index: number): Date {
  let d = startOfDay(anchor)
  let i = 0
  while (i < index) {
    d = addDays(d, 1)
    if (!isWeekendDate(d)) i++
  }
  return d
}

/** Inclusive count of Mon–Fri days from start through end (both ends inclusive). */
export function inclusiveBusinessDaysBetween(start: Date, end: Date): number {
  let a = startOfDay(start)
  const b = startOfDay(end)
  if (a > b) return 1
  let n = 0
  while (a <= b) {
    if (!isWeekendDate(a)) n++
    a = addDays(a, 1)
  }
  return Math.max(1, n)
}

export function inclusiveCalendarDaysBetween(start: Date, end: Date): number {
  const a = startOfDay(start)
  const b = startOfDay(end)
  if (a > b) return 1
  return Math.max(1, differenceInCalendarDays(b, a) + 1)
}

export function durationDaysFromStartEnd(
  start: Date,
  end: Date,
  businessOnly: boolean,
): number {
  return businessOnly
    ? inclusiveBusinessDaysBetween(start, end)
    : inclusiveCalendarDaysBetween(start, end)
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function parseIsoDateOnly(s: string | null): Date | null {
  if (!s || !ISO_DATE.test(s)) return null
  const d = startOfDay(parseISO(s))
  if (Number.isNaN(d.getTime())) return null
  return d
}

export function formatIsoDate(d: Date): string {
  return format(startOfDay(d), 'yyyy-MM-dd')
}

/**
 * Minimum CPM day index (same basis as `computeSchedule`) so scheduled ES is on or after this calendar date.
 * Used as a lower bound on early start when the task has a manual `startDate`.
 */
export function manualStartDateToMinScheduleIndex(
  scheduleOrigin: Date,
  businessOnly: boolean,
  startIso: string,
): number | null {
  const parsed = parseIsoDateOnly(startIso)
  if (!parsed) return null
  const origin = startOfDay(scheduleOrigin)
  if (businessOnly) {
    const target = snapToNextBusinessDay(parsed)
    let d = origin
    if (target < d) return 0
    let i = 0
    while (d < target) {
      d = addDays(d, 1)
      if (!isWeekendDate(d)) i++
    }
    return i
  }
  return Math.max(0, differenceInCalendarDays(parsed, origin))
}
