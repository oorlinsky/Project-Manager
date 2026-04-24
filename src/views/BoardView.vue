<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/project'
import type { ProjectFile, Task, TaskStatus } from '@/lib/schema'
import BoardTaskEditDialog from '@/components/BoardTaskEditDialog.vue'
import TaskBlockedNotesModal from '@/components/TaskBlockedNotesModal.vue'
import { latestBlockedNoteBody } from '@/lib/blockedNotes'

const store = useProjectStore()

const columns: TaskStatus[] = ['new', 'in-progress', 'done', 'blocked', 'on-hold']

/** Kanban columns: by workflow status, or by assignee. */
const boardGroupBy = ref<'status' | 'owners'>('status')

type BoardColumn =
  | { key: string; label: string; kind: 'status'; status: TaskStatus }
  | { key: string; label: string; kind: 'owners'; ownerId: string | null }

function ownerBoardColumnDefs(d: ProjectFile): {
  key: string
  label: string
  ownerId: string | null
}[] {
  const cols: { key: string; label: string; ownerId: string | null }[] = [
    { key: '__unassigned__', label: 'Unassigned', ownerId: null },
    ...d.people.map((p) => ({ key: p.id, label: p.name || p.id, ownerId: p.id })),
  ]
  const known = new Set(cols.map((c) => c.key))
  for (const t of d.tasks) {
    if (t.ownerId && !known.has(t.ownerId)) {
      known.add(t.ownerId)
      cols.push({
        key: t.ownerId,
        label: d.people.find((p) => p.id === t.ownerId)?.name ?? t.ownerId,
        ownerId: t.ownerId,
      })
    }
  }
  return cols
}

const boardColumns = computed((): BoardColumn[] => {
  const d = store.doc
  if (!d) return []
  if (boardGroupBy.value === 'status') {
    return columns.map((s) => ({
      key: s,
      label: s.replace(/-/g, ' '),
      kind: 'status' as const,
      status: s,
    }))
  }
  return ownerBoardColumnDefs(d).map((c) => ({
    key: c.key,
    label: c.label,
    kind: 'owners' as const,
    ownerId: c.ownerId,
  }))
})

const groupedByStatus = computed(() => {
  const d = store.doc
  if (!d) return null as Map<TaskStatus, Task[]> | null
  const m = new Map<TaskStatus, Task[]>()
  for (const s of columns) m.set(s, [])
  for (const t of d.tasks) {
    m.get(t.status)?.push(t)
  }
  return m
})

const groupedByOwnerKey = computed(() => {
  if (boardGroupBy.value !== 'owners') return null as Map<string, Task[]> | null
  const d = store.doc
  if (!d) return null
  const m = new Map<string, Task[]>()
  for (const c of boardColumns.value) {
    if (c.kind === 'owners') m.set(c.key, [])
  }
  for (const t of d.tasks) {
    const key = t.ownerId ?? '__unassigned__'
    if (!m.has(key)) m.set(key, [])
    m.get(key)!.push(t)
  }
  return m
})

function tasksForColumn(col: BoardColumn): Task[] {
  if (col.kind === 'status') {
    return groupedByStatus.value?.get(col.status) ?? []
  }
  return groupedByOwnerKey.value?.get(col.key) ?? []
}

function ownerName(task: Task): string {
  const d = store.doc
  if (!d) return 'Unassigned'
  if (!task.ownerId) return 'Unassigned'
  return d.people.find((p) => p.id === task.ownerId)?.name ?? task.ownerId
}

function statusLabel(status: TaskStatus): string {
  return status.replace(/-/g, ' ')
}

const editOpen = ref(false)
const editTaskId = ref('')

/** Drop target highlight while dragging a card (column `key` in the active board mode). */
const dragOverColumnKey = ref<string | null>(null)
const draggingTaskId = ref<string | null>(null)
/** After a drag ends, ignore the synthetic click so the editor does not open. */
let suppressCardClickUntil = 0

function openTaskEdit(taskId: string) {
  editTaskId.value = taskId
  editOpen.value = true
}

function openTaskEditIfAllowed(taskId: string) {
  if (Date.now() < suppressCardClickUntil) return
  openTaskEdit(taskId)
}

function setStatus(taskId: string, status: TaskStatus) {
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (!t || t.status === status) return
    t.status = status
  })
}

function setOwner(taskId: string, ownerId: string | null) {
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (!t) return
    const cur = t.ownerId ?? null
    const next = ownerId ?? null
    if (cur === next) return
    t.ownerId = next
  })
}

watch(boardGroupBy, () => {
  dragOverColumnKey.value = null
  draggingTaskId.value = null
})

const blockedModalOpen = ref(false)
const blockedModalTaskId = ref('')
const blockedModalTitle = ref('')

watch(blockedModalOpen, (open) => {
  if (!open) {
    blockedModalTaskId.value = ''
    blockedModalTitle.value = ''
  }
})

function onDragStart(taskId: string, e: DragEvent) {
  e.dataTransfer?.setData('text/plain', taskId)
  e.dataTransfer!.effectAllowed = 'move'
  draggingTaskId.value = taskId
}

function onDragEnd() {
  draggingTaskId.value = null
  dragOverColumnKey.value = null
  suppressCardClickUntil = Date.now() + 220
}

function onColumnDragOver(col: BoardColumn, e: DragEvent) {
  e.dataTransfer!.dropEffect = 'move'
  dragOverColumnKey.value = col.key
}

