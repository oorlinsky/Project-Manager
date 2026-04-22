import type { ProjectFile } from './schema'
import type { ScheduleResult } from './schedule'
import type { HealthColor } from './health'

/** Structured payload for optional LLM narrative */
export function buildProjectSnapshot(
  doc: ProjectFile,
  schedule: ScheduleResult,
  health: HealthColor,
) {
  const tasks = doc.tasks.map((t) => {
    const s = schedule.tasks.get(t.id)
    return {
      id: t.id,
      title: t.title,
      description: t.description,
      bucketId: t.bucketId,
      ownerId: t.ownerId,
      status: t.status,
      blockedNote: t.blockedNote,
      completionPercent: t.completionPercent,
      durationDays: t.durationDays,
      dependencies: t.dependencies,
      effectiveStart: s?.es,
      effectiveEnd: s?.ef,
      slackDays: s?.slackDays,
      onCriticalPath: s?.onCriticalPath,
    }
  })
  return {
    projectName: doc.project.name,
    targetDate: doc.project.targetDate,
    computedFinish: schedule.projectFinish,
    behindTarget:
      doc.project.targetDate != null && schedule.projectFinish > doc.project.targetDate,
    health,
    hasCycle: schedule.hasCycle,
    cycleNodes: schedule.cycleNodes,
    tasks,
    blockedCount: doc.tasks.filter((x) => x.status === 'blocked').length,
  }
}
