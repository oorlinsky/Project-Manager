<script setup lang="ts">
import { computed, nextTick, ref, watch, useId } from 'vue'
import { differenceInCalendarDays, parseISO, format, addDays, startOfDay } from 'date-fns'
import { useProjectStore } from '@/stores/project'
import type { ProjectFile } from '@/lib/schema'
import type { ScheduleResult } from '@/lib/schedule'
import { isWeekendDate } from '@/lib/calendarBusiness'
import { downloadGanttAsPng } from '@/lib/exportGanttPng'
import BoardTaskEditDialog from '@/components/BoardTaskEditDialog.vue'

const store = useProjectStore()

const taskEditOpen = ref(false)
const taskEditTaskId = ref('')

function openTaskEditFromGantt(taskId: string) {
  taskEditTaskId.value = taskId
  taskEditOpen.value = true
}

watch(taskEditOpen, (open) => {
  if (!open) taskEditTaskId.value = ''
})
const ganttExportRoot = ref<HTMLElement | null>(null)
const ganttExportBusy = ref(false)
const markerId = useId().replace(/:/g, '')

const ROW_H = 36
/** Wider timeline so day labels do not overlap (horizontal scroll as needed). */
const PX_PER_DAY = 44
/** Taller than task rows: two-line date labels in the timeline header. */
const TIMELINE_HEADER_H = 48
/** When true, show only the critical path (critical tasks + their buckets). */
const criticalPath = ref(false)
const ganttMode = ref<'buckets-only' | 'all' | 'filtered'>('all')
const selectedBucketIds = ref<Set<string>>(new Set())
const includeTasksWhenFiltered = ref(true)
const expandedBucketIds = ref<Set<string>>(new Set())

watch(
  () => store.doc?.buckets.map((b) => b.id).join(','),
  () => {
    const ids = store.doc?.buckets.map((b) => b.id) ?? []
    expandedBucketIds.value = new Set(ids)
    selectedBucketIds.value = new Set(ids)
  },
  { immediate: true },
)

type Row = {
  key: string
  kind: 'bucket' | 'task'
  bucketId: string
  taskId?: string
  label: string
  depth: number
  atRisk?: boolean
  riskNote?: string
}

function buildRows(doc: ProjectFile, sch: ScheduleResult | null): Row[] {
  const rows: Row[] = []
  const mode = ganttMode.value
  const sel = selectedBucketIds.value
  const incT = includeTasksWhenFiltered.value
  const exp = expandedBucketIds.value
  const critOnly = criticalPath.value

  const taskIsCritical = (taskId: string) =>
    sch != null && !sch.hasCycle && (sch.tasks.get(taskId)?.onCriticalPath ?? false)

  const bucketHasCriticalTask = (bucketId: string) =>
    doc.tasks.some((t) => t.bucketId === bucketId && taskIsCritical(t.id))

  for (const b of doc.buckets) {
    const inFilter = mode !== 'filtered' || sel.has(b.id)
    if (!inFilter) continue
    if (critOnly && !bucketHasCriticalTask(b.id)) continue

    if (mode === 'buckets-only') {
      rows.push({
        key: `b-${b.id}`,
        kind: 'bucket',
        bucketId: b.id,
        label: b.name,
        depth: 0,
      })
      continue
    }

    rows.push({
      key: `bh-${b.id}`,
      kind: 'bucket',
      bucketId: b.id,
      label: b.name,
      depth: 0,
    })

    const wantTasks = mode === 'all' || (mode === 'filtered' && incT)
    if (wantTasks && exp.has(b.id)) {
      for (const t of doc.tasks.filter((x) => x.bucketId === b.id)) {
        if (critOnly && !taskIsCritical(t.id)) continue
        rows.push({
          key: `t-${t.id}`,
          kind: 'task',
          bucketId: b.id,
          taskId: t.id,
          label: t.title,
          depth: 1,
          atRisk: t.atRisk === true,
          riskNote: t.riskNote ?? '',
        })
      }
    }
  }
  return rows
}

