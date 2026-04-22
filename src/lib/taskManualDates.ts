import type { ProjectFile, Task } from './schema'
import {
  durationDaysFromStartEnd,
  formatIsoDate,
  isWeekendDate,
  parseIsoDateOnly,
  snapToNextBusinessDay,
} from './calendarBusiness'

export type TaskManualDateUpdates = {
  startDate?: string | null
  endDate?: string | null
}

/**
 * Merge optional start/end edits, snap weekends when `scheduleBusinessDaysOnly`,
 * clamp end ≥ start, and when both ends are set derive `durationDays` from the span.
 */
export function normalizeTaskManualDates(
  doc: ProjectFile,
  task: Task,
  updates: TaskManualDateUpdates,
): Pick<Task, 'startDate' | 'endDate' | 'durationDays'> {
  const businessOnly = doc.project.scheduleBusinessDaysOnly === true

  let startDate =
    updates.startDate !== undefined ? updates.startDate : task.startDate
  let endDate = updates.endDate !== undefined ? updates.endDate : task.endDate

  if (startDate === '') startDate = null
  if (endDate === '') endDate = null

  let sd = parseIsoDateOnly(startDate)
  let ed = parseIsoDateOnly(endDate)

  if (updates.startDate !== undefined && startDate !== null && !sd) {
    startDate = task.startDate
    sd = parseIsoDateOnly(startDate)
  }
  if (updates.endDate !== undefined && endDate !== null && !ed) {
    endDate = task.endDate
    ed = parseIsoDateOnly(endDate)
  }

  if (businessOnly) {
    if (sd && isWeekendDate(sd)) {
      sd = snapToNextBusinessDay(sd)
      startDate = formatIsoDate(sd)
    }
    if (ed && isWeekendDate(ed)) {
      ed = snapToNextBusinessDay(ed)
      endDate = formatIsoDate(ed)
    }
  }

  if (sd && ed && sd > ed) {
    ed = sd
    endDate = formatIsoDate(ed)
  }

  let durationDays = task.durationDays
  if (sd && ed) {
    durationDays = durationDaysFromStartEnd(sd, ed, businessOnly)
  }

  return { startDate, endDate, durationDays }
}
