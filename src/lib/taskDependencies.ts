import type { Dependency } from './schema'

export function formatTaskDependencies(deps: Dependency[]): string {
  return deps.map((d) => `${d.predecessorType}:${d.predecessorId}`).join(', ')
}

/** Comma-separated deps: `task:id`, `bucket:id`, or bare `id` (treated as task). Skips self-deps (may alert once). */
export function parseTaskDependenciesFromRaw(taskId: string, raw: string): Dependency[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const deps: Dependency[] = []
  const seen = new Set<string>()
  let warnedSelf = false
  for (const p of parts) {
    const idx = p.indexOf(':')
    let type: 'task' | 'bucket'
    let id: string
    if (idx < 1) {
      if (!p) continue
      type = 'task'
      id = p
    } else {
      const t = p.slice(0, idx).trim()
      id = p.slice(idx + 1).trim()
      if (t !== 'task' && t !== 'bucket') continue
      if (!id) continue
      type = t as 'task' | 'bucket'
    }
    if (type === 'task' && id === taskId) {
      if (!warnedSelf) {
        window.alert('A task cannot depend on itself; that entry was skipped.')
        warnedSelf = true
      }
      continue
    }
    const key = `${type}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    deps.push({ predecessorType: type, predecessorId: id })
  }
  return deps
}