const rows = computed(() => {
  const doc = store.doc
  const sch = store.schedule
  if (!doc) return []
  if (!sch || sch.hasCycle) return []
  return buildRows(doc, sch)
})

/** Auto-size outline pane so long labels are fully visible (up to a cap). */
const outlinePaneWidthPx = computed(() => {
  let w = 240
  for (const r of rows.value) {
    const est = 64 + r.depth * 14 + r.label.length * 7.4
    if (est > w) w = est
  }
  return Math.min(560, Math.ceil(w))
})

const completionByTaskId = computed(() => {
  const m = new Map<string, number>()
  for (const t of store.doc?.tasks ?? []) {
    const pct = Number.isFinite(t.completionPercent) ? t.completionPercent : 0
    m.set(t.id, Math.max(0, Math.min(100, pct)))
  }
  return m
})

const timelineStart = computed(() => {
  const doc = store.doc
  const sch = store.schedule
  if (!doc || !sch || sch.hasCycle) return parseISO(format(new Date(), 'yyyy-MM-dd'))
  let min = parseISO(sch.projectFinish)
  for (const [, s] of sch.tasks) {
    const a = parseISO(s.es)
    if (a < min) min = a
  }
  for (const [, r] of sch.bucketRollup) {
    const a = parseISO(r.start)
    if (a < min) min = a
  }
  return addDays(min, -3)
})

const timelineEnd = computed(() => {
  const sch = store.schedule
  const doc = store.doc
  if (!sch || sch.hasCycle || !doc) return addDays(parseISO(format(new Date(), 'yyyy-MM-dd')), 30)
  let max = parseISO(sch.projectFinish)
  if (doc.project.targetDate) {
    const t = parseISO(doc.project.targetDate)
    if (t > max) max = t
  }
  return addDays(max, 7)
})

const timelineDays = computed(() =>
  Math.max(1, differenceInCalendarDays(timelineEnd.value, timelineStart.value) + 1),
)

const timelineWidth = computed(() => timelineDays.value * PX_PER_DAY)

/** Vertical day stripes behind bars (aligned with header columns). */
const timelineGridStyle = computed(() => ({
  backgroundImage: `repeating-linear-gradient(90deg, 
    transparent 0px, 
    transparent ${PX_PER_DAY - 1}px, 
    hsl(220 14% 84% / 0.45) ${PX_PER_DAY - 1}px, 
    hsl(220 14% 84% / 0.45) ${PX_PER_DAY}px)`,
  backgroundSize: `${timelineWidth.value}px 100%`,
}))

/** Bucket bar spans earliest task ES through latest task EF in that bucket (scheduled dates). */
function bucketSpanFromScheduledTasks(
  doc: ProjectFile,
  sch: ScheduleResult,
  bucketId: string,
  criticalOnly = false,
): { es: string; ef: string } | null {
  const inBucket = doc.tasks.filter((t) => {
    if (t.bucketId !== bucketId) return false
    if (criticalOnly && !(sch.tasks.get(t.id)?.onCriticalPath)) return false
    return true
  })
  let minEs: Date | null = null
  let maxEf: Date | null = null
  for (const t of inBucket) {
    const s = sch.tasks.get(t.id)
    if (!s) continue
    const es = startOfDay(parseISO(s.es))
    const ef = startOfDay(parseISO(s.ef))
    if (minEs == null || es < minEs) minEs = es
    if (maxEf == null || ef > maxEf) maxEf = ef
  }
  if (minEs == null || maxEf == null) return null
  return { es: format(minEs, 'yyyy-MM-dd'), ef: format(maxEf, 'yyyy-MM-dd') }
}

/**
 * One or more horizontal bar segments in timeline pixel space.
 * With business-day scheduling, segments skip weekend columns so bars do not paint Sat/Sun.
 */
