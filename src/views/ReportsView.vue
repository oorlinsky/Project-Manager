<script setup lang="ts">
import { ref, computed } from 'vue'
import { useProjectStore } from '@/stores/project'
import { buildPastDueReport } from '@/lib/reports'
import { computeHealth, healthSummary } from '@/lib/health'

const store = useProjectStore()
const copied = ref(false)

const pastDueText = computed(() => {
  if (!store.doc || !store.schedule || store.schedule.hasCycle) return ''
  return buildPastDueReport(store.doc, store.schedule)
})

const healthText = computed(() => {
  if (!store.doc || !store.schedule) return ''
  const h = store.health ?? computeHealth(store.doc, store.schedule)
  return healthSummary(store.doc, store.schedule, h)
})

async function copyPastDue() {
  if (!pastDueText.value) return
  await navigator.clipboard.writeText(pastDueText.value)
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 2000)
}

const shiftDays = ref(1)

function applyShift() {
  store.applyShiftDays(Number(shiftDays.value) || 0)
}

function align() {
  const err = store.applyAlignToTarget()
  if (err) alert(err)
}
</script>

<template>
  <div class="p-4 max-w-4xl space-y-8">
    <h2 class="text-xl font-semibold">Reports & project tools</h2>

    <section v-if="store.doc" class="space-y-2">
      <h3 class="font-medium">Project</h3>
      <div class="flex flex-wrap gap-3 items-end">
        <label class="flex flex-col text-xs text-muted gap-1">
          Name
          <input
            class="rounded border border-border px-2 py-1 text-sm text-foreground"
            :value="store.doc.project.name"
            @input="
              (e) =>
                store.patch((d) => {
                  d.project.name = (e.target as HTMLInputElement).value
                })
            "
          />
        </label>
        <label class="flex flex-col text-xs text-muted gap-1">
          Target date
          <input
            type="date"
            class="rounded border border-border px-2 py-1 text-sm"
            :value="store.doc.project.targetDate ?? ''"
            @change="
              (e) =>
                store.patch((d) => {
                  const v = (e.target as HTMLInputElement).value
                  d.project.targetDate = v === '' ? null : v
                })
            "
          />
        </label>
        <label class="flex items-end gap-2 text-xs text-muted cursor-pointer select-none pb-0.5">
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
          <span class="max-w-[14rem] leading-snug"
            >Skip weekends (durations and schedule use business days only)</span
          >
        </label>
      </div>
    </section>

    <section v-if="store.doc" class="space-y-2">
      <h3 class="font-medium">Rebase</h3>
      <p class="text-xs text-muted">
        Shifts stored calendar hints (anchors, optional task dates, target). Recomputes schedule;
        workflow statuses are unchanged.
      </p>
      <div class="flex flex-wrap gap-2 items-center">
        <input
          v-model.number="shiftDays"
          type="number"
          class="w-20 rounded border border-border px-2 py-1 text-sm"
        />
        <button
          type="button"
          class="px-3 py-1.5 rounded-md bg-surface-muted border border-border text-sm font-medium hover:bg-surface-muted/80"
          @click="applyShift"
        >
          Shift by days
        </button>
        <button
          type="button"
          class="px-3 py-1.5 rounded-md border border-border text-sm font-medium hover:bg-surface-muted"
          @click="align"
        >
          Align finish to target
        </button>
      </div>
    </section>

    <section class="space-y-2">
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-medium">Past-due report</h3>
        <button
          type="button"
          class="text-sm px-3 py-1.5 rounded-md bg-accent text-white disabled:opacity-40"
          :disabled="!pastDueText"
          @click="copyPastDue"
        >
          {{ copied ? 'Copied' : 'Copy to clipboard' }}
        </button>
      </div>
      <pre
        class="text-xs bg-surface-muted border border-border rounded-lg p-3 overflow-auto max-h-64 whitespace-pre-wrap"
      >{{ pastDueText || '—' }}</pre>
    </section>

    <section class="space-y-2">
      <h3 class="font-medium">Health summary</h3>
      <pre class="text-xs bg-surface-muted border border-border rounded-lg p-3 whitespace-pre-wrap">{{ healthText || '—' }}</pre>
    </section>
  </div>
</template>
