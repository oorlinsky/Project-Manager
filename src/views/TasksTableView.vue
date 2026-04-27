<script setup lang="ts">
/**
 * Keyboard: focus the grid, ArrowUp/Down change row, ArrowLeft/Right change column (ID + task fields).
 * Rows form a tree: each bucket is a parent, tasks under it are children (see displayRows).
 */
import { computed, ref, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useProjectStore } from '@/stores/project'
import {
  TASKS_TABLE_COLUMN_KEYS,
  type TaskStatus,
  type Dependency,
  type Bucket,
  type Task,
  type TasksTableColumnKey,
} from '@/lib/schema'
import TaskDescriptionCell from '@/components/TaskDescriptionCell.vue'
import TaskDescriptionEditDialog from '@/components/TaskDescriptionEditDialog.vue'
import TaskNotesModal from '@/components/TaskNotesModal.vue'
import TaskBlockedNotesModal from '@/components/TaskBlockedNotesModal.vue'
import TaskRiskModal from '@/components/TaskRiskModal.vue'
import { createId } from '@/lib/ids'
import { isDescriptionHtmlEffectivelyEmpty } from '@/lib/descriptionHtml'
import { normalizeTaskManualDates } from '@/lib/taskManualDates'
import { formatTaskDependencies, parseTaskDependenciesFromRaw } from '@/lib/taskDependencies'
import { applyScheduleCascadeToSuccessors } from '@/lib/scheduleCascade'
import {
  buildTasksTableCsv,
  defaultExportColumnSelection,
  exportColumnHeader,
  orderedExportColumns,
  formatTaskNotesForExport,
  type TasksTableExportColumnKey,
} from '@/lib/exportTasksCsv'
import { buildTasksTableHtmlDocument } from '@/lib/exportTasksHtml'
import { downloadBlob } from '@/lib/persistence'

const store = useProjectStore()

const EXPORT_COL_CHOICES: TasksTableExportColumnKey[] = [
  'bucket',
  ...TASKS_TABLE_COLUMN_KEYS,
]

const exportSelectedCols = ref<Set<TasksTableExportColumnKey>>(defaultExportColumnSelection())
const exportNotesMode = ref<'latest' | 'all'>('latest')

function isExportColSelected(c: TasksTableExportColumnKey): boolean {
  return exportSelectedCols.value.has(c)
}

function toggleExportCol(c: TasksTableExportColumnKey, ev: Event) {
  const checked = (ev.target as HTMLInputElement).checked
  const next = new Set(exportSelectedCols.value)
  if (checked) next.add(c)
  else next.delete(c)
  exportSelectedCols.value = next
}

function selectAllExportCols() {
  exportSelectedCols.value = defaultExportColumnSelection()
}

function clearExportCols() {
  exportSelectedCols.value = new Set()
}

function sanitizeProjectFilename(name: string): string {
  return (name || 'project').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project'
}

