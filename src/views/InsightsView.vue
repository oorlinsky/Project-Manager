<script setup lang="ts">
import { ref, computed } from 'vue'
import { useProjectStore } from '@/stores/project'
import { buildProjectSnapshot } from '@/lib/snapshot'

const store = useProjectStore()
const apiKey = ref(localStorage.getItem('pm_openai_key') ?? '')
const model = ref(localStorage.getItem('pm_openai_model') ?? 'gpt-4o-mini')
const loading = ref(false)
const output = ref('')

const snapshotJson = computed(() => {
  if (!store.doc || !store.schedule || !store.health) return ''
  return JSON.stringify(buildProjectSnapshot(store.doc, store.schedule, store.health), null, 2)
})

async function run() {
  if (!store.doc || !store.schedule || !store.health) {
    output.value = 'Load a project first.'
    return
  }
  const key = apiKey.value.trim()
  if (!key) {
    output.value = 'Paste an API key (stored in this browser only).'
    return
  }
  localStorage.setItem('pm_openai_key', key)
  localStorage.setItem('pm_openai_model', model.value.trim())
  loading.value = true
  output.value = ''
  try {
    const snap = buildProjectSnapshot(store.doc, store.schedule, store.health)
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: model.value.trim() || 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content:
              'You explain project health. The app already computed health (green/yellow/red). Do not contradict it. Give 3-6 evidence bullets and next actions. Reference task ids from the JSON.',
          },
          {
            role: 'user',
            content: `Deterministic health: ${store.health}\n\nSnapshot JSON:\n${JSON.stringify(snap)}`,
          },
        ],
        temperature: 0.3,
      }),
    })
    if (!res.ok) {
      const t = await res.text()
      throw new Error(t || res.statusText)
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    output.value = data.choices?.[0]?.message?.content ?? '(no content)'
  } catch (e) {
    output.value = e instanceof Error ? e.message : 'Request failed'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="max-w-3xl min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
    <h2 class="text-xl font-semibold">Insights (LLM)</h2>
    <p class="text-sm text-muted">
      Sends a structured snapshot to OpenAI. Your key stays in
      <code class="text-xs bg-surface-muted px-1 rounded">localStorage</code>. Requires network.
    </p>
    <div v-if="!store.doc" class="text-muted text-sm">Open or create a project first.</div>
    <template v-else>
      <div class="flex flex-wrap gap-3">
        <label class="flex flex-col text-xs text-muted gap-1 flex-1 min-w-[12rem]">
          API key
          <input
            v-model="apiKey"
            type="password"
            autocomplete="off"
            class="rounded border border-border px-2 py-1 text-sm"
            placeholder="sk-…"
          />
        </label>
        <label class="flex flex-col text-xs text-muted gap-1 w-40">
          Model
          <input v-model="model" class="rounded border border-border px-2 py-1 text-sm" />
        </label>
      </div>
      <button
        type="button"
        class="px-4 py-2 rounded-md bg-accent text-white text-sm font-medium disabled:opacity-50"
        :disabled="loading || store.schedule?.hasCycle"
        @click="run"
      >
        {{ loading ? 'Working…' : 'Generate narrative' }}
      </button>
      <details class="text-xs">
        <summary class="cursor-pointer text-muted">Snapshot preview</summary>
        <pre class="mt-2 p-2 bg-surface-muted rounded border border-border overflow-auto max-h-40">{{ snapshotJson }}</pre>
      </details>
      <div v-if="output" class="rounded-lg border border-border bg-surface-card p-3 text-sm whitespace-pre-wrap">
        {{ output }}
      </div>
    </template>
  </div>
</template>
