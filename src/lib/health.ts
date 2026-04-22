import { parseISO } from 'date-fns'
import type { ProjectFile } from './schema'
import type { ScheduleResult } from './schedule'

export type HealthColor = 'green' | 'yellow' | 'red'

export function computeHealth(doc: ProjectFile, schedule: ScheduleResult): HealthColor {
  const behind =
    doc.project.targetDate != null &&
    parseISO(schedule.projectFinish) > parseISO(doc.project.targetDate)
  const anyBlocked = doc.tasks.some((t) => t.status === 'blocked')
  if (behind && anyBlocked) return 'red'
  if (behind && !anyBlocked) return 'yellow'
  if (!behind && anyBlocked) return 'yellow'
  return 'green'
}

export function healthSummary(
  doc: ProjectFile,
  schedule: ScheduleResult,
  health: HealthColor,
): string {
  const lines = [
    `Health: ${health.toUpperCase()}`,
    `Project finish (computed): ${schedule.projectFinish}`,
    doc.project.targetDate ? `Target: ${doc.project.targetDate}` : 'Target: (none)',
    `Blocked tasks: ${doc.tasks.filter((t) => t.status === 'blocked').length}`,
  ]
  return lines.join('\n')
}
