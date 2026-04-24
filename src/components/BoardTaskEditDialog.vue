<script setup lang="ts">
import { ref, watch, computed, onBeforeUnmount } from 'vue'
import { useProjectStore } from '@/stores/project'
import type { TaskNote, TaskStatus } from '@/lib/schema'
import TaskDescriptionEditor from '@/components/TaskDescriptionEditor.vue'
import { normalizeTaskManualDates } from '@/lib/taskManualDates'
import { applyScheduleCascadeToSuccessors } from '@/lib/scheduleCascade'
import { formatTaskDependencies, parseTaskDependenciesFromRaw } from '@/lib/taskDependencies'
import { createId } from '@/lib/ids'

const props = defineProps<{
  open: boolean
  taskId: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useProjectStore()

const statuses: TaskStatus[] = ['new', 'in-progress', 'done', 'blocked', 'on-hold']
const STATUSES_BELOW_FULL_COMPLETION: TaskStatus[] = ['new', 'in-progress', 'blocked', 'on-hold']

type Draft = {
  title: string
  bucketId: string
  ownerId: string
  supportedByPersonIds: string[]
  status: TaskStatus
  completionPercent: number
  durationDays: string
  startDate: string
  endDate: string
  dependenciesText: string
  description: string
  notes: TaskNote[]
  blockedNotes: TaskNote[]
  atRisk: boolean
  riskNote: string
}

const emptyDraft = (): Draft => ({
  title: '',
  bucketId: '',
  ownerId: '',
  supportedByPersonIds: [],
  status: 'new',
  completionPercent: 0,
  durationDays: '',
  startDate: '',
  endDate: '',
  dependenciesText: '',
  description: '',
  notes: [],
  blockedNotes: [],
  atRisk: false,
  riskNote: '',
})

const draft = ref<Draft>(emptyDraft())
const newNoteBody = ref('')
const newBlockedNoteBody = ref('')

const people = computed(() => store.doc?.people ?? [])
const buckets = computed(() => store.doc?.buckets ?? [])

const sortedDraftNotes = computed(() =>
  [...draft.value.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
)

const sortedDraftBlockedNotes = computed(() =>
  [...draft.value.blockedNotes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
)

function loadDraft() {
  if (!props.open || !props.taskId) return
  const t = store.doc?.tasks.find((x) => x.id === props.taskId)
  if (!t) {
    draft.value = emptyDraft()
    return
  }
  draft.value = {
    title: t.title,
    bucketId: t.bucketId,
    ownerId: t.ownerId ?? '',
    supportedByPersonIds: [...(t.supportedByPersonIds ?? [])],
    status: t.status,
    completionPercent: t.completionPercent,
    durationDays: t.durationDays != null ? String(t.durationDays) : '',
    startDate: t.startDate ?? '',
    endDate: t.endDate ?? '',
    dependenciesText: formatTaskDependencies(t.dependencies ?? []),
    description: t.description ?? '',
    notes: (t.notes ?? []).map((n) => ({ ...n })),
    blockedNotes: (t.blockedNotes ?? []).map((n) => ({ ...n })),
    atRisk: t.atRisk === true,
    riskNote: t.riskNote ?? '',
  }
  newNoteBody.value = ''
  newBlockedNoteBody.value = ''
}

watch(
  () => ({ open: props.open, id: props.taskId }),
  ({ open, id }) => {
    if (open && id) loadDraft()
  },
)

function toggleSupported(personId: string, checked: boolean) {
  const set = new Set(draft.value.supportedByPersonIds)
  if (checked) set.add(personId)
  else set.delete(personId)
  draft.value = { ...draft.value, supportedByPersonIds: [...set] }
}

function addDraftNote() {
  const body = newNoteBody.value.trim()
  if (!body) return
  draft.value = {
    ...draft.value,
    notes: [
      ...draft.value.notes,
      { id: createId('note'), createdAt: new Date().toISOString(), body },
    ],
  }
  newNoteBody.value = ''
}

function addDraftBlockedNote() {
  const body = newBlockedNoteBody.value.trim()
  if (!body) return
  draft.value = {
    ...draft.value,
    blockedNotes: [
      ...draft.value.blockedNotes,
      { id: createId('block'), createdAt: new Date().toISOString(), body },
    ],
  }
  newBlockedNoteBody.value = ''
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

function promptStatusAfterDroppingFromFullCompletion(): TaskStatus | null {
  const lines = STATUSES_BELOW_FULL_COMPLETION.map((s, i) => `${i + 1}. ${s}`).join('\n')
  const raw = window.prompt(
    `Completion is below 100%. Which status should this task use?\n\n${lines}\n\nEnter a number (1–${STATUSES_BELOW_FULL_COMPLETION.length}) or the status text.`,
  )
  if (raw == null) return null
  const t = raw.trim()
  const n = parseInt(t, 10)
  if (t === String(n) && n >= 1 && n <= STATUSES_BELOW_FULL_COMPLETION.length) {
    return STATUSES_BELOW_FULL_COMPLETION[n - 1]!
  }
  if (STATUSES_BELOW_FULL_COMPLETION.includes(t as TaskStatus)) return t as TaskStatus
  window.alert('Unrecognized choice.')
  return null
}

function save() {
  const doc = store.doc
  if (!doc || !props.taskId) return
  const tBefore = doc.tasks.find((x) => x.id === props.taskId)
  if (!tBefore) {
    close()
    return
  }

  const oldPct = tBefore.completionPercent
  let newPct = Math.round(Number(draft.value.completionPercent))
  if (!Number.isFinite(newPct)) newPct = 0
  newPct = Math.min(100, Math.max(0, newPct))

  let status = draft.value.status
  let extraBlockedOnSave: TaskNote | null = null

  if (newPct === 100 && oldPct < 100) {
    status = 'done'
  } else if (oldPct === 100 && newPct < 100) {
    const next = promptStatusAfterDroppingFromFullCompletion()
    if (next == null) return
    status = next
    if (next === 'blocked') {
      const br = window.prompt('Why is this task blocked? (required)')
      if (br == null || !br.trim()) return
      extraBlockedOnSave = {
        id: createId('block'),
        createdAt: new Date().toISOString(),
        body: br.trim(),
      }
    }
  }

  if (status === 'blocked' && !draft.value.blockedNotes.some((n) => n.body?.trim()) && !extraBlockedOnSave) {
    window.alert('Add at least one blocked note in the Blocked notes section, or change status.')
    return
  }

  if (draft.value.atRisk && !draft.value.riskNote.trim()) {
    window.alert('Enter a risk note or turn off At risk.')
    return
  }

  const deps = parseTaskDependenciesFromRaw(props.taskId, draft.value.dependenciesText)
  const startRaw = draft.value.startDate.trim()
  const endRaw = draft.value.endDate.trim()

  store.patch((d) => {
    const t = d.tasks.find((x) => x.id === props.taskId)
    if (!t) return

    t.title = draft.value.title.trim() || t.title
    t.bucketId = draft.value.bucketId
    t.ownerId = draft.value.ownerId === '' ? null : draft.value.ownerId
    t.supportedByPersonIds = [...draft.value.supportedByPersonIds]
    t.status = status
    t.completionPercent = newPct
    t.dependencies = deps
    t.description = draft.value.description
    t.notes = draft.value.notes.map((n) => ({ ...n }))
    t.blockedNotes = draft.value.blockedNotes.map((n) => ({ ...n }))
    if (extraBlockedOnSave) {
      if (!t.blockedNotes) t.blockedNotes = []
      t.blockedNotes.push(extraBlockedOnSave)
    }

    t.atRisk = draft.value.atRisk
    t.riskNote = draft.value.atRisk ? draft.value.riskNote.trim() : ''

    const dur = Number(draft.value.durationDays)
    t.durationDays = Number.isFinite(dur) && dur > 0 ? dur : null

    const nextDates = normalizeTaskManualDates(d, t, {
      startDate: startRaw === '' ? null : startRaw,
      endDate: endRaw === '' ? null : endRaw,
    })
    t.startDate = nextDates.startDate
    t.endDate = nextDates.endDate
    t.durationDays = nextDates.durationDays

    applyScheduleCascadeToSuccessors(d, props.taskId)
  })

  close()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && taskId"
      class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-task-edit-title"
      @click.self="close"
    >
      <div
        class="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl ring-1 ring-slate-900/5"
        @click.stop
      >
        <h3 id="board-task-edit-title" class="text-base font-semibold text-slate-900">Edit task</h3>
        <p class="mt-0.5 font-mono text-[11px] text-slate-400">{{ taskId }}</p>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label class="block sm:col-span-2">
            <span class="text-xs font-medium text-slate-500">Title</span>
            <input
              v-model="draft.title"
              type="text"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            />
          </label>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Bucket</span>
            <select
              v-model="draft.bucketId"
              class="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            >
              <option v-for="b in buckets" :key="b.id" :value="b.id">{{ b.name }}</option>
            </select>
          </label>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Owner</span>
            <select
              v-model="draft.ownerId"
              class="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            >
              <option value="">Unassigned</option>
              <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </label>

          <div class="sm:col-span-2">
            <span class="text-xs font-medium text-slate-500">Supported by</span>
            <div class="mt-2 flex flex-wrap gap-3">
              <label
                v-for="p in people"
                :key="'sup-' + p.id"
                class="flex cursor-pointer items-center gap-2 text-sm text-slate-700"
              >
                <input
                  type="checkbox"
                  class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                  :checked="draft.supportedByPersonIds.includes(p.id)"
                  @change="
                    toggleSupported(p.id, ($event.target as HTMLInputElement).checked)
                  "
                />
                {{ p.name }}
              </label>
              <span v-if="people.length === 0" class="text-sm text-slate-400">No people in project.</span>
            </div>
          </div>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Status</span>
            <select
              v-model="draft.status"
              class="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm capitalize shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            >
              <option v-for="s in statuses" :key="s" :value="s">{{ s.replace('-', ' ') }}</option>
            </select>
          </label>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Complete %</span>
            <input
              v-model.number="draft.completionPercent"
              type="number"
              min="0"
              max="100"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            />
          </label>

          <div class="block sm:col-span-2 rounded-lg border border-slate-100 bg-slate-50/50 p-3">
            <label class="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                v-model="draft.atRisk"
                type="checkbox"
                class="rounded border-slate-300 text-red-600 focus:ring-red-500/30"
              />
              At risk
            </label>
            <textarea
              v-if="draft.atRisk"
              v-model="draft.riskNote"
              rows="2"
              class="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="Describe the risk…"
            />
          </div>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Duration (days)</span>
            <input
              v-model="draft.durationDays"
              type="number"
              min="1"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="Optional"
            />
          </label>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">Start date</span>
            <input
              v-model="draft.startDate"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            />
          </label>

          <label class="block">
            <span class="text-xs font-medium text-slate-500">End date</span>
            <input
              v-model="draft.endDate"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
            />
          </label>

          <label class="block sm:col-span-2">
            <span class="text-xs font-medium text-slate-500">Dependencies</span>
            <input
              v-model="draft.dependenciesText"
              type="text"
              class="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="task:id, bucket:id (comma-separated)"
            />
          </label>
        </div>

        <div class="mt-4 border-t border-slate-100 pt-4">
          <span class="text-xs font-medium text-slate-500">Description</span>
          <div class="mt-2 rounded-lg border border-slate-200 p-1">
            <TaskDescriptionEditor
              v-if="open"
              :key="taskId"
              comfortable
              :model-value="draft.description"
              @update:model-value="(v) => (draft.description = v)"
            />
          </div>
        </div>

        <div class="mt-4 border-t border-slate-100 pt-4">
          <span class="text-xs font-medium text-slate-500">Blocked notes</span>
          <p class="mt-0.5 text-xs text-slate-400">
            Required when status is Blocked. Each entry is saved with date and time.
          </p>
          <ul
            v-if="sortedDraftBlockedNotes.length"
            class="mt-2 max-h-36 space-y-2 overflow-y-auto rounded-lg border border-red-100 bg-red-50/40 p-2"
          >
            <li v-for="n in sortedDraftBlockedNotes" :key="n.id" class="text-xs text-red-950">
              <span class="font-mono text-[10px] text-red-700/80">{{ n.createdAt.slice(0, 19) }}</span>
              <div class="mt-0.5 whitespace-pre-wrap">{{ n.body }}</div>
            </li>
          </ul>
          <div v-if="draft.status === 'blocked'" class="mt-2 flex gap-2">
            <input
              v-model="newBlockedNoteBody"
              type="text"
              class="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="Why is it blocked?"
              @keydown.enter.prevent="addDraftBlockedNote"
            />
            <button
              type="button"
              class="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              @click="addDraftBlockedNote"
            >
              Add
            </button>
          </div>
        </div>

        <div class="mt-4 border-t border-slate-100 pt-4">
          <span class="text-xs font-medium text-slate-500">Notes</span>
          <p class="mt-0.5 text-xs text-slate-400">Newest first. Append-only from this form.</p>
          <ul v-if="sortedDraftNotes.length" class="mt-2 max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/80 p-2">
            <li v-for="n in sortedDraftNotes" :key="n.id" class="text-xs text-slate-700">
              <span class="font-mono text-[10px] text-slate-400">{{ n.createdAt.slice(0, 19) }}</span>
              <div class="mt-0.5 whitespace-pre-wrap">{{ n.body }}</div>
            </li>
          </ul>
          <div class="mt-2 flex gap-2">
            <input
              v-model="newNoteBody"
              type="text"
              class="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/20"
              placeholder="Add a note…"
              @keydown.enter.prevent="addDraftNote"
            />
            <button
              type="button"
              class="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              @click="addDraftNote"
            >
              Add
            </button>
          </div>
        </div>

        <div class="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            @click="close"
          >
            Cancel
          </button>
          <button
            type="button"
            class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            @click="save"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