function barSegmentsForRow(row: Row): { left: number; width: number }[] | null {
  const sch = store.schedule
  const doc = store.doc
  if (!sch || sch.hasCycle || !doc) return null
  const businessOnly = doc.project.scheduleBusinessDaysOnly === true
  const ts = timelineStart.value

  let esStr: string
  let efStr: string
  if (row.kind === 'task' && row.taskId) {
    const s = sch.tasks.get(row.taskId)
    if (!s) return null
    esStr = s.es
    efStr = s.ef
  } else {
    /* Bucket span is drawn as a separate SVG arch, not filled segments. */
    return null
  }

  const es = startOfDay(parseISO(esStr))
  const ef = startOfDay(parseISO(efStr))

  if (!businessOnly) {
    const ls = differenceInCalendarDays(es, ts)
    const dur = differenceInCalendarDays(ef, es) + 1
    return [{ left: ls * PX_PER_DAY, width: Math.max(PX_PER_DAY * 0.65, dur * PX_PER_DAY) }]
  }

  const segs: { left: number; width: number }[] = []
  let d = es
  let runStart: Date | null = null
  let runLen = 0
  const flush = () => {
    if (runStart != null && runLen > 0) {
      const ls = differenceInCalendarDays(runStart, ts)
      segs.push({ left: ls * PX_PER_DAY, width: Math.max(PX_PER_DAY * 0.65, runLen * PX_PER_DAY) })
    }
    runStart = null
    runLen = 0
  }
  while (d <= ef) {
    if (!isWeekendDate(d)) {
      if (runStart == null) runStart = new Date(d)
      runLen++
    } else {
      flush()
    }
    d = addDays(d, 1)
  }
  flush()
  return segs.length ? segs : null
}

/** Calendar pixel span for bucket (dependency anchors); full width from min ES to max EF. */
function bucketBarPixelExtent(row: Row): { left: number; right: number } | null {
  const sch = store.schedule
  const doc = store.doc
  if (!sch || !doc || row.kind !== 'bucket') return null
  const span = bucketSpanFromScheduledTasks(doc, sch, row.bucketId, criticalPath.value)
  if (!span) return null
  const ts = timelineStart.value
  const es = startOfDay(parseISO(span.es))
  const ef = startOfDay(parseISO(span.ef))
  const left = differenceInCalendarDays(es, ts) * PX_PER_DAY
  const right = (differenceInCalendarDays(ef, ts) + 1) * PX_PER_DAY
  return { left, right }
}

/** Left edge of first segment and right edge of last (for dependency lines). */
function rowBarLinkExtents(row: Row): { left: number; right: number } | null {
  if (row.kind === 'bucket') {
    return bucketBarPixelExtent(row)
  }
  const segs = barSegmentsForRow(row)
  if (!segs?.length) return null
  const first = segs[0]!
  const last = segs[segs.length - 1]!
  return { left: first.left, right: last.left + last.width }
}

function isCriticalRow(row: Row): boolean {
  const sch = store.schedule
  if (!sch || !criticalPath.value) return false
  if (row.kind === 'task' && row.taskId) {
    return sch.tasks.get(row.taskId)?.onCriticalPath ?? false
  }
  return false
}

/** Scheduled early finish is after the project target date (calendar day). */
function isTaskPastTarget(row: Row): boolean {
  const doc = store.doc
  const sch = store.schedule
  if (!doc?.project.targetDate || !sch || sch.hasCycle) return false
  if (row.kind !== 'task' || !row.taskId) return false
  const sc = sch.tasks.get(row.taskId)
  if (!sc) return false
  const ef = startOfDay(parseISO(sc.ef))
  const target = startOfDay(parseISO(doc.project.targetDate))
  return ef > target
}

function taskBarIsRed(row: Row): boolean {
  return isCriticalRow(row) || isTaskPastTarget(row)
}

function taskCompletionPercent(row: Row): number {
  if (row.kind !== 'task' || !row.taskId) return 0
  return completionByTaskId.value.get(row.taskId) ?? 0
}

