import { min as minDate, parseISO, format, startOfDay, addDays } from 'date-fns'
import type { ProjectFile, Task } from './schema'

const ISO = (d: Date) => format(d, 'yyyy-MM-dd')

function isWeekendDate(d: Date): boolean {
  const dow = d.getDay()
  return dow === 0 || dow === 6
}

/** First Mon–Fri on or after `d` (calendar day). */
function snapStartToBusinessDay(d: Date): Date {
  let x = startOfDay(d)
  while (isWeekendDate(x)) x = addDays(x, 1)
  return x
}

/**
 * Map a CPM day index to a calendar date when indices count business days from `anchor`.
 * Index 0 is `anchor`; each +1 moves to the next weekday.
 */
function businessIndexToDate(anchor: Date, index: number): Date {
  let d = startOfDay(anchor)
  let i = 0
  while (i < index) {
    d = addDays(d, 1)
    if (!isWeekendDate(d)) i++
  }
  return d
}

/** Inclusive count of Mon–Fri days from start through end (both ends inclusive). */
function inclusiveBusinessDaysBetween(start: Date, end: Date): number {
  let a = startOfDay(start)
  const b = startOfDay(end)
  if (a > b) return 1
  let n = 0
  while (a <= b) {
    if (!isWeekendDate(a)) n++
    a = addDays(a, 1)
  }
  return Math.max(1, n)
}

export interface ScheduledTask {
  taskId: string
  es: string
  ef: string
  ls: string
  lf: string
  slackDays: number
  onCriticalPath: boolean
}

export interface ScheduleResult {
  tasks: Map<string, ScheduledTask>
  /** Synthetic bucket rollup from scheduled tasks */
  bucketRollup: Map<string, { start: string; end: string }>
  projectFinish: string
  hasCycle: boolean
  cycleNodes: string[]
}

function taskDurationDays(t: Task, businessOnly: boolean): number {
  if (t.durationDays != null && t.durationDays > 0) return t.durationDays
  if (t.startDate && t.endDate) {
    const a = parseISO(t.startDate)
    const b = parseISO(t.endDate)
    if (businessOnly) return inclusiveBusinessDaysBetween(a, b)
    const diff = Math.round((b.getTime() - a.getTime()) / 86400000) + 1
    return Math.max(1, diff)
  }
  return 1
}

function projectCalendarStart(doc: ProjectFile): Date {
  const anchors = doc.buckets.map((b) => b.anchorDate).filter(Boolean) as string[]
  const fromBuckets = anchors.length ? minDate(anchors.map((a) => parseISO(a))) : null
  const fromCreated = parseISO(doc.project.createdAt.slice(0, 10))
  return minDate([fromBuckets ?? fromCreated, fromCreated])
}

/** Build expanded DAG: task nodes + milestone per bucket with deps */
function buildExpandedEdges(doc: ProjectFile): {
  nodes: Set<string>
  edges: [string, string][] // u -> v means v depends on u (u before v)
  taskNodes: Set<string>
  milestoneByBucket: Map<string, string>
} {
  const milestoneByBucket = new Map<string, string>()
  for (const b of doc.buckets) {
    milestoneByBucket.set(b.id, `__milestone_${b.id}`)
  }
  const edges: [string, string][] = []
  const taskNodes = new Set(doc.tasks.map((t) => t.id))
  const nodes = new Set<string>([...taskNodes, ...milestoneByBucket.values()])

  for (const b of doc.buckets) {
    const m = milestoneByBucket.get(b.id)!
    for (const t of doc.tasks.filter((x) => x.bucketId === b.id)) {
      edges.push([t.id, m])
    }
  }

  for (const t of doc.tasks) {
    for (const d of t.dependencies) {
      if (d.predecessorType === 'task') {
        // Ignore dangling task ids so graph ops never throw and bogus deps do not create false cycles.
        if (taskNodes.has(d.predecessorId)) edges.push([d.predecessorId, t.id])
      } else {
        const m = milestoneByBucket.get(d.predecessorId)
        if (m) edges.push([m, t.id])
      }
    }
  }

  return { nodes, edges, taskNodes, milestoneByBucket }
}

