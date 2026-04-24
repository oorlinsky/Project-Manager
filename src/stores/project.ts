import { defineStore } from 'pinia'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { parseProjectFile, type ProjectFile, type Task } from '@/lib/schema'
import { createEmptyProject } from '@/lib/sampleProject'
import { computeSchedule, type ScheduleResult } from '@/lib/schedule'
import { computeHealth, type HealthColor } from '@/lib/health'
import {
  writeProjectJson,
  readProjectJson,
  pickProjectDirectory,
  downloadJson,
} from '@/lib/persistence'
import { isBehindTarget } from '@/lib/schedule'
import { alignFinishToTarget, shiftProjectByDelta } from '@/lib/rebase'
import { createId } from '@/lib/ids'

const AUTOSAVE_MS = 400

function touchUpdated(doc: ProjectFile): ProjectFile {
  return {
    ...doc,
    project: { ...doc.project, updatedAt: new Date().toISOString() },
  }
}

/** Keep tasks[] ordered by bucket list, then stable within bucket. */
function normalizeTaskOrder(d: ProjectFile) {
  const bucketPos = new Map(d.buckets.map((b, i) => [b.id, i]))
  const oldIx = new Map(d.tasks.map((t, i) => [t.id, i]))
  d.tasks.sort((a, b) => {
    const pa = bucketPos.get(a.bucketId) ?? 999
    const pb = bucketPos.get(b.bucketId) ?? 999
    if (pa !== pb) return pa - pb
    return (oldIx.get(a.id) ?? 0) - (oldIx.get(b.id) ?? 0)
  })
}

function stripDependenciesToRemoved(
  d: ProjectFile,
  removedTaskIds: Set<string>,
  removedBucketIds: Set<string>,
) {
  for (const t of d.tasks) {
    t.dependencies = t.dependencies.filter((dep) => {
      if (dep.predecessorType === 'task' && removedTaskIds.has(dep.predecessorId)) return false
      if (dep.predecessorType === 'bucket' && removedBucketIds.has(dep.predecessorId)) return false
      return true
    })
  }
}

function taskInsertionIndex(
  d: ProjectFile,
  bucketId: string,
  mode: { beforeTaskId: string } | { afterTaskId: string } | 'bucket_first' | 'bucket_last',
): number {
  normalizeTaskOrder(d)
  const bi = d.buckets.findIndex((x) => x.id === bucketId)
  if (bi < 0) return d.tasks.length

  if (typeof mode === 'object' && 'beforeTaskId' in mode) {
    const j = d.tasks.findIndex((t) => t.id === mode.beforeTaskId)
    return j < 0 ? d.tasks.length : j
  }
  if (typeof mode === 'object' && 'afterTaskId' in mode) {
    const j = d.tasks.findIndex((t) => t.id === mode.afterTaskId)
    return j < 0 ? d.tasks.length : j + 1
  }
  if (mode === 'bucket_first') {
    const j = d.tasks.findIndex((t) => t.bucketId === bucketId)
    if (j >= 0) return j
    let insert = 0
    for (let k = 0; k < bi; k++) {
      const bid = d.buckets[k]!.id
      for (let i = 0; i < d.tasks.length; i++) {
        if (d.tasks[i]!.bucketId === bid) insert = i + 1
      }
    }
    return insert
  }
  let last = -1
  for (let i = 0; i < d.tasks.length; i++) {
    if (d.tasks[i]!.bucketId === bucketId) last = i
  }
  if (last >= 0) return last + 1
  return taskInsertionIndex(d, bucketId, 'bucket_first')
}

/** Rebuild tasks[] in bucket order using per-bucket task lists. */
function newTaskPayload(d: ProjectFile, bucketId: string): Task {
  const owner = d.people[0]?.id ?? null
  return {
    id: createId('task'),
    title: 'New task',
    description: '',
    bucketId,
    ownerId: owner,
    supportedByPersonIds: [],
    status: 'new',
    blockedNotes: [],
    completionPercent: 0,
    durationDays: 1,
    startDate: null,
    endDate: null,
    dependencies: [],
    notes: [],
    atRisk: false,
    riskNote: '',
  }
}

