import type { Task, TaskNote } from './schema'

export function latestBlockedNoteBody(task: Task): string {
  const n = task.blockedNotes ?? []
  if (!n.length) return ''
  const sorted = [...n].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return sorted[0]?.body?.trim() ?? ''
}

export function sortedBlockedNotesDesc(task: Task): TaskNote[] {
  return [...(task.blockedNotes ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
