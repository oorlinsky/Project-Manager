<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue'
import TaskDescriptionEditor from '@/components/TaskDescriptionEditor.vue'

const props = defineProps<{
  open: boolean
  taskId: string
  taskTitle: string
  /** Current description HTML from the task */
  html: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [html: string]
}>()

const draft = ref('')

watch(
  () => [props.open, props.html] as const,
  ([isOpen, h]) => {
    if (isOpen) draft.value = h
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

function onSave() {
  emit('save', draft.value)
  emit('update:open', false)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desc-dialog-title"
      @click.self="close"
    >
      <div
        class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5"
        @click.stop
      >
        <h3 id="desc-dialog-title" class="text-sm font-semibold text-slate-900">
          Description
          <span v-if="taskTitle" class="font-normal text-slate-500"> — {{ taskTitle }}</span>
        </h3>
        <p class="mt-1 text-xs text-slate-500">
          Formatting is saved in your project file. The table shows a two-line plain preview only.
        </p>
        <div class="mt-3">
          <TaskDescriptionEditor
            v-if="open"
            :key="taskId"
            comfortable
            :model-value="draft"
            @update:model-value="(v) => (draft = v)"
          />
        </div>
        <div class="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            class="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            @click="close"
          >
            Cancel
          </button>
          <button
            type="button"
            class="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            @click="onSave"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
