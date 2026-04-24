import type { ProjectFile, Task } from './schema'
import type { ScheduleResult } from './schedule'
import { parseISO, startOfDay } from 'date-fns'
import { durationDaysFromStartEnd, parseIsoDateOnly } from './calendarBusiness'

/** Workdays for one task (aligned with schedule: duration, stored dates, or CPM span). */
export function taskWorkdaysForSummary(
  sch: ScheduleResult | null,
  task: Task,
  businessOnly: boolean,
): number {
  if (task.durationDays != null && task.durationDays > 0) return task.durationDays
  const sd = parseIsoDateOnly(task.startDate)
  const ed = parseIsoDateOnly(task.endDate)
  if (sd && ed) {
    return durationDaysFromStartEnd(sd, ed, businessOnly)
  }
  if (sch && !sch.hasCycle) {
    const sc = sch.tasks.get(task.id)
    if (sc?.es && sc?.ef) {
      return durationDaysFromStartEnd(
        startOfDay(parseISO(sc.es)),
        startOfDay(parseISO(sc.ef)),
        businessOnly,
      )
    }
  }
  return 1
}

/**
 * Workday-weighted completion for all tasks: full days for `done`, plus
 * `in-progress` days × completion %; denominator is total workdays.
 */
export function overallWorkCompletePercent(
  doc: ProjectFile,
  sch: ScheduleResult | null,
): number {
  const businessOnly = doc.project.scheduleBusinessDaysOnly === true
  let totalWorkdays = 0
  let workCompleteEquivalent = 0
  for (const t of doc.tasks) {
    const wd = taskWorkdaysForSummary(sch, t, businessOnly)
    totalWorkdays += wd
    if (t.status === 'done') {
      workCompleteEquivalent += wd
    } else if (t.status === 'in-progress') {
      workCompleteEquivalent += wd * (t.completionPercent / 100)
    }
  }
  if (totalWorkdays <= 0) return 0
  return Math.round(Math.min(100, (workCompleteEquivalent / totalWorkdays) * 100))
}
