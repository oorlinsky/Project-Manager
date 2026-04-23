<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { format, parseISO } from 'date-fns'
import { useProjectStore } from '@/stores/project'
import { createId } from '@/lib/ids'

const props = defineProps<{
  open: boolean
  taskId: string
  taskTitle: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useProjectStore()
const draft = ref('')

const sortedNotes = computed(() => {
  if (!props.taskId || !store.doc) return []
  const t = store.doc.tasks.find((x) => x.id === props.taskId)
  const notes = t?.notes ?? []
  return [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
})

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) draft.value = ''
  },
)

function whenLabel(iso: string): string {
  try {
    return format(parseISO(iso), 'PPp')
  } catch {
    return iso
  }
}

function onGlobalEscape(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) close()
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) window.addEventListener('keydown', onGlobalEscape)
    else window.removeEventListener('keydown', onGlobalEscape)
  },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalEscape)
})

function close() {
  emit('update:open', false)
}

function addNote() {
  const text = draft.value.trim()
  if (!text || !props.taskId) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === props.taskId)
    if (!t) return
    if (!t.notes) t.notes = []
    t.notes.push({
      id: createId('note'),
      createdAt: new Date().toISOString(),
      body: text,
    })
  })
  draft.value = ''
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notes-dialog-title"
      @click.self="close"
    >
      <div
        class="max-h-[min(90vh,36rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5"
        @click.stop
      >
        <h3 id="notes-dialog-title" class="text-sm font-semibold text-slate-900">
          Notes
          <span v-if="taskTitle" class="font-normal text-slate-500"> — {{ taskTitle }}</span>
        </h3>
        <p class="mt-1 text-xs text-slate-500">
          Newest first. The table row shows only the latest note; add here or from the row.
        </p>

        <div class="mt-3 space-y-2">
          <p v-if="sortedNotes.length === 0" class="text-sm text-slate-500">No notes yet.</p>
          <ul v-else class="space-y-2">
            <li
              v-for="n in sortedNotes"
              :key="n.id"
              class="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-sm"
            >
              <div class="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                {{ whenLabel(n.createdAt) }}
              </div>
              <div class="mt-1 whitespace-pre-wrap text-slate-800">{{ n.body }}</div>
            </li>
          </ul>
        </div>

        <div class="mt-4 border-t border-slate-100 pt-3">
          <label class="block text-xs font-medium text-slate-500">Add note</label>
          <textarea
            v-model="draft"
            rows="3"
            class="mt-1 w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            placeholder="Write an update…"
            @keydown.ctrl.enter.prevent="addNote"
            @keydown.meta.enter.prevent="addNote"
          />
          <div class="mt-2 flex justify-end gap-2">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              @click="close"
            >
              Close
            </button>
            <button
              type="button"
              class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
              :disabled="!draft.trim()"
              @click="addNote"
            >
              Add note
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
