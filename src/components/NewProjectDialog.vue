<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  confirm: [name: string]
}>()

const nameInput = ref('New project')

watch(
  () => props.open,
  (o) => {
    if (o) nameInput.value = 'New project'
  },
)

function close() {
  emit('update:open', false)
}

function confirm() {
  const n = nameInput.value.trim() || 'New project'
  emit('confirm', n)
  emit('update:open', false)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
      @click.self="close"
    >
      <div
        class="w-full max-w-md rounded-lg border border-border bg-surface-card p-6 shadow-lg"
        @click.stop
      >
        <h2 id="new-project-title" class="text-lg font-semibold text-foreground mb-4">
          New project
        </h2>
        <label class="block text-sm text-muted mb-1">Project name</label>
        <input
          v-model="nameInput"
          type="text"
          class="w-full rounded-md border border-border px-3 py-2 text-sm mb-4"
          autofocus
          @keydown.enter.prevent="confirm"
        />
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="px-3 py-1.5 text-sm rounded-md border border-border hover:bg-surface-muted"
            @click="close"
          >
            Cancel
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-sm rounded-md bg-accent text-white font-medium hover:opacity-90"
            @click="confirm"
          >
            Create
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
