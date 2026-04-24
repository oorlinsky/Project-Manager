import type { ProjectFile, Task, TaskStatus, TasksTableColumnKey, Dependency } from './schema'
import { TASKS_TABLE_COLUMN_KEYS } from './schema'
import type { ScheduleResult } from './schedule'

export type TasksTableExportColumnKey = TasksTableColumnKey | 'bucket'

function formatDeps(deps: Dependency[]): string {
  return deps.map((d) => `${d.predecessorType}:${d.predecessorId}`).join(', ')
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Plain text for the Notes column: newest note only, or full history (chronological) for export. */
export function formatTaskNotesForExport(task: Task, mode: 'latest' | 'all'): string {
  const notes = task.notes ?? []
  if (notes.length === 0) return ''
  if (mode === 'latest') {
    const sorted = [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return sorted[0]?.body ?? ''
  }
  return [...notes]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((n) => `${n.createdAt}\n${n.body}`)
    .join('\n\n')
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
    case 'notes':
      return 'Notes'
    case 'risk':
      return 'Risk note'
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
    case 'risk':
      return task.atRisk ? (task.riskNote?.trim() ?? '') : ''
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
    case 'notes':
      return formatTaskNotesForExport(task, 'latest')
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

export function buildTasksTableExportRows(
  doc: ProjectFile,
  ownerFilterKey: string,
  shownStatuses: TaskStatus[] = [],
): TasksTableExportRow[] {
  const statusSet =
    shownStatuses.length > 0 ? new Set<TaskStatus>(shownStatuses) : null
  const rows: TasksTableExportRow[] = []
  for (const b of doc.buckets) {
    let inBucket = doc.tasks.filter((t) => t.bucketId === b.id)
    if (ownerFilterKey === '__unassigned__') {
      inBucket = inBucket.filter((t) => t.ownerId == null)
    } else if (ownerFilterKey !== '') {
      inBucket = inBucket.filter((t) => t.ownerId === ownerFilterKey)
    }
    if (statusSet) {
      inBucket = inBucket.filter((t) => statusSet.has(t.status))
    }
    if ((ownerFilterKey !== '' || statusSet) && inBucket.length === 0) continue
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
  exportNotesMode: 'latest' | 'all' = 'latest',
  shownStatuses: TaskStatus[] = [],
): string {
  const cols = orderedExportColumns(selectedColumns)
  if (!cols.length) return ''

  const header = cols.map((c) => escapeCsvCell(exportColumnHeader(c)))
  const lines = [header.join(',')]

  for (const row of buildTasksTableExportRows(doc, ownerFilterKey, shownStatuses)) {
    const cells: string[] = []
    for (const c of cols) {
      if (row.kind === 'bucket') {
        if (c === 'bucket') cells.push(escapeCsvCell(row.bucket.name))
        else if (c === 'title') cells.push(escapeCsvCell(`— ${row.bucket.name}`))
        else cells.push('')
      } else {
        if (c === 'bucket') cells.push(escapeCsvCell(row.bucketName))
        else if (c === 'notes')
          cells.push(escapeCsvCell(formatTaskNotesForExport(row.task, exportNotesMode)))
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
