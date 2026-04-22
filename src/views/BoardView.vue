<script setup lang="ts">
import { computed } from 'vue'
import { useProjectStore } from '@/stores/project'
import type { TaskStatus } from '@/lib/schema'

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

function setStatus(taskId: string, status: TaskStatus) {
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === taskId)
    if (!t) return
    t.status = status
    if (status !== 'blocked') t.blockedNote = null
    else if (!t.blockedNote) t.blockedNote = 'Blocked'
  })
}
</script>

<template>
  <div class="p-4 h-full overflow-auto">
    <h2 class="text-xl font-semibold mb-4">Board</h2>
    <p v-if="!store.doc" class="text-muted">Open or create a project first.</p>
    <div v-else class="flex gap-3 min-h-[24rem] items-start">
      <div
        v-for="col in columns"
        :key="col"
        class="flex-1 min-w-[10rem] rounded-lg border border-border bg-surface-card flex flex-col"
      >
        <div class="px-3 py-2 border-b border-border font-medium text-sm capitalize bg-surface-muted">
          {{ col.replace('-', ' ') }}
        </div>
        <div class="p-2 flex flex-col gap-2 flex-1">
          <div
            v-for="t in grouped?.get(col) ?? []"
            :key="t.id"
            class="rounded-md border border-border p-2 text-sm shadow-sm bg-white"
          >
            <div class="font-medium">{{ t.title }}</div>
            <p v-if="t.status === 'blocked' && t.blockedNote" class="text-xs text-muted mt-1">
              {{ t.blockedNote }}
            </p>
            <div class="mt-2 flex flex-wrap gap-1">
              <button
                v-for="c in columns"
                :key="c"
                type="button"
                class="text-[10px] px-1.5 py-0.5 rounded border border-border hover:bg-surface-muted disabled:opacity-40"
                :disabled="t.status === c"
                @click="setStatus(t.id, c)"
              >
                → {{ c }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