const rowIndexByTaskId = computed(() => {
  const m = new Map<string, number>()
  rows.value.forEach((r, i) => {
    if (r.taskId) m.set(r.taskId, i)
  })
  return m
})

const rowIndexByBucketId = computed(() => {
  const m = new Map<string, number>()
  rows.value.forEach((r, i) => {
    if (r.kind === 'bucket' && !r.taskId) m.set(r.bucketId, i)
  })
  return m
})

type Seg = { x1: number; y1: number; x2: number; y2: number; critical: boolean; curve: number }
const linkSegments = computed<Seg[]>(() => {
  const doc = store.doc
  const sch = store.schedule
  if (!doc || !sch || sch.hasCycle) return []
  const segs: Seg[] = []
  const tw = timelineWidth.value
  const curve = Math.min(96, Math.max(32, PX_PER_DAY * 2.2))

  for (const t of doc.tasks) {
    const ri = rowIndexByTaskId.value.get(t.id)
    if (ri === undefined) continue
    const succRow = rows.value[ri]
    if (!succRow) continue
    const succExt = rowBarLinkExtents(succRow)
    if (!succExt) continue
    const ySucc = ri * ROW_H + ROW_H / 2

    for (const d of t.dependencies) {
      let rj: number | undefined
      if (d.predecessorType === 'task') {
        rj = rowIndexByTaskId.value.get(d.predecessorId)
      } else {
        rj = rowIndexByBucketId.value.get(d.predecessorId)
      }
      if (rj === undefined) continue
      const predRow = rows.value[rj]
      if (!predRow) continue
      const predExt = rowBarLinkExtents(predRow)
      if (!predExt) continue
      const x1 = predExt.right
      const y1 = rj * ROW_H + ROW_H / 2
      const x2 = succExt.left
      const y2 = ySucc
      const critical =
        criticalPath.value &&
        (sch.tasks.get(t.id)?.onCriticalPath ?? false) &&
        (d.predecessorType === 'task'
          ? (sch.tasks.get(d.predecessorId)?.onCriticalPath ?? false)
          : false)
      segs.push({ x1, y1, x2, y2, critical, curve })
    }
  }
  return segs.filter((s) => s.x1 >= 0 && s.x2 <= tw + 200)
})

function toggleBucketFilter(id: string) {
  const n = new Set(selectedBucketIds.value)
  if (n.has(id)) n.delete(id)
  else n.add(id)
  selectedBucketIds.value = n
}

function toggleExpand(id: string) {
  const n = new Set(expandedBucketIds.value)
  if (n.has(id)) n.delete(id)
  else n.add(id)
  expandedBucketIds.value = n
}

async function onExportGanttPng() {
  const doc = store.doc
  const el = ganttExportRoot.value
  if (!doc || !el || ganttExportBusy.value) return
  if (!rows.value.length) {
    window.alert('Nothing to export in the current Gantt view.')
    return
  }
  ganttExportBusy.value = true
  try {
    await nextTick()
    await downloadGanttAsPng(el, doc.project.name)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : 'Could not export the Gantt chart.')
  } finally {
    ganttExportBusy.value = false
  }
}

function dayAtIndex(dayIndex1: number): Date {
  return addDays(timelineStart.value, dayIndex1 - 1)
}

function isWeekendColumn(dayIndex1: number): boolean {
  const dow = dayAtIndex(dayIndex1).getDay()
  return dow === 0 || dow === 6
}

const timelineBodyHeight = computed(() => Math.max(0, rows.value.length) * ROW_H)

/** Left edge of the calendar column for “today” (local date), or null if today is outside the visible range. */
const todayLineLeftPx = computed<number | null>(() => {
  const sch = store.schedule
  if (!sch || sch.hasCycle) return null
  const today = startOfDay(new Date())
  const ts = startOfDay(timelineStart.value)
  const te = startOfDay(timelineEnd.value)
  if (today < ts || today > te) return null
  return differenceInCalendarDays(today, ts) * PX_PER_DAY
})