export const useProjectStore = defineStore('project', () => {
  /** Deep ref so Pinia + route views reliably re-render when a project is loaded or replaced. */
  const doc = ref<ProjectFile | null>(null)
  const directoryHandle = shallowRef<FileSystemDirectoryHandle | null>(null)
  const dirty = ref(false)
  const saving = ref(false)
  const saveError = ref<string | null>(null)
  const lastSavedAt = ref<Date | null>(null)
  /** Bumped when switching projects so route views remount and pick up the new doc. */
  const layoutEpoch = ref(0)
  let autosaveTimer: ReturnType<typeof setTimeout> | null = null

  function bumpLayoutEpoch() {
    layoutEpoch.value++
  }

  const schedule = computed<ScheduleResult | null>(() => {
    const d = doc.value
    if (!d) return null
    try {
      return computeSchedule(d)
    } catch (e) {
      console.warn('[project] computeSchedule failed', e)
      const day = d.project.createdAt.slice(0, 10) || '1970-01-01'
      return {
        tasks: new Map(),
        bucketRollup: new Map(),
        projectFinish: day,
        hasCycle: true,
        cycleNodes: [],
      }
    }
  })

  /** RYG vs target + blocked; null only when no project loaded. */
  const health = computed<HealthColor | null>(() => {
    const d = doc.value
    const s = schedule.value
    if (!d || !s) return null
    return computeHealth(d, s)
  })

  const canPersist = computed(() => {
    if (!doc.value) return false
    if (schedule.value?.hasCycle) return false
    return true
  })

  const delayContributorIds = computed(() => {
    const d = doc.value
    const s = schedule.value
    if (!d || !s || s.hasCycle) return new Set<string>()
    if (!d.project.targetDate) return new Set<string>()
    if (!isBehindTarget(d, s.projectFinish)) return new Set<string>()
    const ids = new Set<string>()
    for (const t of d.tasks) {
      const sc = s.tasks.get(t.id)
      if (sc?.onCriticalPath) ids.add(t.id)
    }
    return ids
  })

  function replaceDocument(next: ProjectFile, markDirty = true) {
    doc.value = touchUpdated(parseProjectFile(next))
    if (markDirty) dirty.value = true
    queueAutosave()
  }

  function newLocalProject(name?: string) {
    directoryHandle.value = null
    lastSavedAt.value = null
    replaceDocument(createEmptyProject(name), true)
    dirty.value = true
    saveError.value = null
    void nextTick(() => bumpLayoutEpoch())
  }

  async function openDirectoryAndLoad() {
    const dir = await pickProjectDirectory()
    if (!dir) return
    try {
      const text = await readProjectJson(dir)
      const parsed = parseProjectFile(JSON.parse(text))
      directoryHandle.value = dir
      doc.value = parsed
      dirty.value = false
      saveError.value = null
      lastSavedAt.value = new Date()
      await nextTick()
      bumpLayoutEpoch()
    } catch (e) {
      saveError.value = e instanceof Error ? e.message : 'Failed to open project'
    }
  }

  function importFromJsonText(text: string) {
    const parsed = parseProjectFile(JSON.parse(text))
    directoryHandle.value = null
    doc.value = parsed
    dirty.value = true
    saveError.value = null
    lastSavedAt.value = null
    void nextTick(() => bumpLayoutEpoch())
  }

  function exportDownload() {
    if (!doc.value) return
    const name = `${doc.value.project.name.replace(/\s+/g, '-') || 'project'}.json`
    downloadJson(name, JSON.stringify(doc.value, null, 2))
  }

  async function saveNow(): Promise<boolean> {
    if (!doc.value) return false
    if (!canPersist.value) {
      saveError.value = 'Fix circular dependencies before saving.'
      return false
    }
    const serialized = JSON.stringify(doc.value, null, 2)
    saving.value = true
    saveError.value = null
    try {
      if (!directoryHandle.value) {
        saveError.value = 'No project folder connected. Use “Connect folder” or Export JSON.'
        return false
      }
      await writeProjectJson(directoryHandle.value, serialized)
      dirty.value = false
      lastSavedAt.value = new Date()
      return true
    } catch (e) {
      saveError.value = e instanceof Error ? e.message : 'Save failed'
      return false
    } finally {
      saving.value = false
    }
  }

  function queueAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer)
    autosaveTimer = setTimeout(() => {
      autosaveTimer = null
      if (directoryHandle.value) void saveNow()
    }, AUTOSAVE_MS)
  }

  async function connectFolderForSave() {
    const dir = await pickProjectDirectory()
    if (!dir) return
    directoryHandle.value = dir
    await saveNow()
  }

  function patch(mut: (d: ProjectFile) => void) {
    if (!doc.value) return
    const clone = parseProjectFile(JSON.parse(JSON.stringify(doc.value)))
    mut(clone)
    replaceDocument(clone, true)
  }

  function applyShiftDays(delta: number) {
    if (!doc.value) return
    replaceDocument(shiftProjectByDelta(doc.value, delta), true)
  }

  function applyAlignToTarget(): string | null {
    if (!doc.value || !schedule.value) return 'No project loaded'
    const r = alignFinishToTarget(doc.value, schedule.value)
    if (!r.ok) return r.error
    replaceDocument(r.doc, true)
    return null
  }

  function addTask() {
    patch((d) => {
      const b = d.buckets[0]
      if (!b) return
      const idx = taskInsertionIndex(d, b.id, 'bucket_last')
      d.tasks.splice(idx, 0, newTaskPayload(d, b.id))
      normalizeTaskOrder(d)
    })
  }

  type InsertTaskPayload =
    | { type: 'before_task'; taskId: string }
    | { type: 'after_task'; taskId: string }
    | { type: 'bucket_first'; bucketId: string }
    | { type: 'bucket_last'; bucketId: string }

  function insertTaskNear(payload: InsertTaskPayload) {
    patch((d) => {
      let bucketId: string
      let idx: number
      if (payload.type === 'before_task') {
        const t = d.tasks.find((x) => x.id === payload.taskId)
        if (!t) return
        bucketId = t.bucketId
        idx = taskInsertionIndex(d, bucketId, { beforeTaskId: payload.taskId })
      } else if (payload.type === 'after_task') {
        const t = d.tasks.find((x) => x.id === payload.taskId)
        if (!t) return
        bucketId = t.bucketId
        idx = taskInsertionIndex(d, bucketId, { afterTaskId: payload.taskId })
      } else if (payload.type === 'bucket_first') {
        bucketId = payload.bucketId
        if (!d.buckets.some((b) => b.id === bucketId)) return
        idx = taskInsertionIndex(d, bucketId, 'bucket_first')
      } else {
        bucketId = payload.bucketId
        if (!d.buckets.some((b) => b.id === bucketId)) return
        idx = taskInsertionIndex(d, bucketId, 'bucket_last')
      }
      d.tasks.splice(idx, 0, newTaskPayload(d, bucketId))
      normalizeTaskOrder(d)
    })
  }

  function insertBucketNear(payload: { type: 'before' | 'after'; anchorBucketId: string }) {
    patch((d) => {
      const ix = d.buckets.findIndex((b) => b.id === payload.anchorBucketId)
      if (ix < 0) return
      const insert = payload.type === 'before' ? ix : ix + 1
      d.buckets.splice(insert, 0, {
        id: createId('bucket'),
        name: `Bucket ${d.buckets.length + 1}`,
        anchorDate: null,
      })
    })
  }

  function removeTask(taskId: string) {
    patch((d) => {
      const ix = d.tasks.findIndex((t) => t.id === taskId)
      if (ix < 0) return
      d.tasks.splice(ix, 1)
      stripDependenciesToRemoved(d, new Set([taskId]), new Set())
    })
  }

  /** Removes the bucket and every task in it. No-op if it is the only bucket. */
  function removeBucketAndTasks(bucketId: string) {
    patch((d) => {
      if (d.buckets.length <= 1) return
      const bix = d.buckets.findIndex((b) => b.id === bucketId)
      if (bix < 0) return
      const removedTaskIds = new Set(
        d.tasks.filter((t) => t.bucketId === bucketId).map((t) => t.id),
      )
      d.tasks = d.tasks.filter((t) => t.bucketId !== bucketId)
      d.buckets.splice(bix, 1)
      stripDependenciesToRemoved(d, removedTaskIds, new Set([bucketId]))
      normalizeTaskOrder(d)
    })
  }

  function addBucket() {
    patch((d) => {
      d.buckets.push({
        id: createId('bucket'),
        name: `Bucket ${d.buckets.length + 1}`,
        anchorDate: null,
      })
    })
  }

  function addPerson(name?: string | null) {
    patch((d) => {
      const trimmed = (name ?? '').trim()
      const fallback = `Person ${d.people.length + 1}`
      d.people.push({
        id: createId('person'),
        name: trimmed.length > 0 ? trimmed : fallback,
      })
    })
  }

  function personHasTaskAssignments(personId: string): boolean {
    const d = doc.value
    if (!d) return false
    return d.tasks.some(
      (t) =>
        t.ownerId === personId ||
        t.supportedByPersonIds.some((id) => id === personId),
    )
  }

  /** Returns an error message if the person could not be removed; otherwise null. */
  function removePerson(personId: string): string | null {
    if (!doc.value) return 'No project loaded.'
    if (personHasTaskAssignments(personId)) {
      return 'This person is assigned to one or more tasks (as owner or supporter). Unassign them first.'
    }
    patch((d) => {
      const ix = d.people.findIndex((p) => p.id === personId)
      if (ix >= 0) d.people.splice(ix, 1)
    })
    return null
  }

  return {
    doc,
    directoryHandle,
    dirty,
    saving,
    saveError,
    lastSavedAt,
    layoutEpoch,
    schedule,
    health,
    canPersist,
    delayContributorIds,
    replaceDocument,
    newLocalProject,
    openDirectoryAndLoad,
    importFromJsonText,
    exportDownload,
    saveNow,
    patch,
    applyShiftDays,
    applyAlignToTarget,
    connectFolderForSave,
    addTask,
    addBucket,
    addPerson,
    personHasTaskAssignments,
    removePerson,
    insertTaskNear,
    insertBucketNear,
    removeTask,
    removeBucketAndTasks,
  }
})
