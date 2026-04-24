<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, withDefaults } from 'vue'
import { format, parseISO } from 'date-fns'
import { useProjectStore } from '@/stores/project'
import { createId } from '@/lib/ids'

const props = withDefaults(
  defineProps<{
    open: boolean
    taskId: string
    taskTitle: string
    /** First-time block requires a note; manage = history + add. */
    mode: 'transition' | 'manage'
    /** When saving transition from completion drop, also set this %. */
    alsoSetCompletionPercent?: number | null
  }>(),
  { alsoSetCompletionPercent: null },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useProjectStore()
const transitionBody = ref('')
const manageDraft = ref('')

const sortedBlocked = computed(() => {
  if (!props.taskId || !store.doc) return []
  const t = store.doc.tasks.find((x) => x.id === props.taskId)
  const notes = t?.blockedNotes ?? []
  return [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
})

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      transitionBody.value = ''
      manageDraft.value = ''
    }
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

function saveTransition() {
  const body = transitionBody.value.trim()
  if (!body || !props.taskId) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === props.taskId)
    if (!t) return
    if (!t.blockedNotes) t.blockedNotes = []
    t.blockedNotes.push({
      id: createId('block'),
      createdAt: new Date().toISOString(),
      body,
    })
    t.status = 'blocked'
    if (props.alsoSetCompletionPercent != null) {
      const v = Math.round(Number(props.alsoSetCompletionPercent))
      if (Number.isFinite(v)) t.completionPercent = Math.min(100, Math.max(0, v))
    }
  })
  close()
}

function addManageNote() {
  const body = manageDraft.value.trim()
  if (!body || !props.taskId) return
  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === props.taskId)
    if (!t) return
    if (!t.blockedNotes) t.blockedNotes = []
    t.blockedNotes.push({
      id: createId('block'),
      createdAt: new Date().toISOString(),
      body,
    })
  })
  manageDraft.value = ''
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && taskId"
      class="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="mode === 'transition' ? 'blocked-trans-title' : 'blocked-manage-title'"
      @click.self="close"
    >
      <div
        class="max-h-[min(90vh,34rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5"
        @click.stop
      >
        <template v-if="mode === 'transition'">
          <h3 id="blocked-trans-title" class="text-sm font-semibold text-slate-900">
            Task blocked
            <span v-if="taskTitle" class="font-normal text-slate-500"> — {{ taskTitle }}</span>
          </h3>
          <p class="mt-1 text-xs text-slate-500">
            Describe what is blocking progress. This is saved with date and time in the blocked history.
          </p>
          <textarea
            v-model="transitionBody"
            rows="4"
            class="mt-3 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            placeholder="e.g. Waiting on vendor API…"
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
              :disabled="!transitionBody.trim()"
              @click="saveTransition"
            >
              Save &amp; mark blocked
            </button>
          </div>
        </template>

        <template v-else>
          <h3 id="blocked-manage-title" class="text-sm font-semibold text-slate-900">
            Blocked history
            <span v-if="taskTitle" class="font-normal text-slate-500"> — {{ taskTitle }}</span>
          </h3>
          <p class="mt-1 text-xs text-slate-500">Newest first. Each entry is timestamped.</p>
          <ul
            v-if="sortedBlocked.length"
            class="mt-3 max-h-52 space-y-2 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/80 p-2"
          >
            <li
              v-for="n in sortedBlocked"
              :key="n.id"
              class="rounded-md border border-slate-100 bg-white px-2.5 py-2 text-sm text-slate-800"
            >
              <div class="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                {{ whenLabel(n.createdAt) }}
              </div>
              <div class="mt-1 whitespace-pre-wrap">{{ n.body }}</div>
            </li>
          </ul>
          <p v-else class="mt-3 text-sm text-slate-500">No blocked notes yet.</p>
          <div class="mt-4 border-t border-slate-100 pt-3">
            <label class="text-xs font-medium text-slate-500">Add blocked note</label>
            <textarea
              v-model="manageDraft"
              rows="2"
              class="mt-1 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="New update…"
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
                :disabled="!manageDraft.trim()"
                @click="addManageNote"
              >
                Add note
              </button>
            </div>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>
