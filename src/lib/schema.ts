import { z } from 'zod'

export const taskStatusSchema = z.enum([
  'new',
  'in-progress',
  'done',
  'blocked',
  'on-hold',
])

export const dependencySchema = z.object({
  predecessorId: z.string(),
  predecessorType: z.enum(['task', 'bucket']),
})

/** One timestamped note on a task (history is `task.notes[]`). */
export const taskNoteSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  body: z.string(),
})

export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().optional(),
  email: z.union([z.string().email(), z.null()]).optional(),
})

export const bucketSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Anchor used for shift/rebase (optional calendar day) */
  anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
})

export const taskSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    /** Rich text as HTML (TipTap: lists, bold, italic, underline). Legacy projects may be plain text. */
    description: z.string().default(''),
    bucketId: z.string(),
    ownerId: z.string().nullable(),
    supportedByPersonIds: z.array(z.string()).default([]),
    status: taskStatusSchema,
    blockedNote: z.string().nullable(),
    /** 0–100; at 100 the table sets status to done when raised from below 100. */
    completionPercent: z.number().int().min(0).max(100).default(0),
    durationDays: z.number().int().positive().nullable(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    dependencies: z.array(dependencySchema).default([]),
    notes: z.array(taskNoteSchema).default([]),
  })
  .superRefine((task, ctx) => {
    if (task.status === 'blocked' && (!task.blockedNote || task.blockedNote.trim() === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'blockedNote is required when status is blocked',
        path: ['blockedNote'],
      })
    }
  })

export const projectMetaSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  /**
   * When true, CPM uses business days only (Mon–Fri): durations and lags skip weekends.
   * When false, each schedule step is one calendar day (legacy behavior).
   */
  scheduleBusinessDaysOnly: z.boolean().default(false),
})

/** Tasks table columns (order for visibility / persistence). */
export const TASKS_TABLE_COLUMN_KEYS = [
  'id',
  'title',
  'ownerId',
  'status',
  'completionPercent',
  'durationDays',
  'es',
  'ef',
  'dependencies',
  'description',
  'notes',
] as const satisfies readonly [string, ...string[]]

export type TasksTableColumnKey = (typeof TASKS_TABLE_COLUMN_KEYS)[number]

export const tasksTableColumnKeySchema = z.enum(TASKS_TABLE_COLUMN_KEYS)

export const projectUiSchema = z.object({
  /** Column keys hidden on the tasks table; omitted keys are shown. */
  tasksTableHiddenColumns: z.array(tasksTableColumnKeySchema).default([]),
})

export const projectFileSchema = z.object({
  schemaVersion: z.literal(1),
  project: projectMetaSchema,
  people: z.array(personSchema),
  buckets: z.array(bucketSchema),
  tasks: z.array(taskSchema),
  ui: projectUiSchema.default({ tasksTableHiddenColumns: [] }),
})

export type ProjectFile = z.infer<typeof projectFileSchema>
export type ProjectUi = z.infer<typeof projectUiSchema>
export type Task = z.infer<typeof taskSchema>
export type Bucket = z.infer<typeof bucketSchema>
export type Person = z.infer<typeof personSchema>
export type TaskStatus = z.infer<typeof taskStatusSchema>
export type Dependency = z.infer<typeof dependencySchema>
export type TaskNote = z.infer<typeof taskNoteSchema>

export function parseProjectFile(data: unknown): ProjectFile {
  return projectFileSchema.parse(data)
}

export function safeParseProjectFile(data: unknown) {
  return projectFileSchema.safeParse(data)
}
