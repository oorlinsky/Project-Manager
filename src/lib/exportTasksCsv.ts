import type { ProjectFile, Task, TasksTableColumnKey, Dependency } from './schema'
import { TASKS_TABLE_COLUMN_KEYS } from './schema'
import type { ScheduleResult } from './schedule'

export type TasksTableExportColumnKey = TasksTableColumnKey | 'bucket'

function formatDeps(deps: Dependency[]): string {
  return deps.map((d) => `${d.predecessorType}:${d.predecessorId}`).join(', ')
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function ownerName(doc: ProjectFile, ownerId: string | null): string {
  if (!ownerId) return ''
  return doc.people.find((p) => p.id === ownerId)?.name ?? ownerId
}

export function exportColumnHeader(key: TasksTableExportColumnKey): string {
  if (key === 'bucket') return 'Bucket'
  switch (key) {
    case 'id':
      return 'ID'
    case 'title':
      return 'Title'
    case 'ownerId':
      return 'Owner'
    case 'status':
      return 'Status'
    case 'completionPercent':
      return 'Complete %'
    case 'durationDays':
      return 'Days'
    case 'es':
      return 'Start (CPM)'
    case 'ef':
      return 'End (CPM)'
    case 'dependencies':
      return 'Dependencies'
    case 'description':
      return 'Description'
  }
}

/**
 * Plain-text value for a task column. For CSV, `description` is stripped; use `descriptionMode: 'raw'`
 * only when you will handle HTML separately (e.g. static export).
 */
export function taskExportValue(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  task: Task,
  col: TasksTableColumnKey,
  descriptionMode: 'strip' | 'raw' = 'strip',
): string {
  switch (col) {
    case 'id':
      return task.id
    case 'title':
      return task.title
    case 'ownerId':
      return ownerName(doc, task.ownerId)
    case 'status':
      return task.status
    case 'completionPercent':
      return String(task.completionPercent)
    case 'durationDays':
      return task.durationDays == null ? '' : String(task.durationDays)
    case 'es':
      return sch && !sch.hasCycle ? (sch.tasks.get(task.id)?.es ?? '') : ''
    case 'ef':
      return sch && !sch.hasCycle ? (sch.tasks.get(task.id)?.ef ?? '') : ''
    case 'dependencies':
      return formatDeps(task.dependencies)
    case 'description':
      return descriptionMode === 'strip'
        ? stripHtml(task.description ?? '')
        : (task.description ?? '')
    default:
      return ''
  }
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function orderedExportColumns(selected: Set<TasksTableExportColumnKey>): TasksTableExportColumnKey[] {
  const out: TasksTableExportColumnKey[] = []
  if (selected.has('bucket')) out.push('bucket')
  for (const c of TASKS_TABLE_COLUMN_KEYS) {
    if (selected.has(c)) out.push(c)
  }
  return out
}

export type TasksTableExportRow =
  | { kind: 'bucket'; bucket: { id: string; name: string } }
  | { kind: 'task'; task: Task; bucketName: string }

export function buildTasksTableExportRows(doc: ProjectFile, ownerFilterKey: string): TasksTableExportRow[] {
  const rows: TasksTableExportRow[] = []
  for (const b of doc.buckets) {
    let inBucket = doc.tasks.filter((t) => t.bucketId === b.id)
    if (ownerFilterKey === '__unassigned__') {
      inBucket = inBucket.filter((t) => t.ownerId == null)
    } else if (ownerFilterKey !== '') {
      inBucket = inBucket.filter((t) => t.ownerId === ownerFilterKey)
    }
    if (ownerFilterKey !== '' && inBucket.length === 0) continue
    rows.push({ kind: 'bucket', bucket: { id: b.id, name: b.name } })
    for (const t of inBucket) {
      rows.push({ kind: 'task', task: t, bucketName: b.name })
    }
  }
  return rows
}

/**
 * CSV for the tasks table (same row shape as the UI: bucket headers + tasks), UTF-8 with BOM for Excel.
 */
export function buildTasksTableCsv(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  selectedColumns: Set<TasksTableExportColumnKey>,
  ownerFilterKey: string,
): string {
  const cols = orderedExportColumns(selectedColumns)
  if (!cols.length) return ''

  const header = cols.map((c) => escapeCsvCell(exportColumnHeader(c)))
  const lines = [header.join(',')]

  for (const row of buildTasksTableExportRows(doc, ownerFilterKey)) {
    const cells: string[] = []
    for (const c of cols) {
      if (row.kind === 'bucket') {
        if (c === 'bucket') cells.push(escapeCsvCell(row.bucket.name))
        else if (c === 'title') cells.push(escapeCsvCell(`— ${row.bucket.name}`))
        else cells.push('')
      } else {
        if (c === 'bucket') cells.push(escapeCsvCell(row.bucketName))
        else cells.push(escapeCsvCell(taskExportValue(doc, sch, row.task, c, 'strip')))
      }
    }
    lines.push(cells.join(','))
  }

  const body = lines.join('\r\n')
  return '\uFEFF' + body
}

export function defaultExportColumnSelection(): Set<TasksTableExportColumnKey> {
  return new Set<TasksTableExportColumnKey>(['bucket', ...TASKS_TABLE_COLUMN_KEYS])
}