function onColumnDrop(col: BoardColumn, e: DragEvent) {
  const id = e.dataTransfer?.getData('text/plain')?.trim()
  if (!id || !store.doc) return
  const task = store.doc.tasks.find((x) => x.id === id)
  if (!task) return
  if (col.kind === 'owners') {
    setOwner(id, col.ownerId)
    return
  }
  if (col.status === 'blocked' && task.status !== 'blocked') {
    blockedModalTaskId.value = id
    blockedModalTitle.value = task.title || id
    blockedModalOpen.value = true
    return
  }
  setStatus(id, col.status)
}

watch(editOpen, (open) => {
  if (!open) editTaskId.value = ''
})
</script>

<template>
  <div class="h-full min-h-0 flex-1 overflow-auto p-4">
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h2 class="text-xl font-semibold">Board</h2>
      <div
        v-if="store.doc"
        class="inline-flex rounded-lg border border-slate-200/90 bg-slate-50/80 p-0.5 text-sm shadow-sm"
        role="group"
        aria-label="Group board by"
      >
        <button
          type="button"
          class="rounded-md px-3 py-1.5 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          :class="
            boardGroupBy === 'status'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          "
          :aria-pressed="boardGroupBy === 'status'"
          @click="boardGroupBy = 'status'"
        >
          By status
        </button>
        <button
          type="button"
          class="rounded-md px-3 py-1.5 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          :class="
            boardGroupBy === 'owners'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          "
          :aria-pressed="boardGroupBy === 'owners'"
          @click="boardGroupBy = 'owners'"
        >
          By owner
        </button>
      </div>
    </div>
    <p v-if="!store.doc" class="text-muted">Open or create a project first.</p>
    <div v-else class="flex min-h-[24rem] items-start gap-3">
      <div
        v-for="col in boardColumns"
        :key="col.key"
        class="flex min-w-[11rem] flex-1 flex-col rounded-xl border bg-slate-50/50 shadow-sm transition-colors"
        :class="
          dragOverColumnKey === col.key
            ? 'border-indigo-400 bg-indigo-50/70 ring-2 ring-inset ring-indigo-300/40'
            : 'border-slate-200/90'
        "
        @dragover.prevent="onColumnDragOver(col, $event)"
        @drop.prevent="onColumnDrop(col, $event)"
      >
        <div
          class="border-b border-slate-200/80 bg-white/90 px-3 py-2.5 text-sm font-semibold capitalize text-slate-700"
        >
          {{ col.label }}
        </div>
        <div class="flex min-h-[6rem] flex-1 flex-col gap-2 p-2">
          <div
            v-for="t in tasksForColumn(col)"
            :key="t.id"
            role="button"
            tabindex="0"
            draggable="true"
            :aria-grabbed="draggingTaskId === t.id"
            class="group w-full cursor-grab rounded-lg border p-3 text-left shadow-sm transition hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50 active:cursor-grabbing"
            :class="[
              t.status === 'blocked'
                ? 'border-red-300 bg-red-50/70 hover:border-red-400'
                : t.atRisk
                  ? 'border-2 border-red-500 bg-red-50/30 hover:border-red-600'
                  : t.status === 'done'
                    ? 'border-emerald-200 bg-emerald-100 hover:border-emerald-300'
                    : 'border-slate-200 bg-white hover:border-indigo-300',
              draggingTaskId === t.id ? 'opacity-60 ring-2 ring-indigo-400/30' : '',
            ]"
            @click="openTaskEditIfAllowed(t.id)"
            @keydown.enter.prevent="openTaskEditIfAllowed(t.id)"
            @keydown.space.prevent="openTaskEditIfAllowed(t.id)"
            @dragstart="onDragStart(t.id, $event)"
            @dragend="onDragEnd"
          >
            <div class="min-w-0 font-medium leading-snug text-slate-900 group-hover:text-indigo-950">
              {{ t.title || 'Untitled' }}
            </div>
            <div class="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span class="min-w-0 truncate capitalize">{{
                boardGroupBy === 'owners' ? statusLabel(t.status) : ownerName(t)
              }}</span>
              <span class="shrink-0 tabular-nums text-slate-600">{{ t.completionPercent }}%</span>
            </div>
            <div
              class="mt-2 h-2 w-full overflow-hidden rounded-full"
              :class="t.status === 'done' ? 'bg-emerald-200/80' : 'bg-slate-100'"
            >
              <div
                class="h-full rounded-full transition-[width] duration-300"
                :class="
                  t.status === 'done'
                    ? 'bg-gradient-to-r from-emerald-500 to-green-600'
                    : 'bg-gradient-to-r from-indigo-500 to-violet-500'
                "
                :style="{ width: `${Math.min(100, Math.max(0, t.completionPercent))}%` }"
              />
            </div>
            <p
              v-if="t.status === 'blocked' && latestBlockedNoteBody(t)"
              class="mt-2 line-clamp-2 border-t border-red-100/80 pt-2 text-[11px] text-red-900"
            >
              {{ latestBlockedNoteBody(t) }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <BoardTaskEditDialog v-model:open="editOpen" :task-id="editTaskId" />
    <TaskBlockedNotesModal
      v-model:open="blockedModalOpen"
      :task-id="blockedModalTaskId"
      :task-title="blockedModalTitle"
      mode="transition"
    />
  </div>
</template>
