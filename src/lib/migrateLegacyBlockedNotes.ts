/**
 * Mutates parsed JSON before Zod: legacy `blockedNote` string becomes `blockedNotes[]`.
 */
export function migrateLegacyBlockedNotes(data: unknown): void {
  if (!data || typeof data !== 'object') return
  const tasks = (data as Record<string, unknown>).tasks
  if (!Array.isArray(tasks)) return
  for (const raw of tasks) {
    if (!raw || typeof raw !== 'object') continue
    const t = raw as Record<string, unknown>
    if (!Array.isArray(t.blockedNotes)) t.blockedNotes = []
    const notes = t.blockedNotes as unknown[]
    if (notes.length > 0) continue
    const bn = t.blockedNote
    if (typeof bn === 'string' && bn.trim()) {
      t.blockedNotes = [
        {
          id: `blocked_legacy_${Math.random().toString(36).slice(2, 11)}`,
          createdAt: new Date().toISOString(),
          body: bn.trim(),
        },
      ]
    }
  }
}
