import { parseISO } from 'date-fns'
import type { ProjectFile } from './schema'
import type { ScheduleResult } from './schedule'

export function buildPastDueReport(doc: ProjectFile, schedule: ScheduleResult): string {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const lines: string[] = ['Past-due tasks (effective end before today, not done)', '---']
  const people = new Map(doc.people.map((p) => [p.id, p.name]))
  const buckets = new Map(doc.buckets.map((b) => [b.id, b.name]))
  for (const t of doc.tasks) {
    if (t.status === 'done') continue
    const s = schedule.tasks.get(t.id)
    if (!s) continue
    const ef = parseISO(s.ef)
    if (ef >= today) continue
    const owner = t.ownerId ? people.get(t.ownerId) ?? t.ownerId : '(unassigned)'
    lines.push(
      [
        `- ${t.title}`,
        `  id: ${t.id}`,
        `  owner: ${owner}`,
        `  bucket: ${buckets.get(t.bucketId) ?? t.bucketId}`,
        `  effective end: ${s.ef}`,
        `  status: ${t.status}`,
        t.blockedNote ? `  blocked note: ${t.blockedNote}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
  }
  if (lines.length === 2) lines.push('(none)')
  return lines.join('\n')
}
