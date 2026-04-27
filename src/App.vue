<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { useProjectStore } from '@/stores/project'
import NewProjectDialog from '@/components/NewProjectDialog.vue'
import { overallWorkCompletePercent } from '@/lib/projectWorkComplete'

const store = useProjectStore()

const headerCompletionPct = computed(() => {
  if (!store.doc) return 0
  return overallWorkCompletePercent(store.doc, store.schedule)
})

/** Measured height of fixed shell (header + optional error) so main content sits flush below. */
const appHeaderShellRef = ref<HTMLElement | null>(null)
const mainPaddingTopPx = ref(88)

function measureAppHeaderShell() {
  const el = appHeaderShellRef.value
  if (!el) return
  const h = Math.ceil(el.getBoundingClientRect().height)
  if (h > 0) mainPaddingTopPx.value = h
}

let headerResizeObserver: ResizeObserver | null = null

watch(
  () => store.saveError,
  () => {
    void nextTick(() => measureAppHeaderShell())
  },
)

/** RYG from store; `doc` is a deep ref so the header stays in sync after load. */
const headerHealth = computed(() => {
  if (!store.doc) return null
  return store.health ?? 'green'
})

/** Folder connected, edits pending, save not in flight — matches queued autosave. */
const autosavePending = computed(
  () =>
    !!store.doc &&
    store.dirty &&
    !!store.directoryHandle &&
    store.canPersist &&
    !store.saving,
)

const needsFolderForAutosave = computed(
  () => !!store.doc && store.dirty && !store.directoryHandle && store.canPersist,
)
const newProjectOpen = ref(false)

function onNewProjectConfirm(name: string) {
  store.newLocalProject(name)
}

function onGlobalKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    void store.saveNow()
  }
}

function onImportJson(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  void f.text().then((t) => {
    try {
      store.importFromJsonText(t)
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Invalid JSON')
    }
    input.value = ''
  })
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKey)
  void nextTick(() => {
    measureAppHeaderShell()
    headerResizeObserver = new ResizeObserver(() => measureAppHeaderShell())
    if (appHeaderShellRef.value) headerResizeObserver.observe(appHeaderShellRef.value)
  })
  window.addEventListener('resize', measureAppHeaderShell)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKey)
  window.removeEventListener('resize', measureAppHeaderShell)
  headerResizeObserver?.disconnect()
  headerResizeObserver = null
})
</script>

