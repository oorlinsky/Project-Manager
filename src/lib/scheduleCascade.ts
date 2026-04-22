import { parseISO, startOfDay } from 'date-fns'
import type { ProjectFile } from './schema'
import { durationDaysFromStartEnd } from './calendarBusiness'
import { computeSchedule } from './schedule'

/**
 * Tasks that should have stored dates refreshed when `anchorTaskId`'s timing changes:
 * transitive closure following (1) task→task dependencies and (2) bucket-milestone dependencies
 * from the anchor's bucket (any task in the affected set can pull in consumers of its bucket).
 */
export function collectDownstreamTaskIds(doc: ProjectFile, anchorTaskId: string): Set<string> {
  const ids = new Set<string>()
  const queue: string[] = [anchorTaskId]

  while (queue.length) {
    const u = queue.shift()!
    if (ids.has(u)) continue
    ids.add(u)
    const uTask = doc.tasks.find((t) => t.id === u)
    if (!uTask) continue
    const bucketB = uTask.bucketId

    for (const v of doc.tasks) {
      if (ids.has(v.id)) continue
      for (const dep of v.dependencies) {
        if (dep.predecessorType === 'task' && dep.predecessorId === u) {
          queue.push(v.id)
          break
        }
        if (dep.predecessorType === 'bucket' && dep.predecessorId === bucketB) {
          queue.push(v.id)
          break
        }
      }
    }
  }
  return ids
}

/**
 * After a task's manual dates (or anything that shifts CPM) change, copy scheduled ES/EF into
 * `startDate` / `endDate` / `durationDays` for downstream tasks so the table and Gantt stay aligned.
 * Does not overwrite the anchor task.
 */
export function applyScheduleCascadeToSuccessors(doc: ProjectFile, anchorTaskId: string): void {
  const sch = computeSchedule(doc)
  if (sch.hasCycle) return

  const downstream = collectDownstreamTaskIds(doc, anchorTaskId)
  const businessOnly = doc.project.scheduleBusinessDaysOnly === true

  for (const id of downstream) {
    if (id === anchorTaskId) continue
    const t = doc.tasks.find((x) => x.id === id)
    const sc = sch.tasks.get(id)
    if (!t || !sc) continue
    t.startDate = sc.es
    t.endDate = sc.ef
    t.durationDays = durationDaysFromStartEnd(
      startOfDay(parseISO(sc.es)),
      startOfDay(parseISO(sc.ef)),
      businessOnly,
    )
  }
}