const timelineTotalHeightPx = computed(() => TIMELINE_HEADER_H + timelineBodyHeight.value)

/**
 * Thick black arch on the bucket row only (fits inside ROW_H): spans task date range horizontally.
 */
const bucketArchPaths = computed(() => {
  const doc = store.doc
  const sch = store.schedule
  if (!doc || !sch || sch.hasCycle) return [] as { key: string; d: string }[]
  const ts = timelineStart.value
  const list: { key: string; d: string }[] = []
  const rws = rows.value
  /** Bulge upward from row center; keep curve inside one row height. */
  const archRise = Math.min(12, Math.max(6, ROW_H * 0.28))
  for (let bi = 0; bi < rws.length; bi++) {
    const row = rws[bi]!
    if (row.kind !== 'bucket') continue
    const span = bucketSpanFromScheduledTasks(doc, sch, row.bucketId, criticalPath.value)
    if (!span) continue
    const es = startOfDay(parseISO(span.es))
    const ef = startOfDay(parseISO(span.ef))
    const left = differenceInCalendarDays(es, ts) * PX_PER_DAY
    const right = (differenceInCalendarDays(ef, ts) + 1) * PX_PER_DAY
    if (right <= left) continue
    const midX = (left + right) / 2
    const yBase = bi * ROW_H + ROW_H / 2
    const d = `M ${left} ${yBase} Q ${midX} ${yBase - archRise} ${right} ${yBase}`
    list.push({ key: `arch-${row.key}`, d })
  }
  return list
})

</script>

