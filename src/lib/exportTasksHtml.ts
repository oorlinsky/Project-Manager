import type { ProjectFile, Task, TaskStatus, TasksTableColumnKey } from './schema'
import type { ScheduleResult } from './schedule'
import { computeHealth, type HealthColor } from './health'
import { taskWorkdaysForSummary } from './projectWorkComplete'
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
  if (col === 'risk') {
    const r = taskExportValue(doc, sch, task, 'risk', 'strip')
    return r === '' ? '—' : escapeHtml(r)
  }
  if (col === 'status' && task.status === 'done') {
    return '<span class="status-done-mark" title="Done">✓</span>'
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
h1 { font-size: 1.25rem; font-weight: 700; margin: 0; color: #000; }
.report-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem 1.25rem;
  margin-bottom: 0.75rem;
}
.report-kpis {
  font-size: 13px;
  color: #333;
  line-height: 1.35;
}
.report-kpis .sep { margin: 0 0.35rem; color: #666; }
.overall-completion {
  margin: 0 0 1rem;
  max-width: 28rem;
}
.overall-completion .overall-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 13px;
  margin-bottom: 0.35rem;
}
.overall-completion .overall-pct {
  font-weight: 700;
  tabular-nums;
}
.overall-completion .overall-pct--green {
  color: hsl(142 76% 36%);
}
.overall-completion .overall-pct--yellow {
  color: hsl(38 92% 50%);
}
.overall-completion .overall-pct--red {
  color: hsl(0 72% 51%);
}
.overall-completion .overall-bar-outer {
  height: 10px;
  border-radius: 999px;
  background: #e5e7eb;
  overflow: hidden;
  border: 1px solid #d1d5db;
}
.overall-completion .overall-bar-fill {
  height: 100%;
  border-radius: 999px;
  min-width: 0;
}
.overall-completion .overall-bar-fill--green {
  background: linear-gradient(90deg, #22c55e, #16a34a);
}
.overall-completion .overall-bar-fill--yellow {
  background: linear-gradient(90deg, #f59e0b, #d97706);
}
.overall-completion .overall-bar-fill--red {
  background: linear-gradient(90deg, #ef4444, #b91c1c);
}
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
table.plan tr.task-done td {
  background-color: #d1fae5;
}
table.plan .status-done-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 999px;
  background: #16a34a;
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
}
table.plan .desc { font-size: 13px; }
table.plan .desc p { margin: 0.25em 0; }
table.plan .desc ul, table.plan .desc ol { margin: 0.25em 0; padding-left: 1.25rem; }
table.plan .desc strong { font-weight: 700; }
table.plan .desc em { font-style: italic; }
table.plan .desc u { text-decoration: underline; }
table.plan .notes-all { font-size: 13px; white-space: normal; }
table.plan tr.task-at-risk td {
  border-color: #dc2626;
  border-width: 2px;
}
`

/**
 * Static HTML: plan title + KPIs + overall completion (workday-weighted: done full days + in-progress by %), table.
 */
export function buildTasksTableHtmlDocument(
  doc: ProjectFile,
  sch: ScheduleResult | null,
  selectedColumns: Set<TasksTableExportColumnKey>,
  ownerFilterKey: string,
  exportNotesMode: 'latest' | 'all' = 'latest',
  shownStatuses: TaskStatus[] = [],
): string {
  const cols = orderedExportColumns(selectedColumns)
  if (!cols.length) return ''

  const businessOnly = doc.project.scheduleBusinessDaysOnly === true
  const exportRows = buildTasksTableExportRows(doc, ownerFilterKey, shownStatuses)
  const exportedTasks = exportRows.filter((r) => r.kind === 'task').map((r) => r.task)

  let totalWorkdays = 0
  let workCompleteEquivalent = 0
  for (const t of exportedTasks) {
    const wd = taskWorkdaysForSummary(sch, t, businessOnly)
    totalWorkdays += wd
    if (t.status === 'done') {
      workCompleteEquivalent += wd
    } else if (t.status === 'in-progress') {
      workCompleteEquivalent += wd * (t.completionPercent / 100)
    }
  }

  const projectedDelivery =
    sch && !sch.hasCycle ? sch.projectFinish : '—'

  const overallPct =
    totalWorkdays > 0
      ? Math.round(Math.min(100, (workCompleteEquivalent / totalWorkdays) * 100))
      : 0

  const healthForBar: HealthColor = sch ? computeHealth(doc, sch) : 'green'

  const headerCells = cols.map((c) => `<th>${escapeHtml(exportColumnHeader(c))}</th>`).join('')
  const body: string[] = []

  for (const row of exportRows) {
    if (row.kind === 'bucket') {
      body.push(
        `<tr class="bucket-title"><td colspan="${cols.length}">${escapeHtml(row.bucket.name)}</td></tr>`,
      )
      continue
    }
    const riskCls = row.task.atRisk ? ' task-at-risk' : ''
    const doneCls = row.task.status === 'done' ? ' task-done' : ''
    const riskTitle = row.task.atRisk
      ? ` title="${escapeHtml((row.task.riskNote ?? '').trim().replace(/\r?\n/g, ' ') || 'At risk')}"`
      : ''
    body.push(
      `<tr class="task${riskCls}${doneCls}"${riskTitle}>${taskRowCells(doc, sch, cols, row.task, row.bucketName, exportNotesMode)}</tr>`,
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
  const HTML_STATUS_ORDER: TaskStatus[] = ['new', 'in-progress', 'done', 'blocked', 'on-hold']
  const statusLabel =
    shownStatuses.length === 0
      ? 'All statuses'
      : HTML_STATUS_ORDER.filter((s) => shownStatuses.includes(s))
          .map((s) => s.replace(/-/g, ' '))
          .join(', ')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <style>${BASIC_CSS}</style>
</head>
<body>
  <div class="report-title-row">
    <h1>${escapeHtml(pageTitle)}</h1>
    <div class="report-kpis">
      <strong>Total workdays:</strong> ${totalWorkdays}
      <span class="sep">·</span>
      <strong>Projected delivery:</strong> ${escapeHtml(projectedDelivery)}
    </div>
  </div>
  <div class="overall-completion">
    <div class="overall-row">
      <span><strong>Overall work complete</strong></span>
      <span class="overall-pct overall-pct--${healthForBar}">${overallPct}%</span>
    </div>
    <div class="overall-bar-outer">
      <div class="overall-bar-fill overall-bar-fill--${healthForBar}" style="width: ${overallPct}%"></div>
    </div>
  </div>
  <p class="meta">Exported ${escapeHtml(stamp)} · Owner: ${escapeHtml(ownerLabel)} · Status: ${escapeHtml(statusLabel)}</p>
  <table class="plan" border="1">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>
      ${body.join('\n')}
    </tbody>
  </table>
</body>
</html>`
}
