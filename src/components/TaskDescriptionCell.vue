<script setup lang="ts">
import { computed } from 'vue'
import { plainTextFromDescriptionHtml } from '@/lib/descriptionHtml'

const props = defineProps<{
  html: string
  dataRow: number
  dataCol: number
  warn?: boolean
}>()

const emit = defineEmits<{
  edit: []
}>()

const preview = computed(() => plainTextFromDescriptionHtml(props.html))
const showDash = computed(() => preview.value.length === 0)
</script>

<template>
  <div class="flex min-w-[10rem] max-w-[18rem] items-start gap-1">
    <div
      :data-row="dataRow"
      :data-col="dataCol"
      tabindex="0"
      class="min-h-[2.25rem] min-w-0 flex-1 overflow-hidden rounded-md border border-transparent px-1.5 py-0.5 text-left text-xs leading-snug text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/35"
      :class="[
        warn ? 'ring-1 ring-health-red/35' : '',
        showDash ? 'text-slate-400' : 'line-clamp-2 break-words',
      ]"
      :title="showDash ? '' : preview"
    >
      {{ showDash ? '—' : preview }}
    </div>
    <button
      type="button"
      class="shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 shadow-sm hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
      title="Edit description and formatting"
      @click.stop="emit('edit')"
    >
      Edit
    </button>
  </div>
</template>
