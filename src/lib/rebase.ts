import { addDays, parseISO, format } from 'date-fns'
import type { ProjectFile } from './schema'
import type { ScheduleResult } from './schedule'

const ISO = (d: Date) => format(d, 'yyyy-MM-dd')

/** Shift all anchor dates and any explicit task calendar hints by delta days */
export function shiftProjectByDelta(doc: ProjectFile, deltaDays: number): ProjectFile {
  const shift = (s: string | null | undefined): string | null | undefined => {
    if (s == null || s === '') return s
    return ISO(addDays(parseISO(s), deltaDays))
  }
  const buckets = doc.buckets.map((b) => ({
    ...b,
    anchorDate: shift(b.anchorDate) ?? null,
  }))
  const tasks = doc.tasks.map((t) => ({
    ...t,
    startDate: shift(t.startDate) ?? null,
    endDate: shift(t.endDate) ?? null,
  }))
  const project = {
    ...doc.project,
    targetDate: shift(doc.project.targetDate) ?? null,
    updatedAt: new Date().toISOString(),
  }
  return { ...doc, project, buckets, tasks }
}

/**
 * Shift all calendar hints so computed finish moves toward target (single linear shift).
 * Recompute schedule in the store after applying.
 */
export function alignFinishToTarget(
  doc: ProjectFile,
  schedule: ScheduleResult,
): { ok: true; doc: ProjectFile } | { ok: false; error: string } {
  if (!doc.project.targetDate) {
    return { ok: false, error: 'Set a project target date first.' }
  }
  const finish = parseISO(schedule.projectFinish)
  const target = parseISO(doc.project.targetDate)
  if (finish <= target) {
    return { ok: true, doc }
  }
  const deltaDays = Math.ceil((target.getTime() - finish.getTime()) / 86400000)
  return { ok: true, doc: shiftProjectByDelta(doc, deltaDays) }
}