<template>
  <div class="flex h-full min-h-0 flex-1 flex-col gap-3 p-4">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="text-xl font-semibold">Gantt</h2>
      <label
        class="flex items-center gap-2 text-sm"
        title="Show only buckets that contain a critical task and only tasks on the critical path."
      >
        <input v-model="criticalPath" type="checkbox" class="rounded border-border" />
        Critical path
      </label>
      <label
        v-if="store.doc"
        class="flex items-center gap-2 text-sm max-w-md"
        title="When enabled, schedule dates and Gantt bars use weekdays only (Sat/Sun are skipped). Weekend columns stay shaded on the calendar grid."
      >
        <input
          type="checkbox"
          class="rounded border-border"
          :checked="store.doc.project.scheduleBusinessDaysOnly"
          @change="
            store.patch((d) => {
              d.project.scheduleBusinessDaysOnly = ($event.target as HTMLInputElement).checked
            })
          "
        />
        Skip weekends (business-day schedule)
      </label>
      <button
        v-if="store.doc && !store.schedule?.hasCycle && rows.length > 0"
        type="button"
        class="text-sm rounded-md border border-border bg-white px-3 py-1 font-medium text-foreground hover:bg-surface-muted disabled:opacity-50"
        :disabled="ganttExportBusy"
        title="Download a PNG image of the outline and timeline (for email)."
        @click="onExportGanttPng"
      >
        {{ ganttExportBusy ? 'Exporting…' : 'Export PNG' }}
      </button>
      <select
        v-model="ganttMode"
        class="text-sm rounded-md border border-border px-2 py-1 bg-white"
      >
        <option value="buckets-only">Buckets only</option>
        <option value="all">Buckets + tasks</option>
        <option value="filtered">Filtered buckets</option>
      </select>
      <label v-if="ganttMode === 'filtered'" class="flex items-center gap-2 text-sm">
        <input v-model="includeTasksWhenFiltered" type="checkbox" class="rounded border-border" />
        Include tasks
      </label>
    </div>
    <p v-if="!store.doc" class="text-muted">Open or create a project first.</p>
    <p v-else-if="store.schedule?.hasCycle" class="text-health-red font-medium">
      Fix dependency cycles to show the Gantt.
    </p>
    <div v-else class="flex flex-col gap-2 min-h-0 flex-1 border border-border rounded-lg bg-surface-card overflow-hidden">
      <div v-if="ganttMode === 'filtered'" class="px-3 py-2 flex flex-wrap gap-2 border-b border-border text-xs">
        <span class="text-muted self-center">Buckets:</span>
        <button
          v-for="b in store.doc?.buckets ?? []"
          :key="b.id"
          type="button"
          class="px-2 py-0.5 rounded border"
          :class="
            selectedBucketIds.has(b.id)
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-border text-muted'
          "
          @click="toggleBucketFilter(b.id)"
        >
          {{ b.name }}
        </button>
      </div>
      <p
        v-if="rows.length === 0"
        class="border-b border-border px-3 py-2 text-sm text-muted"
      >
        {{
          criticalPath ? 'No tasks on the critical path for this view.' : 'Nothing to show for this view.'
        }}
      </p>
      <div ref="ganttExportRoot" class="flex flex-1 min-h-0 overflow-hidden">
        <div
          class="shrink-0 overflow-x-auto border-r border-border bg-surface-muted/50 text-sm"
          :style="{ width: outlinePaneWidthPx + 'px' }"
        >
          <div :style="{ height: ROW_H + 'px' }" class="px-2 flex items-center border-b border-border font-medium text-muted text-xs">
            Outline
          </div>
          <div
            v-for="row in rows"
            :key="row.key"
            class="flex items-center border-b border-border px-2 gap-1"
            :class="row.kind === 'task' && row.atRisk ? 'border-l-[3px] border-l-red-600 bg-red-50/35' : ''"
            :style="{ height: ROW_H + 'px', paddingLeft: 8 + row.depth * 14 + 'px' }"
          >
            <button
              v-if="row.kind === 'bucket' && ganttMode !== 'buckets-only'"
              type="button"
              class="text-muted hover:text-foreground w-5 shrink-0"
              @click="toggleExpand(row.bucketId)"
            >
              {{ expandedBucketIds.has(row.bucketId) ? '▼' : '▶' }}
            </button>
            <span v-else class="w-5 shrink-0" />
            <span class="min-w-0 whitespace-nowrap" :title="row.label">{{ row.label }}</span>
          </div>
        </div>
        <div class="flex-1 min-w-0 overflow-auto relative">
          <div
            class="relative"
            :style="{
              width: timelineWidth + 'px',
              minHeight: TIMELINE_HEADER_H + rows.length * ROW_H + 'px',
              ...timelineGridStyle,
            }"
          >
            <div
              class="sticky top-0 z-10 flex border-b border-border bg-surface-card"
              :style="{ width: timelineWidth + 'px', minHeight: TIMELINE_HEADER_H + 'px' }"
            >
              <div
                v-for="d in timelineDays"
                :key="d"
                class="shrink-0 flex flex-col items-center justify-center gap-0.5 border-r border-border/70 px-0.5 text-center leading-none"
                :class="
                  isWeekendColumn(d)
                    ? 'bg-violet-200/55 text-violet-950/80 border-violet-200/80'
                    : ''
                "
                :style="{ width: PX_PER_DAY + 'px', minHeight: TIMELINE_HEADER_H + 'px' }"
              >
                <span class="text-[13px] font-semibold tabular-nums text-foreground">{{
                  format(dayAtIndex(d), 'd')
                }}</span>
                <span class="text-[10px] font-semibold uppercase tracking-wide text-muted">{{
                  format(dayAtIndex(d), 'MMM')
                }}</span>
              </div>
            </div>
            <div
              class="pointer-events-none absolute left-0 z-[1] flex border-b border-border/30"
              :style="{
                top: TIMELINE_HEADER_H + 'px',
                width: timelineWidth + 'px',
                height: timelineBodyHeight + 'px',
              }"
              aria-hidden="true"
            >
              <div
                v-for="d in timelineDays"
                :key="'w-' + d"
                class="shrink-0 border-r border-border/40"
                :class="isWeekendColumn(d) ? 'bg-violet-200/50' : ''"
                :style="{ width: PX_PER_DAY + 'px', minHeight: '100%' }"
              />
            </div>
            <svg
              class="pointer-events-none absolute left-0 z-[2]"
              :style="{
                top: TIMELINE_HEADER_H + 'px',
                width: timelineWidth + 'px',
                height: timelineBodyHeight + 'px',
              }"
            >
              <g v-for="(seg, si) in linkSegments" :key="si">
                <path
                  :d="`M${seg.x1} ${seg.y1} C ${seg.x1 + seg.curve} ${seg.y1}, ${seg.x2 - seg.curve} ${seg.y2}, ${seg.x2} ${seg.y2}`"
                  fill="none"
                  :stroke="seg.critical ? 'hsl(0 72% 51%)' : 'hsl(220 13% 70%)'"
                  :stroke-width="seg.critical ? 2.5 : 1.2"
                  :marker-end="`url(#${markerId}-arrow)`"
                />
              </g>
              <defs>
                <marker
                  :id="`${markerId}-arrow`"
                  markerWidth="6"
                  markerHeight="6"
                  refX="5"
                  refY="3"
                  orient="auto"
                >
                  <polygon points="0 0, 6 3, 0 6" fill="hsl(220 13% 46%)" />
                </marker>
              </defs>
            </svg>
            <div
              v-for="row in rows"
              :key="'r-' + row.key"
              class="relative z-[3] border-b border-border/80"
              :style="{ height: ROW_H + 'px' }"
            >
              <div
                v-for="(bseg, bi) in barSegmentsForRow(row) ?? []"
                :key="`${row.key}-bar-${bi}`"
                role="button"
                tabindex="0"
                class="absolute top-1.5 h-7 cursor-pointer rounded shadow-sm border overflow-hidden outline-none transition hover:ring-2 hover:ring-accent/50 focus-visible:ring-2 focus-visible:ring-accent"
                :class="
                  taskBarIsRed(row) ? 'bg-red-200 border-red-400' : 'bg-accent/25 border-accent/40'
                "
                :style="{
                  left: bseg.left + 'px',
                  width: bseg.width + 'px',
                }"
                title="Edit task"
                @click.stop="row.taskId && openTaskEditFromGantt(row.taskId)"
                @keydown.enter.prevent="row.taskId && openTaskEditFromGantt(row.taskId)"
                @keydown.space.prevent="row.taskId && openTaskEditFromGantt(row.taskId)"
              >
                <div
                  class="absolute inset-y-0 left-0"
                  :class="taskBarIsRed(row) ? 'bg-red-400/85' : 'bg-accent/60'"
                  :style="{
                    width: taskCompletionPercent(row) + '%',
                    borderRadius: 'inherit',
                  }"
                />
              </div>
            </div>
            <svg
              class="pointer-events-none absolute left-0 z-[4]"
              :style="{
                top: TIMELINE_HEADER_H + 'px',
                width: timelineWidth + 'px',
                height: timelineBodyHeight + 'px',
              }"
              aria-hidden="true"
            >
              <path
                v-for="a in bucketArchPaths"
                :key="a.key"
                :d="a.d"
                fill="none"
                stroke="#0a0a0a"
                stroke-width="5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <div
              v-if="todayLineLeftPx != null"
              class="pointer-events-none absolute top-0 z-[6] flex flex-col items-center overflow-visible"
              :style="{
                left: todayLineLeftPx + 'px',
                width: PX_PER_DAY + 'px',
                height: timelineTotalHeightPx + 'px',
              }"
              title="today"
            >
              <div
                class="flex w-full shrink-0 flex-col items-center justify-center text-emerald-700"
                :style="{ height: TIMELINE_HEADER_H + 'px' }"
              >
                <span class="text-[10px] font-bold tracking-wide">today</span>
              </div>
              <div class="w-0 flex-1 border-l-2 border-dotted border-emerald-500" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <BoardTaskEditDialog v-model:open="taskEditOpen" :task-id="taskEditTaskId" />
  </div>
</template>
