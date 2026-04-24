<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue'
import { useProjectStore } from '@/stores/project'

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

watch(
  () => [props.open, props.taskId] as const,
  ([isOpen]) => {
    if (!isOpen) return
    const t = store.doc?.tasks.find((x) => x.id === props.taskId)
    draft.value = t?.riskNote ?? ''
  },
)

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

function save() {
  const body = draft.value.trim()
  if (!body || !props.taskId) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === props.taskId)
    if (!t) return
    t.atRisk = true
    t.riskNote = body
  })
  close()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && taskId"
      class="fixed inset-0 z-[84] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-modal-title"
      @click.self="close"
    >
      <div
        class="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5"
        @click.stop
      >
        <h3 id="risk-modal-title" class="text-sm font-semibold text-slate-900">
          At-risk note
          <span v-if="taskTitle" class="font-normal text-slate-500"> — {{ taskTitle }}</span>
        </h3>
        <p class="mt-1 text-xs text-slate-500">
          Describe the risk. This appears next to the title and can be exported with the tasks table.
        </p>
        <textarea
          v-model="draft"
          rows="4"
          class="mt-3 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
          placeholder="e.g. Key dependency may slip…"
        />
        <div class="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            @click="close"
          >
            Cancel
          </button>
          <button
            type="button"
            class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            :disabled="!draft.trim()"
            @click="save"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
