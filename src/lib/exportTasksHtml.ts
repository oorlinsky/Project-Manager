import type { ProjectFile, Task, TasksTableColumnKey } from './schema'
import type { ScheduleResult } from './schedule'
import { parseISO, startOfDay } from 'date-fns'
import {
  durationDaysFromStartEnd,
  parseIsoDateOnly,
} from './calendarBusiness'
import {
  buildTasksTableExportRows,
  exportColumnHeader,
  formatTaskNotesForExport,
  orderedExportColumns,
  taskExportValue,
  type TasksTableExportColumnKey,
} from './exportTasksCsv'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function sanitizeRichHtml(html: string): string {
  let h = html ?? ''
  h = h.replace(/<\/(?:script|style|iframe)\b[^>]*>/gi, '')
  h = h.replace(/<(?:script|style|iframe)\b[\s\S]*?>[\s\S]*?<\/(?:script|style|iframe)>/gi, '')
  h = h.replace(/<(?:script|style|iframe)\b[^>]*\/?>/gi, '')
  h = h.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  h = h.replace(/\shref\s*=\s*(?:"[^"]*javascript:[^"]*"|'[^']*javascript:[^']*'|javascript:[^\s>]+)/gi, '')
  return h
}

/** Workdays for one task (aligned with schedule: duration, stored dates, or CPM span). */
function taskWorkdaysForSummary(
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

function taskCellHtml(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  task: Task,
  col: TasksTableColumnKey,
  notesExportMode: 'latest' | 'all',
): string {
  if (col === 'description') {
    const raw = taskExportValue(doc, sch, task, col, 'raw')
    const safe = sanitizeRichHtml(raw)
    if (!safe.trim()) return '—'
    return `<div class="desc">${safe}</div>`
  }
  if (col === 'notes') {
    const text = formatTaskNotesForExport(task, notesExportMode)
    if (!text.trim()) return '—'
    if (notesExportMode === 'all') {
      return `<div class="notes-all">${escapeHtml(text).replace(/\n/g, '<br />')}</div>`
    }
    return escapeHtml(text)
  }
  const t = taskExportValue(doc, sch, task, col, 'strip')
  return t === '' ? '—' : escapeHtml(t)
}

function taskRowCells(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  cols: TasksTableExportColumnKey[],
  task: Task,
  bucketName: string,
  notesExportMode: 'latest' | 'all',
): string {
  return cols
    .map((c) => {
      if (c === 'bucket') {
        return `<td>${escapeHtml(bucketName)}</td>`
      }
      return `<td>${taskCellHtml(doc, sch, task, c, notesExportMode)}</td>`
    })
    .join('')
}

const BASIC_CSS = `
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 1rem 1.25rem 2rem;
  font-family: Arial, Helvetica, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  color: #000;
  background: #fff;
}
h1 { font-size: 1.25rem; font-weight: 700; margin: 0 0 1rem; color: #000; }
.summary {
  margin-top: 1.25rem;
  padding: 0.75rem 0;
  border-top: 2px solid #000;
  font-size: 14px;
}
.summary p { margin: 0.35rem 0; }
.meta { font-size: 12px; color: #333; margin: 0 0 1rem; }
table.plan { width: 100%; border-collapse: collapse; color: #000; }
table.plan thead th {
  text-align: left;
  font-weight: 700;
  padding: 8px 10px;
  border: 1px solid #000;
  background: #fff;
}
table.plan td {
  padding: 8px 10px;
  border: 1px solid #000;
  vertical-align: top;
}
table.plan tr.bucket-title td {
  font-weight: 700;
  border: none;
  border-bottom: 2px solid #000;
  padding-top: 14px;
  padding-bottom: 6px;
  padding-left: 0;
  padding-right: 0;
}
table.plan tr.bucket-title:first-of-type td { padding-top: 0; }
table.plan tr.task td { font-weight: 400; }
table.plan .desc { font-size: 13px; }
table.plan .desc p { margin: 0.25em 0; }
table.plan .desc ul, table.plan .desc ol { margin: 0.25em 0; padding-left: 1.25rem; }
table.plan .desc strong { font-weight: 700; }
table.plan .desc em { font-style: italic; }
table.plan .desc u { text-decoration: underline; }
table.plan .notes-all { font-size: 13px; white-space: normal; }
`

/**
 * Minimal static HTML: `{project name} plan` title, one basic table, bucket blocks, selected columns, summary.
 */
export function buildTasksTableHtmlDocument(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  selectedColumns: Set<TasksTableExportColumnKey>,
  ownerFilterKey: string,
  exportNotesMode: 'latest' | 'all' = 'latest',
): string {
  const cols = orderedExportColumns(selectedColumns)
  if (!cols.length) return ''

  const businessOnly = doc.project.scheduleBusinessDaysOnly === true
  const exportRows = buildTasksTableExportRows(doc, ownerFilterKey)
  const exportedTasks = exportRows.filter((r) => r.kind === 'task').map((r) => r.task)

  let totalWorkdays = 0
  for (const t of exportedTasks) {
    totalWorkdays += taskWorkdaysForSummary(sch, t, businessOnly)
  }

  const projectedDelivery =
    sch && !sch.hasCycle ? sch.projectFinish : '—'

  const headerCells = cols.map((c) => `<th>${escapeHtml(exportColumnHeader(c))}</th>`).join('')
  const body: string[] = []

  for (const row of exportRows) {
    if (row.kind === 'bucket') {
      body.push(
        `<tr class="bucket-title"><td colspan="${cols.length}">${escapeHtml(row.bucket.name)}</td></tr>`,
      )
      continue
    }
    body.push(
      `<tr class="task">${taskRowCells(doc, sch, cols, row.task, row.bucketName, exportNotesMode)}</tr>`,
    )
  }

  const pageTitle = `${doc.project.name || 'Project'} plan`
  const stamp = new Date().toISOString()
  const ownerLabel =
    ownerFilterKey === ''
      ? 'All owners'
      : ownerFilterKey === '__unassigned__'
        ? 'Unassigned'
        : doc.people.find((p) => p.id === ownerFilterKey)?.name ?? ownerFilterKey

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <style>${BASIC_CSS}</style>
</head>
<body>
  <h1>${escapeHtml(pageTitle)}</h1>
  <p class="meta">Exported ${escapeHtml(stamp)} · Filter: ${escapeHtml(ownerLabel)}</p>
  <table class="plan" border="1">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>
      ${body.join('\n')}
    </tbody>
  </table>
  <div class="summary">
    <p><strong>Total workdays (sum of task durations in this export):</strong> ${totalWorkdays}</p>
    <p><strong>Projected delivery date:</strong> ${escapeHtml(projectedDelivery)}</p>
  </div>
</body>
</html>`
}