<template>
  <div class="min-h-screen flex flex-col">
    <NewProjectDialog v-model:open="newProjectOpen" @confirm="onNewProjectConfirm" />
    <div
      ref="appHeaderShellRef"
      class="fixed inset-x-0 top-0 z-50 border-b border-border bg-surface-card/95 shadow-sm backdrop-blur-sm"
    >
      <header
        class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      >
      <div class="flex min-w-0 flex-wrap items-center gap-3">
        <h1 class="text-lg font-semibold tracking-tight text-foreground">Project manager</h1>
        <nav class="flex flex-wrap gap-1 text-sm">
          <RouterLink
            v-for="l in [
              ['/', 'Home'],
              ['/table', 'Table'],
              ['/board', 'Board'],
              ['/gantt', 'Gantt'],
              ['/configuration', 'Configuration'],
              ['/insights', 'Insights'],
            ] as const"
            :key="l[0]"
            :to="l[0]"
            class="px-2 py-1 rounded-md text-muted hover:bg-surface-muted hover:text-foreground"
            active-class="!bg-surface-muted !text-foreground font-medium"
          >
            {{ l[1] }}
          </RouterLink>
        </nav>
      </div>
      <div
        class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2 text-xs sm:border-t-0 sm:pt-0"
      >
        <span v-if="store.doc" class="max-w-[14rem] truncate font-medium text-foreground">
          {{ store.doc.project.name }}
        </span>
        <span
          v-if="store.doc && headerHealth"
          class="shrink-0 rounded-full px-2 py-0.5 font-medium uppercase tracking-wide"
          :class="{
            'bg-emerald-100 text-health-green': headerHealth === 'green',
            'bg-amber-100 text-health-yellow': headerHealth === 'yellow',
            'bg-red-100 text-health-red': headerHealth === 'red',
          }"
        >
          {{ headerHealth }}
        </span>
        <span v-if="store.schedule?.hasCycle" class="shrink-0 font-medium text-health-red">Cycle</span>
        <span v-else-if="store.dirty" class="shrink-0 text-amber-700">Unsaved</span>
        <span v-else-if="store.doc" class="shrink-0 text-muted">Saved</span>
        <span v-if="autosavePending" class="shrink-0 text-muted">Auto-save pending</span>
        <span v-if="needsFolderForAutosave" class="shrink-0 text-amber-800/90">Connect folder for auto-save</span>
        <span v-if="store.saving" class="shrink-0 text-muted">Saving…</span>
        <span
          v-if="store.lastSavedAt"
          class="shrink-0 tabular-nums text-muted"
          :title="store.lastSavedAt.toISOString()"
        >
          Last saved {{ store.lastSavedAt.toLocaleTimeString() }}
        </span>
        <span v-else-if="store.doc" class="shrink-0 text-muted">No disk save yet</span>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-3">
        <div
          v-if="store.doc"
          class="flex min-w-0 w-full max-w-full flex-col gap-0.5 sm:w-[11rem] sm:max-w-[11rem] sm:flex-none"
        >
          <div class="flex items-center justify-between gap-2 text-[11px] font-medium text-muted">
            <span>Work complete</span>
            <span
              class="tabular-nums font-semibold"
              :class="{
                'text-health-green': headerHealth === 'green',
                'text-health-yellow': headerHealth === 'yellow',
                'text-health-red': headerHealth === 'red',
              }"
            >{{ headerCompletionPct }}%</span>
          </div>
          <div class="h-2 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-700/90">
            <div
              class="h-full rounded-full bg-gradient-to-r transition-[width] duration-300"
              :class="{
                'from-emerald-500 to-green-600': headerHealth === 'green',
                'from-amber-400 to-amber-600': headerHealth === 'yellow',
                'from-red-500 to-red-700': headerHealth === 'red',
              }"
              :style="{ width: `${headerCompletionPct}%` }"
            />
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="px-3 py-1.5 text-sm font-medium rounded-md bg-accent text-white hover:opacity-90 disabled:opacity-40"
          :disabled="!store.doc || store.saving"
          @click="store.saveNow()"
        >
          Save
        </button>
        <button
          type="button"
          class="px-3 py-1.5 text-sm font-medium rounded-md border border-border bg-surface-card hover:bg-surface-muted"
          @click="store.connectFolderForSave()"
        >
          Connect folder
        </button>
        <button
          type="button"
          class="px-3 py-1.5 text-sm font-medium rounded-md border border-border bg-surface-card hover:bg-surface-muted"
          @click="store.openDirectoryAndLoad()"
        >
          Open folder
        </button>
        <button
          type="button"
          class="px-3 py-1.5 text-sm font-medium rounded-md border border-border bg-surface-card hover:bg-surface-muted"
          @click="newProjectOpen = true"
        >
          New
        </button>
        <button
          type="button"
          class="px-3 py-1.5 text-sm font-medium rounded-md border border-border bg-surface-card hover:bg-surface-muted"
          :disabled="!store.doc"
          @click="store.exportDownload()"
        >
          Export
        </button>
        <label
          class="px-3 py-1.5 text-sm font-medium rounded-md border border-border bg-surface-card hover:bg-surface-muted cursor-pointer"
        >
          Import
          <input
            type="file"
            accept="application/json,.json"
            class="hidden"
            @change="onImportJson"
          />
        </label>
        </div>
      </div>
    </header>
    <p
      v-if="store.saveError"
      class="border-t border-red-100 bg-red-50 px-4 py-2 text-sm text-health-red"
    >
      {{ store.saveError }}
    </p>
    </div>
    <main
      class="flex min-h-0 flex-1 flex-col overflow-hidden"
      :style="{ paddingTop: `${mainPaddingTopPx}px` }"
    >
      <RouterView :key="store.layoutEpoch" class="min-h-0 flex flex-1 flex-col" />
    </main>
  </div>
</template>