function downloadTableCsv() {
  const doc = store.doc
  if (!doc) return
  const cols = exportSelectedCols.value
  if (orderedExportColumns(cols).length === 0) {
    window.alert('Choose at least one column to export.')
    return
  }
  const csv = buildTasksTableCsv(
    doc,
    store.schedule,
    cols,
    ownerFilterKey.value,
    exportNotesMode.value,
    shownStatuses.value,
  )
  const stamp = new Date().toISOString().slice(0, 10)
  downloadBlob(`${sanitizeProjectFilename(doc.project.name)}-tasks-${stamp}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8' }))
}

function downloadTableHtml() {
  const doc = store.doc
  if (!doc) return
  const cols = exportSelectedCols.value
  if (orderedExportColumns(cols).length === 0) {
    window.alert('Choose at least one column to export.')
    return
  }
  const html = buildTasksTableHtmlDocument(
    doc,
    store.schedule,
    cols,
    ownerFilterKey.value,
    exportNotesMode.value,
    shownStatuses.value,
  )
  const stamp = new Date().toISOString().slice(0, 10)
  downloadBlob(
    `${sanitizeProjectFilename(doc.project.name)}-tasks-${stamp}.html`,
    new Blob([html], { type: 'text/html;charset=utf-8' }),
  )
}

const descDialogOpen = ref(false)
const descDialogTaskId = ref<string | null>(null)
const descDialogTitle = ref('')
const descDialogHtml = ref('')

function openDescriptionDialog(taskId: string, title: string, html: string) {
  descDialogTaskId.value = taskId
  descDialogTitle.value = title
  descDialogHtml.value = html
  descDialogOpen.value = true
}

function onDescriptionDialogSave(html: string) {
  const id = descDialogTaskId.value
  if (!id) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === id)
    if (t) t.description = html
  })
}

const notesDialogOpen = ref(false)
const notesDialogTaskId = ref<string | null>(null)
const notesDialogTitle = ref('')

function openNotesDialog(task: Task) {
  notesDialogTaskId.value = task.id
  notesDialogTitle.value = task.title || task.id
  notesDialogOpen.value = true
}

const blockedModalOpen = ref(false)
const blockedModalTaskId = ref('')
const blockedModalTitle = ref('')
const blockedModalMode = ref<'transition' | 'manage'>('transition')
const blockedModalCompletionPercent = ref<number | null>(null)

function openBlockedTransition(taskId: string, title: string, completionPercent: number | null) {
  blockedModalTaskId.value = taskId
  blockedModalTitle.value = title
  blockedModalMode.value = 'transition'
  blockedModalCompletionPercent.value = completionPercent
  blockedModalOpen.value = true
}

function openBlockedManage(task: Task) {
  blockedModalTaskId.value = task.id
  blockedModalTitle.value = task.title || task.id
  blockedModalMode.value = 'manage'
  blockedModalCompletionPercent.value = null
  blockedModalOpen.value = true
}

watch(blockedModalOpen, (open) => {
  if (!open) {
    blockedModalCompletionPercent.value = null
    blockedModalTaskId.value = ''
    blockedModalTitle.value = ''
  }
})

const riskModalOpen = ref(false)
const riskModalTaskId = ref('')
const riskModalTitle = ref('')

watch(riskModalOpen, (open) => {
  if (!open) {
    riskModalTaskId.value = ''
    riskModalTitle.value = ''
  }
})

function onRiskCheckbox(task: Task, e: Event) {
  const el = e.target as HTMLInputElement
  if (el.checked) {
    el.checked = false
    riskModalTaskId.value = task.id
    riskModalTitle.value = task.title || task.id
    riskModalOpen.value = true
  } else {
    store.patch((d) => {
      const t = d.tasks.find((x) => x.id === task.id)
      if (t) {
        t.atRisk = false
        t.riskNote = ''
      }
    })
  }
}

function openRiskEdit(task: Task) {
  riskModalTaskId.value = task.id
  riskModalTitle.value = task.title || task.id
  riskModalOpen.value = true
}

function onTaskStatusSelect(task: Task, e: Event) {
  const el = e.target as HTMLSelectElement
  const newStatus = el.value as TaskStatus
  if (newStatus === task.status) return
  if (newStatus === 'blocked') {
    el.value = task.status
    openBlockedTransition(task.id, task.title || task.id, null)
    return
  }
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === task.id)
    if (!t) return
    t.status = newStatus
  })
}

function latestNotePreview(task: Task): string {
  return formatTaskNotesForExport(task, 'latest').trim()
}

const noteQuickDraft = ref<Record<string, string>>({})

function noteQuickValue(taskId: string): string {
  return noteQuickDraft.value[taskId] ?? ''
}

function setNoteQuick(taskId: string, v: string) {
  noteQuickDraft.value = { ...noteQuickDraft.value, [taskId]: v }
}

function commitQuickNote(taskId: string) {
  const text = (noteQuickDraft.value[taskId] ?? '').trim()
  if (!text) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (!t) return
    if (!t.notes) t.notes = []
    t.notes.push({
      id: createId('note'),
      createdAt: new Date().toISOString(),
      body: text,
    })
  })
  const next = { ...noteQuickDraft.value }
  delete next[taskId]
  noteQuickDraft.value = next
}

const ALL_COLS = TASKS_TABLE_COLUMN_KEYS
type AllCol = TasksTableColumnKey

type DisplayRow =
  | { kind: 'bucket'; bucket: Bucket }
  | { kind: 'task'; task: Task; isLastInBucket: boolean }

/** `''` = all owners; `__unassigned__` = no owner; otherwise a `people[].id`. */
const ownerFilterKey = ref('')

/**
 * Statuses to show in the table (subset). Empty = all statuses. Persisted on `doc.ui.tasksTableShownStatuses`.
 */
const shownStatuses = ref<TaskStatus[]>([])

const TABLE_STATUS_FILTERS: TaskStatus[] = [
  'new',
  'in-progress',
  'done',
  'blocked',
  'on-hold',
]

const syncingTableFiltersFromDoc = ref(false)

function normalizeShownStatusesFromDoc(raw: unknown): TaskStatus[] {
  if (!Array.isArray(raw)) return []
  const allowed = new Set(TABLE_STATUS_FILTERS)
  const out: TaskStatus[] = []
  for (const x of raw) {
    if (typeof x === 'string' && allowed.has(x as TaskStatus)) out.push(x as TaskStatus)
  }
  return TABLE_STATUS_FILTERS.filter((s) => out.includes(s))
}

function applyTableFiltersFromDoc() {
  const d = store.doc
  if (!d) {
    ownerFilterKey.value = ''
    shownStatuses.value = []
    return
  }
  syncingTableFiltersFromDoc.value = true
  ownerFilterKey.value = d.ui.tasksTableOwnerFilterKey ?? ''
  shownStatuses.value = normalizeShownStatusesFromDoc(d.ui.tasksTableShownStatuses)
  nextTick(() => {
    syncingTableFiltersFromDoc.value = false
  })
}

watch(
  () => store.doc?.project.id ?? null,
  () => {
    applyTableFiltersFromDoc()
  },
  { immediate: true },
)

watch(
  [ownerFilterKey, shownStatuses],
  () => {
    if (syncingTableFiltersFromDoc.value) return
    if (!store.doc) return
    store.patch((doc) => {
      doc.ui.tasksTableOwnerFilterKey = ownerFilterKey.value
      doc.ui.tasksTableShownStatuses = [...shownStatuses.value]
    })
  },
  { deep: true },
)

function isStatusShown(s: TaskStatus): boolean {
  const sel = shownStatuses.value
  if (sel.length === 0) return true
  return sel.includes(s)
}

function toggleStatusFilter(s: TaskStatus, checked: boolean) {
  let sel = [...shownStatuses.value]
  if (sel.length === 0) {
    sel = [...TABLE_STATUS_FILTERS]
  }
  if (checked) {
    if (!sel.includes(s)) sel.push(s)
  } else {
    sel = sel.filter((x) => x !== s)
  }
  if (sel.length === 0 || sel.length === TABLE_STATUS_FILTERS.length) {
    shownStatuses.value = []
  } else {
    shownStatuses.value = TABLE_STATUS_FILTERS.filter((x) => sel.includes(x))
  }
}

function showAllStatuses() {
  shownStatuses.value = []
}

const displayRows = computed<DisplayRow[]>(() => {
  const doc = store.doc
  if (!doc) return []
  const ownerKey = ownerFilterKey.value
  const statusSet =
    shownStatuses.value.length > 0 ? new Set<TaskStatus>(shownStatuses.value) : null
  const rows: DisplayRow[] = []
  for (const b of doc.buckets) {
    let inBucket = doc.tasks.filter((t) => t.bucketId === b.id)
    if (ownerKey === '__unassigned__') {
      inBucket = inBucket.filter((t) => t.ownerId == null)
    } else if (ownerKey !== '') {
      inBucket = inBucket.filter((t) => t.ownerId === ownerKey)
    }
    if (statusSet) {
      inBucket = inBucket.filter((t) => statusSet.has(t.status))
    }
    if ((ownerKey !== '' || statusSet) && inBucket.length === 0) continue
    rows.push({ kind: 'bucket', bucket: b })
    for (let i = 0; i < inBucket.length; i++) {
      const t = inBucket[i]!
      rows.push({
        kind: 'task',
        task: t,
        isLastInBucket: i === inBucket.length - 1,
      })
    }
  }
  return rows
})

const people = computed(() => store.doc?.people ?? [])
const schedule = computed(() => store.schedule)

/** Same RYG logic as the app header; shown on the Tasks view for quick status. */
const tasksTableHealth = computed(() => {
  if (!store.doc) return null
  if (!store.schedule) return null
  return store.health ?? 'green'
})

const hiddenColumnSet = computed(
  () =>
    new Set<TasksTableColumnKey>(store.doc?.ui?.tasksTableHiddenColumns ?? []),
)

const visibleCols = computed(() => ALL_COLS.filter((c) => !hiddenColumnSet.value.has(c)))

const focusRow = ref(0)
const focusCol = ref(0)

watch(
  displayRows,
  (rows) => {
    if (focusRow.value >= rows.length) focusRow.value = Math.max(0, rows.length - 1)
  },
  { deep: true },
)

watch(visibleCols, (cols) => {
  if (focusCol.value >= cols.length) focusCol.value = Math.max(0, cols.length - 1)
})

function colLabel(c: AllCol): string {
  if (c === 'id') return 'ID'
  switch (c) {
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
      return 'Start date'
    case 'ef':
      return 'End date'
    case 'dependencies':
      return 'Deps'
    case 'description':
      return 'Description'
    case 'notes':
      return 'Notes'
    case 'risk':
      return 'At risk'
  }
}

function formatDeps(deps: Dependency[]): string {
  return formatTaskDependencies(deps)
}

/** In-progress text while the deps cell is focused (avoids :value resets wiping typing). */
const depDraft = ref<Record<string, string>>({})

function depInputValue(taskId: string, deps: Dependency[]): string {
  const d = depDraft.value[taskId]
  return d !== undefined ? d : formatDeps(deps)
}

function onDepFieldFocus(taskId: string, deps: Dependency[]) {
  depDraft.value = { ...depDraft.value, [taskId]: formatDeps(deps) }
}

function onDepFieldInput(taskId: string, raw: string) {
  depDraft.value = { ...depDraft.value, [taskId]: raw }
}

function commitDepsField(taskId: string) {
  const raw = depDraft.value[taskId]
  if (raw === undefined) return
  parseDeps(taskId, raw)
  const next = { ...depDraft.value }
  delete next[taskId]
  depDraft.value = next
}

function parseDeps(taskId: string, raw: string) {
  const deps = parseTaskDependenciesFromRaw(taskId, raw)
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (t) t.dependencies = deps
  })
}

function effective(taskId: string): { es: string; ef: string } | null {
  const s = schedule.value?.tasks.get(taskId)
  if (!s) return null
  return { es: s.es, ef: s.ef }
}

function dateFieldTitle(taskId: string): string {
  const sch = effective(taskId)
  const sched = sch ? `${sch.es} → ${sch.ef}` : '—'
  const d = store.doc
  const snap =
    d?.project.scheduleBusinessDaysOnly === true
      ? 'Weekends move to the next weekday. '
      : ''
  return `CPM schedule: ${sched}. ${snap}With both start and end set, duration (Days) is computed from this range.`
}

function commitTaskManualDate(taskId: string, field: 'start' | 'end', raw: string) {
  const v = raw.trim() === '' ? null : raw.trim()
  store.patch((d) => {
    const task = d.tasks.find((x) => x.id === taskId)
    if (!task) return
    const updates = field === 'start' ? { startDate: v } : { endDate: v }
    const next = normalizeTaskManualDates(d, task, updates)
    task.startDate = next.startDate
    task.endDate = next.endDate
    task.durationDays = next.durationDays
    applyScheduleCascadeToSuccessors(d, taskId)
  })
}

function lastTaskInBucket(bucketId: string): Task | null {
  const d = store.doc
  if (!d) return null
  let last: Task | null = null
  for (const t of d.tasks) {
    if (t.bucketId === bucketId) last = t
  }
  return last
}

/** Open row menu anchored to the trigger (teleported so it is not clipped by the scroll container). */
const menuState = ref<{ row: number; top: number; left: number } | null>(null)
const menuPanelRef = ref<HTMLElement | null>(null)

const menuPanelStyle = computed(() => {
  const m = menuState.value
  if (!m) return {}
  return {
    position: 'fixed' as const,
    top: `${m.top}px`,
    left: `${m.left}px`,
    minWidth: '14rem',
    zIndex: 9999,
  }
})

const menuTargetRow = computed(() => {
  const r = menuState.value?.row
  if (r == null) return null
  return displayRows.value[r] ?? null
})

function closeMenu() {
  menuState.value = null
}

function onDocMouseDown(e: MouseEvent) {
  if (!menuState.value) return
  const el = e.target as Node
  if (menuPanelRef.value?.contains(el)) return
  if ((e.target as HTMLElement).closest('[data-menu-trigger]')) return
  closeMenu()
}

onMounted(() => document.addEventListener('mousedown', onDocMouseDown, true))
onUnmounted(() => document.removeEventListener('mousedown', onDocMouseDown, true))

function toggleRowMenu(r: number, e: MouseEvent) {
  const btn = e.currentTarget as HTMLElement
  if (menuState.value?.row === r) {
    closeMenu()
    return
  }
  const rect = btn.getBoundingClientRect()
  const panelW = 224
  const left = Math.min(Math.max(8, rect.right - panelW), window.innerWidth - panelW - 8)
  menuState.value = {
    row: r,
    top: rect.bottom + 4,
    left,
  }
}

function menuAddTask() {
  const r = menuState.value?.row
  if (r == null) return
  addTaskAfterRow(r)
  closeMenu()
}

function menuAddSiblingBucketBelow() {
  const r = menuState.value?.row
  if (r == null) return
  const row = displayRows.value[r]
  if (!row || row.kind !== 'bucket') return
  store.insertBucketNear({ type: 'after', anchorBucketId: row.bucket.id })
  closeMenu()
}

function menuRemoveRow() {
  const r = menuState.value?.row
  if (r == null) return
  const row = displayRows.value[r]
  if (!row) {
    closeMenu()
    return
  }
  if (row.kind === 'bucket') {
    const d = store.doc
    if (!d) return
    if (d.buckets.length <= 1) {
      window.alert('You need at least one bucket. Create another bucket before deleting this one.')
      closeMenu()
      return
    }
    if (
      !window.confirm(
        `Delete bucket “${row.bucket.name}” and all tasks inside it? Dependencies pointing to them will be cleared.`,
      )
    ) {
      return
    }
    store.removeBucketAndTasks(row.bucket.id)
  } else {
    if (!window.confirm(`Delete task “${row.task.title || row.task.id}”?`)) return
    store.removeTask(row.task.id)
  }
  closeMenu()
}

function columnIsVisible(c: TasksTableColumnKey): boolean {
  return !hiddenColumnSet.value.has(c)
}

function toggleTasksTableColumn(c: TasksTableColumnKey, visible: boolean) {
  store.patch((doc) => {
    const hidden = new Set(doc.ui.tasksTableHiddenColumns)
    if (visible) {
      hidden.delete(c)
    } else {
      const trial = new Set(hidden)
      trial.add(c)
      const nShown = TASKS_TABLE_COLUMN_KEYS.filter((k) => !trial.has(k)).length
      if (nShown < 1) return
      hidden.add(c)
    }
    doc.ui.tasksTableHiddenColumns = TASKS_TABLE_COLUMN_KEYS.filter((k) => hidden.has(k))
  })
}

function onKeyDown(e: KeyboardEvent) {
  const rowCount = displayRows.value.length
  const colCount = visibleCols.value.length
  if (!rowCount) return

  if (e.key === 'Escape') {
    if (menuState.value) {
      e.preventDefault()
      closeMenu()
    }
    return
  }

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault()
    if (e.key === 'ArrowUp') focusRow.value = Math.max(0, focusRow.value - 1)
    if (e.key === 'ArrowDown') focusRow.value = Math.min(rowCount - 1, focusRow.value + 1)
    if (e.key === 'ArrowLeft') focusCol.value = Math.max(0, focusCol.value - 1)
    if (e.key === 'ArrowRight') focusCol.value = Math.min(colCount - 1, focusCol.value + 1)
    queueFocus()
  }
}

const tableWrap = ref<HTMLElement | null>(null)

function queueFocus() {
  requestAnimationFrame(() => {
    const sel = `[data-row="${focusRow.value}"][data-col="${focusCol.value}"]`
    const el = tableWrap.value?.querySelector(sel) as HTMLElement | null
    el?.focus()
  })
}

const statuses: TaskStatus[] = ['new', 'in-progress', 'done', 'blocked', 'on-hold']

/** Status choices when completion drops below 100% after having been 100%. */
const STATUSES_BELOW_FULL_COMPLETION: TaskStatus[] = ['new', 'in-progress', 'blocked', 'on-hold']

function clampCompletionPercent(raw: string): number {
  const v = Math.round(Number(raw))
  if (!Number.isFinite(v)) return 0
  return Math.min(100, Math.max(0, v))
}

function promptStatusAfterDroppingFromFullCompletion(): TaskStatus | null {
  const lines = STATUSES_BELOW_FULL_COMPLETION.map((s, i) => `${i + 1}. ${s}`).join('\n')
  const raw = window.prompt(
    `Completion is below 100%. Which status should this task use?\n\n${lines}\n\nEnter a number (1–${STATUSES_BELOW_FULL_COMPLETION.length}) or the status text.`,
  )
  if (raw == null) return null
  const t = raw.trim()
  const n = parseInt(t, 10)
  if (t === String(n) && n >= 1 && n <= STATUSES_BELOW_FULL_COMPLETION.length) {
    return STATUSES_BELOW_FULL_COMPLETION[n - 1]!
  }
  if (STATUSES_BELOW_FULL_COMPLETION.includes(t as TaskStatus)) return t as TaskStatus
  window.alert('Unrecognized choice.')
  return null
}

function onTaskCompletionChange(taskId: string, e: Event) {
  const el = e.target as HTMLInputElement
  const newPct = clampCompletionPercent(el.value)
  const doc = store.doc
  if (!doc) return
  const task = doc.tasks.find((x) => x.id === taskId)
  if (!task) return
  const oldPct = task.completionPercent

  if (newPct === 100 && oldPct < 100) {
    store.patch((d) => {
      const t = d.tasks.find((x) => x.id === taskId)
      if (!t) return
      t.completionPercent = newPct
      t.status = 'done'
    })
    return
  }

  if (oldPct === 100 && newPct < 100) {
    const next = promptStatusAfterDroppingFromFullCompletion()
    if (next == null) {
      el.value = String(oldPct)
      return
    }
    if (next === 'blocked') {
      openBlockedTransition(taskId, task.title || taskId, newPct)
      return
    }
    store.patch((d) => {
      const t = d.tasks.find((x) => x.id === taskId)
      if (!t) return
      t.completionPercent = newPct
      t.status = next
    })
    return
  }

  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (t) t.completionPercent = newPct
  })
}

function onFocusIn(e: FocusEvent) {
  const t = e.target as HTMLElement
  const r = t.dataset.row
  const c = t.dataset.col
  if (r != null && c != null) {
    focusRow.value = Number(r)
    focusCol.value = Number(c)
  }
}

/** Append a task in this bucket (end of bucket) or insert after this task. */
function addTaskAfterRow(r: number) {
  const row = displayRows.value[r]
  if (!row) return
  if (row.kind === 'bucket') {
    const last = lastTaskInBucket(row.bucket.id)
    if (last) store.insertTaskNear({ type: 'after_task', taskId: last.id })
    else store.insertTaskNear({ type: 'bucket_last', bucketId: row.bucket.id })
  } else {
    store.insertTaskNear({ type: 'after_task', taskId: row.task.id })
  }
}

function rowCellClass(row: DisplayRow, ci: number): string {
  const base = 'px-2 py-1 align-top'
  let cls = base
  if (row.kind === 'task' && ci === 0) cls += ' pl-3'

  // With `border-separate`, borders on `<tr>` are unreliable — paint accents on cells.
  if (row.kind === 'bucket') {
    if (ci === 0) cls += ' border-l-[3px] border-l-indigo-400'
    return cls
  }
  if (row.kind !== 'task') return cls

  const t = row.task
  if (t.status === 'blocked') {
    if (ci === 0) cls += ' border-l-[3px] border-l-red-500'
    return cls
  }
  if (t.atRisk) {
    return cls
  }
  if (t.status === 'done') {
    if (ci === 0) cls += ' border-l-[3px] border-l-emerald-500'
    return cls
  }
  return cls
}

</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
    <div class="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <h2 class="text-xl font-semibold">Tasks</h2>
        <span
          v-if="tasksTableHealth"
          class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium uppercase tracking-wide"
          :class="{
            'bg-emerald-100 text-health-green': tasksTableHealth === 'green',
            'bg-amber-100 text-health-yellow': tasksTableHealth === 'yellow',
            'bg-red-100 text-health-red': tasksTableHealth === 'red',
          }"
        >
          {{ tasksTableHealth }}
        </span>
        <span v-if="store.schedule?.hasCycle" class="text-xs font-medium text-health-red">Cycle</span>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <label
          v-if="store.doc"
          class="flex items-center gap-2 text-sm text-slate-600"
        >
          <span class="shrink-0 font-medium text-slate-500">Owner</span>
          <select
            v-model="ownerFilterKey"
            class="min-w-[10rem] max-w-[14rem] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            aria-label="Filter tasks by owner"
          >
            <option value="">All owners</option>
            <option value="__unassigned__">Unassigned</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </label>
        <div
          v-if="store.doc"
          class="flex max-w-full flex-col gap-1.5 rounded-lg border border-slate-200/90 bg-slate-50/80 px-2.5 py-2 text-sm text-slate-600 sm:max-w-none"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="shrink-0 font-medium text-slate-500">Statuses to show</span>
            <button
              type="button"
              class="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              @click="showAllStatuses"
            >
              All
            </button>
          </div>
          <div class="flex flex-wrap gap-x-3 gap-y-1.5" role="group" aria-label="Filter by task status">
            <label
              v-for="s in TABLE_STATUS_FILTERS"
              :key="'stf-' + s"
              class="inline-flex cursor-pointer items-center gap-1.5 capitalize text-slate-700"
            >
              <input
                type="checkbox"
                class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                :checked="isStatusShown(s)"
                @change="toggleStatusFilter(s, ($event.target as HTMLInputElement).checked)"
              />
              <span>{{ s.replace(/-/g, ' ') }}</span>
            </label>
          </div>
        </div>
        <details v-if="store.doc" class="relative z-50 text-sm" @click.stop>
        <summary
          class="cursor-pointer list-none rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 shadow-sm hover:bg-slate-50 [&::-webkit-details-marker]:hidden"
        >
          Export table
        </summary>
        <div
          class="absolute right-0 z-50 mt-1 w-[min(22rem,calc(100vw-2rem))] max-h-[min(70vh,28rem)] overflow-y-auto rounded-xl border border-slate-200/90 bg-white py-2 text-slate-800 shadow-lg ring-1 ring-slate-900/5"
          @mousedown.stop
        >
          <p class="border-b border-slate-100 px-3 pb-2 text-xs font-medium text-slate-500">
            Pick columns for both exports. CSV is plain text; HTML is a simple black-bordered table
            (bucket titles + tasks), title “{name} plan”, summary workdays + projected delivery. Current
            owner filter and selected statuses apply.
          </p>
          <div class="flex flex-wrap gap-2 border-b border-slate-100 px-3 py-2">
            <button
              type="button"
              class="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              @click="selectAllExportCols"
            >
              Select all
            </button>
            <button
              type="button"
              class="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              @click="clearExportCols"
            >
              Clear
            </button>
          </div>
          <label
            v-for="c in EXPORT_COL_CHOICES"
            :key="'ex-' + c"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-slate-50"
          >
            <input
              type="checkbox"
              class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
              :checked="isExportColSelected(c)"
              @change="toggleExportCol(c, $event)"
            />
            <span>{{ exportColumnHeader(c) }}</span>
          </label>
          <div
            v-if="isExportColSelected('notes')"
            class="border-t border-slate-100 px-3 py-2 text-xs text-slate-600"
          >
            <p class="mb-1.5 font-medium text-slate-500">Notes in export</p>
            <label class="flex cursor-pointer items-center gap-2 py-0.5 hover:bg-slate-50 rounded px-0.5 -mx-0.5">
              <input
                v-model="exportNotesMode"
                type="radio"
                value="latest"
                class="border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
              />
              <span>Latest note only</span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 py-0.5 hover:bg-slate-50 rounded px-0.5 -mx-0.5">
              <input
                v-model="exportNotesMode"
                type="radio"
                value="all"
                class="border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
              />
              <span>All notes (multiline in one cell)</span>
            </label>
          </div>
          <div class="border-t border-slate-100 px-3 pt-2 flex flex-col gap-2">
            <button
              type="button"
              class="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
              :disabled="orderedExportColumns(exportSelectedCols).length === 0"
              @click="downloadTableCsv"
            >
              Download CSV
            </button>
            <button
              type="button"
              class="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
              :disabled="orderedExportColumns(exportSelectedCols).length === 0"
              @click="downloadTableHtml"
            >
              Download HTML
            </button>
          </div>
        </div>
      </details>
        <details v-if="store.doc" class="relative z-50 text-sm" @click.stop>
        <summary
          class="cursor-pointer list-none rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 shadow-sm hover:bg-slate-50 [&::-webkit-details-marker]:hidden"
        >
          Columns
        </summary>
        <div
          class="absolute right-0 z-50 mt-1 min-w-[13rem] rounded-xl border border-slate-200/90 bg-white py-2 text-slate-800 shadow-lg ring-1 ring-slate-900/5"
          @mousedown.stop
        >
          <p class="border-b border-slate-100 px-3 pb-2 text-xs font-medium text-slate-500">
            Shown in table (saved in project file)
          </p>
          <label
            v-for="c in ALL_COLS"
            :key="c"
            class="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-slate-50"
          >
            <input
              type="checkbox"
              class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
              :checked="columnIsVisible(c)"
              @change="
                toggleTasksTableColumn(c, ($event.target as HTMLInputElement).checked)
              "
            />
            <span>{{ colLabel(c) }}</span>
          </label>
        </div>
      </details>
      </div>
    </div>
    <p
      v-if="store.doc && (ownerFilterKey || shownStatuses.length > 0) && displayRows.length === 0"
      class="mb-2 shrink-0 text-sm text-slate-500"
    >
      No tasks match the current owner or status selection.
    </p>
    <p v-if="!store.doc" class="shrink-0 text-muted">Open or create a project first.</p>
    <div
      v-else
      class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm shadow-slate-900/5 ring-offset-2 focus-within:outline-none"
    >
      <div
        ref="tableWrap"
        class="tasks-table-scroll relative min-h-0 min-w-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50"
        tabindex="0"
        role="treegrid"
        :aria-rowcount="displayRows.length"
        :aria-colcount="visibleCols.length + 1"
        @keydown="onKeyDown"
        @focusin="onFocusIn"
        @scroll="closeMenu"
      >
      <table class="w-max min-w-full border-separate border-spacing-0 text-sm text-slate-800">
        <thead class="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th
              v-for="c in visibleCols"
              :key="c"
              class="sticky top-0 z-10 border-b border-slate-200/80 bg-slate-50 px-3 py-3 shadow-sm"
            >
              {{ colLabel(c) }}
            </th>
            <th
              class="sticky top-0 z-10 w-12 border-b border-slate-200/80 bg-slate-50 px-1 py-3 text-center text-slate-400 shadow-sm normal-case"
            >
              <span class="sr-only">Row actions</span>
              <span class="text-lg leading-none text-slate-400" aria-hidden="true">⋯</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, r) in displayRows"
            :key="row.kind === 'bucket' ? `b-${row.bucket.id}` : `t-${row.task.id}`"
            class="border-b border-slate-100 transition-colors"
            :class="[
              row.kind === 'bucket'
                ? 'bg-gradient-to-r from-indigo-50 via-violet-50/80 to-fuchsia-50/40'
                : row.kind === 'task' && row.task.status === 'blocked'
                  ? 'bg-red-50/85 hover:bg-red-50'
                  : row.kind === 'task' && row.task.atRisk
                    ? 'bg-red-50/25 outline outline-2 outline-offset-[-2px] outline-red-500 hover:bg-red-50/40'
                    : row.kind === 'task' && row.task.status === 'done'
                      ? 'bg-emerald-100 hover:bg-emerald-100/95'
                      : 'bg-slate-50/40 hover:bg-slate-50/90',
              r === focusRow ? 'ring-1 ring-inset ring-indigo-300/60 bg-indigo-50/20' : '',
              r === focusRow && row.kind === 'task' && row.task.status === 'blocked'
                ? '!bg-red-50/95 ring-red-300/50'
                : '',
              r === focusRow && row.kind === 'task' && row.task.atRisk && row.task.status !== 'blocked'
                ? '!bg-red-50/50 ring-red-400/40'
                : '',
              r === focusRow && row.kind === 'task' && row.task.status === 'done' && !row.task.atRisk
                ? '!bg-emerald-200/90 ring-emerald-400/45'
                : '',
            ]"
            :aria-level="row.kind === 'bucket' ? 1 : 2"
          >
            <td
              v-for="(c, ci) in visibleCols"
              :key="String(c)"
              :class="rowCellClass(row, ci)"
            >
              <template v-if="row.kind === 'bucket'">
                <template v-if="c === 'id'">
                  <div class="flex items-start gap-2">
                    <span
                      class="mt-0.5 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-indigo-500"
                      aria-hidden="true"
                      title="Bucket"
                      >Bucket</span
                    >
                    <span
                      :data-row="r"
                      :data-col="ci"
                      tabindex="0"
                      class="block min-w-0 flex-1 font-mono text-[11px] text-indigo-700/80 select-all outline-none focus:ring-2 focus:ring-indigo-400/40 rounded-md px-1.5 py-0.5 bg-white/60"
                      >{{ row.bucket.id }}</span
                    >
                  </div>
                </template>
                <template v-else-if="c === 'title'">
                  <input
                    :data-row="r"
                    :data-col="ci"
                    class="w-full min-w-[8rem] rounded-lg border border-indigo-200/70 bg-white/90 px-2.5 py-1.5 text-sm font-semibold text-slate-900 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
                    :value="row.bucket.name"
                    @input="
                      (e) =>
                        store.patch((d) => {
                          const b = d.buckets.find((x) => x.id === row.bucket.id)
                          if (b) b.name = (e.target as HTMLInputElement).value
                        })
                    "
                  />
                </template>
                <template v-else>
                  <span class="text-slate-400">—</span>
                </template>
              </template>

              <template v-else>
                <template v-if="c === 'id'">
                  <div class="flex items-start gap-1.5">
                    <span
                      class="w-5 shrink-0 select-none pt-0.5 text-center font-mono text-xs leading-none text-slate-400"
                      aria-hidden="true"
                      >{{ row.isLastInBucket ? '└' : '├' }}</span
                    >
                    <span
                      :data-row="r"
                      :data-col="ci"
                      tabindex="0"
                      class="block min-w-0 flex-1 font-mono text-[11px] text-slate-600 select-all outline-none focus:ring-2 focus:ring-indigo-400/40 rounded-md px-1.5 py-0.5 bg-white"
                      >{{ row.task.id }}</span
                    >
                  </div>
                </template>
                <template v-else-if="c === 'title'">
                  <input
                    :data-row="r"
                    :data-col="ci"
                    class="w-full min-w-[8rem] rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-sm text-slate-900 shadow-sm focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
                    :class="{
                      'text-health-red font-medium':
                        store.delayContributorIds.has(row.task.id) &&
                        isDescriptionHtmlEffectivelyEmpty(row.task.description),
                    }"
                    :value="row.task.title"
                    @input="
                      (e) =>
                        store.patch((d) => {
                          const t = d.tasks.find((x) => x.id === row.task.id)
                          if (t) t.title = (e.target as HTMLInputElement).value
                        })
                    "
                  />
                </template>
                <template v-else-if="c === 'ownerId'">
                  <select
                    :data-row="r"
                    :data-col="ci"
                    class="w-full max-w-[8rem] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                    :value="row.task.ownerId ?? ''"
                    @change="
                      (e) =>
                        store.patch((d) => {
                          const t = d.tasks.find((x) => x.id === row.task.id)
                          if (t) {
                            const v = (e.target as HTMLSelectElement).value
                            t.ownerId = v === '' ? null : v
                          }
                        })
                    "
                  >
                    <option value="">—</option>
                    <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
                  </select>
                </template>
                <template v-else-if="c === 'status'">
                  <div class="flex min-w-[9rem] max-w-[14rem] flex-col gap-1">
                    <select
                      :data-row="r"
                      :data-col="ci"
                      class="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                      :class="
                        row.task.status === 'blocked'
                          ? 'border-red-300/80 bg-red-50/50 text-red-950'
                          : ''
                      "
                      :value="row.task.status"
                      @change="onTaskStatusSelect(row.task, $event)"
                    >
                      <option v-for="s in statuses" :key="s" :value="s">{{ s }}</option>
                    </select>
                    <button
                      v-if="row.task.status === 'blocked'"
                      type="button"
                      class="self-start rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                      @click.stop="openBlockedManage(row.task)"
                    >
                      Block history…
                    </button>
                  </div>
                </template>
                <template v-else-if="c === 'completionPercent'">
                  <input
                    :data-row="r"
                    :data-col="ci"
                    type="number"
                    min="0"
                    max="100"
                    class="w-[4.5rem] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm tabular-nums shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                    :value="row.task.completionPercent"
                    @change="onTaskCompletionChange(row.task.id, $event)"
                  />
                </template>
                <template v-else-if="c === 'durationDays'">
                  <input
                    :data-row="r"
                    :data-col="ci"
                    type="number"
                    min="1"
                    class="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                    :value="row.task.durationDays ?? ''"
                    @input="
                      (e) =>
                        store.patch((d) => {
                          const t = d.tasks.find((x) => x.id === row.task.id)
                          if (!t) return
                          const v = Number((e.target as HTMLInputElement).value)
                          t.durationDays = Number.isFinite(v) && v > 0 ? v : null
                        })
                    "
                  />
                </template>
                <template v-else-if="c === 'es' || c === 'ef'">
                  <div class="flex min-w-[10.5rem] flex-col gap-0.5">
                    <input
                      type="date"
                      :data-row="r"
                      :data-col="ci"
                      class="w-full rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs tabular-nums text-slate-800 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                      :value="c === 'es' ? (row.task.startDate ?? '') : (row.task.endDate ?? '')"
                      :title="dateFieldTitle(row.task.id)"
                      @change="
                        commitTaskManualDate(
                          row.task.id,
                          c === 'es' ? 'start' : 'end',
                          ($event.target as HTMLInputElement).value,
                        )
                      "
                    />
                    <span class="px-0.5 text-[10px] leading-tight text-slate-400 tabular-nums">
                      CPM: {{ effective(row.task.id)?.[c] ?? '—' }}
                    </span>
                  </div>
                </template>
                <template v-else-if="c === 'dependencies'">
                  <input
                    :data-row="r"
                    :data-col="ci"
                    class="w-full min-w-[10rem] rounded-lg border border-slate-200 bg-slate-50/90 px-2 py-1.5 text-xs font-mono text-slate-700 shadow-sm focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                    :value="depInputValue(row.task.id, row.task.dependencies)"
                    placeholder="task:a, task:b, bucket:c (comma = AND)"
                    title="Multiple predecessors: comma-separated list (FS + 1 day). The schedule uses whichever predecessor finishes last — later end dates drive the dependent task start. Bare id = task. Saves on blur."
                    @focus="onDepFieldFocus(row.task.id, row.task.dependencies)"
                    @input="onDepFieldInput(row.task.id, ($event.target as HTMLInputElement).value)"
                    @blur="commitDepsField(row.task.id)"
                  />
                </template>
                <template v-else-if="c === 'description'">
                  <TaskDescriptionCell
                    :html="row.task.description"
                    :data-row="r"
                    :data-col="ci"
                    :warn="
                      store.delayContributorIds.has(row.task.id) &&
                      isDescriptionHtmlEffectivelyEmpty(row.task.description)
                    "
                    @edit="
                      openDescriptionDialog(
                        row.task.id,
                        row.task.title || row.task.id,
                        row.task.description,
                      )
                    "
                  />
                </template>
                <template v-else-if="c === 'notes'">
                  <div class="flex min-w-[11rem] max-w-[22rem] flex-col gap-1.5">
                    <p
                      v-if="latestNotePreview(row.task)"
                      class="line-clamp-2 text-xs text-slate-700"
                      :title="latestNotePreview(row.task)"
                    >
                      {{ latestNotePreview(row.task) }}
                    </p>
                    <p v-else class="text-xs text-slate-400">No notes yet</p>
                    <div class="flex flex-wrap items-center gap-1">
                      <input
                        :data-row="r"
                        :data-col="ci"
                        type="text"
                        class="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
                        :value="noteQuickValue(row.task.id)"
                        placeholder="Add note…"
                        @input="setNoteQuick(row.task.id, ($event.target as HTMLInputElement).value)"
                        @keydown.enter.prevent="commitQuickNote(row.task.id)"
                      />
                      <button
                        type="button"
                        class="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                        @click="openNotesDialog(row.task)"
                      >
                        Edit notes
                      </button>
                    </div>
                  </div>
                </template>
                <template v-else-if="c === 'risk'">
                  <div class="flex min-w-[6rem] flex-col gap-1">
                    <label class="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        class="rounded border-slate-300 text-red-600 focus:ring-red-500/30"
                        :checked="row.task.atRisk"
                        @change="onRiskCheckbox(row.task, $event)"
                      />
                      <span>At risk</span>
                    </label>
                    <button
                      v-if="row.task.atRisk"
                      type="button"
                      class="self-start rounded px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                      @click.stop="openRiskEdit(row.task)"
                    >
                      Edit note…
                    </button>
                  </div>
                </template>
              </template>
            </td>
            <td class="w-12 px-1 py-2 align-top text-center">
              <button
                type="button"
                data-menu-trigger
                class="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-xl font-bold leading-none text-slate-500 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
                :aria-expanded="menuState?.row === r"
                aria-haspopup="true"
                aria-label="Row actions"
                title="Row actions"
                @click.stop="toggleRowMenu(r, $event)"
              >
                …
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      </div>
    </div>
    <Teleport to="body">
      <div
        v-if="menuState"
        ref="menuPanelRef"
        role="menu"
        aria-label="Row actions"
        class="rounded-xl border border-slate-200/90 bg-white py-1 text-left text-sm text-slate-700 shadow-xl shadow-slate-900/15 ring-1 ring-slate-900/5"
        :style="menuPanelStyle"
        @mousedown.stop
      >
        <button
          v-if="menuTargetRow?.kind === 'bucket'"
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left hover:bg-indigo-50 hover:text-indigo-900"
          @click="menuAddTask"
        >
          Add task to this bucket
        </button>
        <button
          v-if="menuTargetRow?.kind === 'bucket'"
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left hover:bg-indigo-50 hover:text-indigo-900"
          @click="menuAddSiblingBucketBelow"
        >
          Add sibling bucket below
        </button>
        <button
          v-if="menuTargetRow?.kind === 'task'"
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left hover:bg-indigo-50 hover:text-indigo-900"
          @click="menuAddTask"
        >
          Add task after this one
        </button>
        <div class="my-1 border-t border-slate-100" role="separator" />
        <button
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left text-red-700 hover:bg-red-50"
          @click="menuRemoveRow"
        >
          <template v-if="menuTargetRow?.kind === 'bucket'">Delete bucket and tasks…</template>
          <template v-else>Delete task…</template>
        </button>
      </div>
    </Teleport>
    <TaskDescriptionEditDialog
      v-model:open="descDialogOpen"
      :task-id="descDialogTaskId ?? ''"
      :task-title="descDialogTitle"
      :html="descDialogHtml"
      @save="onDescriptionDialogSave"
    />
    <TaskNotesModal
      v-model:open="notesDialogOpen"
      :task-id="notesDialogTaskId ?? ''"
      :task-title="notesDialogTitle"
    />
    <TaskBlockedNotesModal
      v-model:open="blockedModalOpen"
      :task-id="blockedModalTaskId"
      :task-title="blockedModalTitle"
      :mode="blockedModalMode"
      :also-set-completion-percent="blockedModalCompletionPercent"
    />
    <TaskRiskModal
      v-model:open="riskModalOpen"
      :task-id="riskModalTaskId"
      :task-title="riskModalTitle"
    />
  </div>
</template>
