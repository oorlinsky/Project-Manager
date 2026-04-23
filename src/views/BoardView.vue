<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/project'
import type { Task, TaskStatus } from '@/lib/schema'
import BoardTaskEditDialog from '@/components/BoardTaskEditDialog.vue'

const store = useProjectStore()

const columns: TaskStatus[] = ['new', 'in-progress', 'done', 'blocked', 'on-hold']

const grouped = computed(() => {
  const d = store.doc
  if (!d) return null as null
  const m = new Map<TaskStatus, typeof d.tasks>()
  for (const s of columns) m.set(s, [])
  for (const t of d.tasks) {
    m.get(t.status)?.push(t)
  }
  return m
})

function ownerName(task: Task): string {
  const d = store.doc
  if (!d) return 'Unassigned'
  if (!task.ownerId) return 'Unassigned'
  return d.people.find((p) => p.id === task.ownerId)?.name ?? task.ownerId
}

const editOpen = ref(false)
const editTaskId = ref('')

/** Drop target highlight while dragging a card. */
const dragOverStatus = ref<TaskStatus | null>(null)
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
    if (status !== 'blocked') t.blockedNote = null
    else if (!t.blockedNote?.trim()) t.blockedNote = 'Blocked'
  })
}

function onDragStart(taskId: string, e: DragEvent) {
  e.dataTransfer?.setData('text/plain', taskId)
  e.dataTransfer!.effectAllowed = 'move'
  draggingTaskId.value = taskId
}

function onDragEnd() {
  draggingTaskId.value = null
  dragOverStatus.value = null
  suppressCardClickUntil = Date.now() + 220
}

function onColumnDragOver(col: TaskStatus, e: DragEvent) {
  e.dataTransfer!.dropEffect = 'move'
  dragOverStatus.value = col
}

function onColumnDrop(col: TaskStatus, e: DragEvent) {
  const id = e.dataTransfer?.getData('text/plain')?.trim()
  if (!id) return
  setStatus(id, col)
}

watch(editOpen, (open) => {
  if (!open) editTaskId.value = ''
})
</script>

<template>
  <div class="h-full overflow-auto p-4">
    <h2 class="mb-4 text-xl font-semibold">Board</h2>
    <p v-if="!store.doc" class="text-muted">Open or create a project first.</p>
    <div v-else class="flex min-h-[24rem] items-start gap-3">
      <div
        v-for="col in columns"
        :key="col"
        class="flex min-w-[11rem] flex-1 flex-col rounded-xl border bg-slate-50/50 shadow-sm transition-colors"
        :class="
          dragOverStatus === col
            ? 'border-indigo-400 bg-indigo-50/70 ring-2 ring-inset ring-indigo-300/40'
            : 'border-slate-200/90'
        "
        @dragover.prevent="onColumnDragOver(col, $event)"
        @drop.prevent="onColumnDrop(col, $event)"
      >
        <div
          class="border-b border-slate-200/80 bg-white/90 px-3 py-2.5 text-sm font-semibold capitalize text-slate-700"
        >
          {{ col.replace('-', ' ') }}
        </div>
        <div class="flex min-h-[6rem] flex-1 flex-col gap-2 p-2">
          <div
            v-for="t in grouped?.get(col) ?? []"
            :key="t.id"
            role="button"
            tabindex="0"
            draggable="true"
            :aria-grabbed="draggingTaskId === t.id"
            class="group w-full cursor-grab rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50 active:cursor-grabbing"
            :class="draggingTaskId === t.id ? 'opacity-60 ring-2 ring-indigo-400/30' : ''"
            @click="openTaskEditIfAllowed(t.id)"
            @keydown.enter.prevent="openTaskEditIfAllowed(t.id)"
            @keydown.space.prevent="openTaskEditIfAllowed(t.id)"
            @dragstart="onDragStart(t.id, $event)"
            @dragend="onDragEnd"
          >
            <div class="font-medium leading-snug text-slate-900 group-hover:text-indigo-950">
              {{ t.title || 'Untitled' }}
            </div>
            <div class="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span class="min-w-0 truncate">{{ ownerName(t) }}</span>
              <span class="shrink-0 tabular-nums text-slate-600">{{ t.completionPercent }}%</span>
            </div>
            <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-[width] duration-300"
                :style="{ width: `${Math.min(100, Math.max(0, t.completionPercent))}%` }"
              />
            </div>
            <p
              v-if="t.status === 'blocked' && t.blockedNote"
              class="mt-2 line-clamp-2 border-t border-slate-100 pt-2 text-[11px] text-amber-800"
            >
              {{ t.blockedNote }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <BoardTaskEditDialog v-model:open="editOpen" :task-id="editTaskId" />
  </div>
</template>
