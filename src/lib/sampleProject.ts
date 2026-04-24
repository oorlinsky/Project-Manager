import { createId } from './ids'
import type { ProjectFile } from './schema'

export function createEmptyProject(name = 'New project'): ProjectFile {
  const now = new Date().toISOString()
  const pid = createId('proj')
  const b1 = createId('bucket')
  const p1 = createId('person')
  const t1 = createId('task')
  return {
    schemaVersion: 1,
    project: {
      id: pid,
      name,
      createdAt: now,
      updatedAt: now,
      targetDate: null,
      scheduleBusinessDaysOnly: false,
    },
    people: [{ id: p1, name: 'Me' }],
    buckets: [{ id: b1, name: 'Phase 1', anchorDate: null }],
    tasks: [
      {
        id: t1,
        title: 'First task',
        description: '',
        bucketId: b1,
        ownerId: p1,
        status: 'new',
        blockedNotes: [],
        completionPercent: 0,
        durationDays: 3,
        startDate: null,
        endDate: null,
        dependencies: [],
        notes: [],
        atRisk: false,
        riskNote: '',
      },
    ],
    ui: {
      tasksTableHiddenColumns: [],
      tasksTableOwnerFilterKey: '',
      tasksTableShownStatuses: [],
    },
  }
}
