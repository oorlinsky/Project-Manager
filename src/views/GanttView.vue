<script setup lang="ts">
import { computed, ref, watch, useId } from 'vue'
import { differenceInCalendarDays, parseISO, format, addDays } from 'date-fns'
import { useProjectStore } from '@/stores/project'
import type { ProjectFile } from '@/lib/schema'

const store = useProjectStore()
const markerId = useId().replace(/:/g, '')

const ROW_H = 36
const PX_PER_DAY = 22
const showCritical = ref(true)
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
}

function buildRows(doc: ProjectFile): Row[] {
  const rows: Row[] = []
  const mode = ganttMode.value
  const sel = selectedBucketIds.value
  const incT = includeTasksWhenFiltered.value
  const exp = expandedBucketIds.value

  for (const b of doc.buckets) {
    const inFilter = mode !== 'filtered' || sel.has(b.id)
    if (!inFilter) continue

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
        rows.push({
          key: `t-${t.id}`,
          kind: 'task',
          bucketId: b.id,
          taskId: t.id,
          label: t.title,
          depth: 1,
        })
      }
    }
  }
  return rows
}

const rows = computed(() => (store.doc ? buildRows(store.doc) : []))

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

function barForRow(row: Row): { left: number; width: number } | null {
  const sch = store.schedule
  if (!sch || sch.hasCycle || !store.doc) return null
  if (row.kind === 'task' && row.taskId) {
    const s = sch.tasks.get(row.taskId)
    if (!s) return null
    const ls = differenceInCalendarDays(parseISO(s.es), timelineStart.value)
    const dur = differenceInCalendarDays(parseISO(s.ef), parseISO(s.es)) + 1
    return { left: ls * PX_PER_DAY, width: Math.max(PX_PER_DAY * 0.5, dur * PX_PER_DAY) }
  }
  const r = sch.bucketRollup.get(row.bucketId)
  if (!r) return null
  const ls = differenceInCalendarDays(parseISO(r.start), timelineStart.value)
  const dur = differenceInCalendarDays(parseISO(r.end), parseISO(r.start)) + 1
  return { left: ls * PX_PER_DAY, width: Math.max(PX_PER_DAY * 0.5, dur * PX_PER_DAY) }
}

function isCriticalRow(row: Row): boolean {
  const sch = store.schedule
  if (!sch || !showCritical.value) return false
  if (row.kind === 'task' && row.taskId) {
    return sch.tasks.get(row.taskId)?.onCriticalPath ?? false
  }
  return false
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

type Seg = { x1: number; y1: number; x2: number; y2: number; critical: boolean }
const linkSegments = computed<Seg[]>(() => {
  const doc = store.doc
  const sch = store.schedule
  if (!doc || !sch || sch.hasCycle) return []
  const segs: Seg[] = []
  const tw = timelineWidth.value

  for (const t of doc.tasks) {
    const ri = rowIndexByTaskId.value.get(t.id)
    if (ri === undefined) continue
    const succRow = rows.value[ri]
    if (!succRow) continue
    const succBar = barForRow(succRow)
    if (!succBar) continue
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
      const pb = barForRow(predRow)
      if (!pb) continue
      const x1 = pb.left + pb.width
      const y1 = rj * ROW_H + ROW_H / 2
      const x2 = succBar.left
      const y2 = ySucc
      const critical =
        showCritical.value &&
        (sch.tasks.get(t.id)?.onCriticalPath ?? false) &&
        (d.predecessorType === 'task'
          ? (sch.tasks.get(d.predecessorId)?.onCriticalPath ?? false)
          : false)
      segs.push({ x1, y1, x2, y2, critical })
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
</script>

<template>
  <div class="p-4 flex flex-col gap-3 h-full min-h-0">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="text-xl font-semibold">Gantt</h2>
      <label class="flex items-center gap-2 text-sm">
        <input v-model="showCritical" type="checkbox" class="rounded border-border" />
        Critical path
      </label>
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
      <div class="flex flex-1 min-h-0 overflow-auto">
        <div class="shrink-0 w-52 border-r border-border bg-surface-muted/50 text-sm">
          <div :style="{ height: ROW_H + 'px' }" class="px-2 flex items-center border-b border-border font-medium text-muted text-xs">
            Outline
          </div>
          <div
            v-for="row in rows"
            :key="row.key"
            class="flex items-center border-b border-border px-2 gap-1"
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
            <span class="truncate" :title="row.label">{{ row.label }}</span>
          </div>
        </div>
        <div class="flex-1 min-w-0 overflow-auto relative">
          <div class="relative" :style="{ width: timelineWidth + 'px', minHeight: ROW_H * (rows.length + 1) + 'px' }">
            <div
              class="sticky top-0 z-10 flex border-b border-border bg-surface-card text-[10px] text-muted"
              :style="{ width: timelineWidth + 'px', height: ROW_H + 'px' }"
            >
              <div
                v-for="d in timelineDays"
                :key="d"
                class="shrink-0 border-r border-border/60 text-center pt-1"
                :style="{ width: PX_PER_DAY + 'px' }"
              >
                {{ format(addDays(timelineStart, d - 1), 'MM/dd') }}
              </div>
            </div>
            <svg
              class="absolute left-0 pointer-events-none"
              :style="{
                top: ROW_H + 'px',
                width: timelineWidth + 'px',
                height: rows.length * ROW_H + 'px',
              }"
            >
              <g v-for="(seg, si) in linkSegments" :key="si">
                <path
                  :d="`M${seg.x1} ${seg.y1} C ${seg.x1 + 40} ${seg.y1}, ${seg.x2 - 40} ${seg.y2}, ${seg.x2} ${seg.y2}`"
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
              class="relative border-b border-border/80"
              :style="{ height: ROW_H + 'px' }"
            >
              <div
                v-if="barForRow(row)"
                class="absolute top-1.5 h-7 rounded shadow-sm border"
                :class="
                  isCriticalRow(row)
                    ? 'bg-red-200 border-red-400'
                    : 'bg-accent/25 border-accent/40'
                "
                :style="{
                  left: barForRow(row)!.left + 'px',
                  width: barForRow(row)!.width + 'px',
                }"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