function detectCycle(
  nodes: string[],
  edges: [string, string][],
): { acyclic: boolean; cycle: string[] } {
  const adj = new Map<string, string[]>()
  const indeg = new Map<string, number>()
  for (const n of nodes) {
    adj.set(n, [])
    indeg.set(n, 0)
  }
  for (const [u, v] of edges) {
    adj.get(u)!.push(v)
    indeg.set(v, (indeg.get(v) ?? 0) + 1)
  }
  const q: string[] = []
  for (const n of nodes) if (indeg.get(n) === 0) q.push(n)
  const order: string[] = []
  while (q.length) {
    const u = q.shift()!
    order.push(u)
    for (const v of adj.get(u) ?? []) {
      indeg.set(v, (indeg.get(v) ?? 0) - 1)
      if (indeg.get(v) === 0) q.push(v)
    }
  }
  if (order.length !== nodes.length) {
    const remaining = new Set(nodes.filter((n) => !order.includes(n)))
    return { acyclic: false, cycle: [...remaining].slice(0, 12) }
  }
  return { acyclic: true, cycle: [] }
}

/** Forward pass: ES/EF in day indices from origin */
export function computeSchedule(doc: ProjectFile): ScheduleResult {
  const businessOnly = doc.project.scheduleBusinessDaysOnly === true
  const calendarOrigin = startOfDay(projectCalendarStart(doc))
  const scheduleOrigin = businessOnly ? snapStartToBusinessDay(calendarOrigin) : calendarOrigin

  const indexToIso = (idx: number) =>
    businessOnly ? ISO(businessIndexToDate(scheduleOrigin, idx)) : ISO(addDays(scheduleOrigin, idx))

  const empty: ScheduleResult = {
    tasks: new Map(),
    bucketRollup: new Map(),
    projectFinish: indexToIso(0),
    hasCycle: false,
    cycleNodes: [],
  }

  const { nodes, edges, milestoneByBucket } = buildExpandedEdges(doc)
  const nodeList = [...nodes]
  const { acyclic, cycle } = detectCycle(nodeList, edges)
  if (!acyclic) {
    return { ...empty, hasCycle: true, cycleNodes: cycle }
  }

  const duration = new Map<string, number>()
  const isMilestone = new Map<string, boolean>()
  for (const t of doc.tasks) {
    duration.set(t.id, taskDurationDays(t, businessOnly))
    isMilestone.set(t.id, false)
  }
  for (const [, m] of milestoneByBucket) {
    duration.set(m, 0)
    isMilestone.set(m, true)
  }

  const topo: string[] = []
  {
    const adj = new Map<string, string[]>()
    const indeg = new Map<string, number>()
    for (const n of nodeList) {
      adj.set(n, [])
      indeg.set(n, 0)
    }
    for (const [u, v] of edges) {
      adj.get(u)!.push(v)
      indeg.set(v, (indeg.get(v) ?? 0) + 1)
    }
    const q: string[] = []
    for (const n of nodeList) if (indeg.get(n) === 0) q.push(n)
    while (q.length) {
      const u = q.shift()!
      topo.push(u)
      for (const v of adj.get(u) ?? []) {
        indeg.set(v, (indeg.get(v) ?? 0) - 1)
        if (indeg.get(v) === 0) q.push(v)
      }
    }
  }

  const esDay = new Map<string, number>()
  const efDay = new Map<string, number>()

  const predList = new Map<string, string[]>()
  for (const n of nodeList) predList.set(n, [])
  for (const [u, v] of edges) predList.get(v)!.push(u)

  for (let iter = 0; iter < nodeList.length + 5; iter++) {
    let changed = false
    for (const n of topo) {
      const preds = predList.get(n) ?? []
      let es = 0
      if (preds.length === 0) {
        es = 0
      } else {
        let m = -Infinity
        for (const p of preds) {
          const pEf = efDay.get(p)
          if (pEf === undefined) {
            m = Infinity
            break
          }
          // task -> milestone: same-day rollup (lag 0). milestone -> task: FS+1 (lag 1). task -> task: FS+1
          const lag = isMilestone.get(n) ? 0 : 1
          m = Math.max(m, pEf + lag)
        }
        es = m === Infinity || m === -Infinity ? 0 : m
      }
      const d = duration.get(n) ?? 1
      const ef = es + Math.max(0, d - 1)
      if (esDay.get(n) !== es || efDay.get(n) !== ef) {
        esDay.set(n, es)
        efDay.set(n, ef)
        changed = true
      }
    }
    if (!changed) break
  }

  // Project horizon for backward pass: max early finish only. Padding the horizon
  // would inflate late dates and slack, so no task would appear on the critical path.
  const horizon = Math.max(
    0,
    ...doc.tasks.map((t) => efDay.get(t.id) ?? 0),
    ...[...milestoneByBucket.values()].map((m) => efDay.get(m) ?? 0),
  )

  const lfDay = new Map<string, number>()
  const lsDay = new Map<string, number>()
  for (const n of nodeList) {
    lfDay.set(n, horizon)
    lsDay.set(n, horizon)
  }

  const succList = new Map<string, string[]>()
  for (const n of nodeList) succList.set(n, [])
  for (const [u, v] of edges) succList.get(u)!.push(v)

  const revTopo = [...topo].reverse()
  for (let iter = 0; iter < nodeList.length + 5; iter++) {
    let changed = false
    for (const n of revTopo) {
      const succs = succList.get(n) ?? []
      let lf = horizon
      if (succs.length) {
        lf = Infinity
        for (const s of succs) {
          const sLs = lsDay.get(s)
          if (sLs === undefined) {
            lf = horizon
            break
          }
          const lag = isMilestone.get(s) ? 0 : 1
          lf = Math.min(lf, sLs - lag)
        }
        if (!Number.isFinite(lf)) lf = horizon
      }
      const d = duration.get(n) ?? 1
      const ls = lf - Math.max(0, d - 1)
      if (lfDay.get(n) !== lf || lsDay.get(n) !== ls) {
        lfDay.set(n, lf)
        lsDay.set(n, ls)
        changed = true
      }
    }
    if (!changed) break
  }

  const tasks = new Map<string, ScheduledTask>()
  let maxEf = 0
  for (const t of doc.tasks) {
    const es = esDay.get(t.id) ?? 0
    const ef = efDay.get(t.id) ?? es
    maxEf = Math.max(maxEf, ef)
    const ls = lsDay.get(t.id) ?? 0
    const lf = lfDay.get(t.id) ?? horizon
    const slack = Math.max(0, ls - es)
    const onCriticalPath = slack === 0
    tasks.set(t.id, {
      taskId: t.id,
      es: indexToIso(es),
      ef: indexToIso(ef),
      ls: indexToIso(ls),
      lf: indexToIso(lf),
      slackDays: slack,
      onCriticalPath,
    })
  }

  const bucketRollup = new Map<string, { start: string; end: string }>()
  for (const b of doc.buckets) {
    const m = milestoneByBucket.get(b.id)!
    const es = esDay.get(m) ?? 0
    const ef = efDay.get(m) ?? es
    bucketRollup.set(b.id, {
      start: indexToIso(es),
      end: indexToIso(ef),
    })
  }

  const projectFinish = indexToIso(maxEf)

  return {
    tasks,
    bucketRollup,
    projectFinish,
    hasCycle: false,
    cycleNodes: [],
  }
}

export function isBehindTarget(doc: ProjectFile, projectFinish: string): boolean {
  if (!doc.project.targetDate) return false
  return parseISO(projectFinish) > parseISO(doc.project.targetDate)
}
