import {
  PLAN_STATUSES,
  type AgentSummary,
  type DevelopmentPlan,
  type PhaseGroup,
  type PlanPriority,
  type PlanSnapshot,
  type PlanStats,
  type PlanStatus,
  type PlanTask,
  type ProjectRef,
} from "./types.ts"

export const DEFAULT_PLAN_TITLE = "Plan de développement"
const MAX_TASKS = 300
const MAX_AGENTS_PER_TASK = 12

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, "_")
}

export function cleanText(value: unknown, maxLength = 500): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength).trimEnd() : trimmed
}

export function normalizeStatus(value: unknown, fallback: PlanStatus = "todo"): PlanStatus {
  if (typeof value !== "string") return fallback
  const key = fold(value)
  if (PLAN_STATUSES.includes(key as PlanStatus)) return key as PlanStatus
  switch (key) {
    case "pending":
    case "a_faire":
    case "afaire":
    case "planned":
    case "planifie":
    case "planifiee":
    case "backlog":
    case "open":
    case "new":
    case "not_started":
    case "à_faire":
      return "todo"
    case "inprogress":
    case "en_cours":
    case "encours":
    case "doing":
    case "wip":
    case "active":
    case "started":
    case "start":
      return "in_progress"
    case "blocked":
    case "bloque":
    case "bloquee":
    case "on_hold":
    case "hold":
    case "waiting":
    case "wait":
    case "en_attente":
    case "stuck":
      return "blocked"
    case "completed":
    case "complete":
    case "termine":
    case "terminee":
    case "finished":
    case "livre":
    case "livree":
    case "fait":
    case "faite":
    case "ok":
    case "success":
      return "done"
    case "canceled":
    case "annule":
    case "annulee":
    case "abandonne":
    case "abandonnee":
    case "dropped":
    case "skip":
    case "skipped":
      return "cancelled"
    default:
      return fallback
  }
}

export function normalizePriority(value: unknown): PlanPriority | undefined {
  if (typeof value !== "string") return undefined
  const key = fold(value)
  if (key === "low" || key === "basse" || key === "bas" || key === "faible" || key === "p3") return "low"
  if (key === "medium" || key === "moyenne" || key === "moyen" || key === "normal" || key === "p2") return "medium"
  if (key === "high" || key === "haute" || key === "haut" || key === "urgent" || key === "critique" || key === "p1") {
    return "high"
  }
  return undefined
}

function cleanAgent(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim().replace(/^@+/, "").trim()
  if (!trimmed) return undefined
  return trimmed.length > 40 ? trimmed.slice(0, 40).trimEnd() : trimmed
}

/** Accepts `agents: ["a", "b"]`, `agents: "a, b"`, `agent: "a"` and falls back to the calling agent. */
export function normalizeAgents(agentsValue: unknown, agentValue: unknown, defaultAgent?: string): string[] {
  const collected: string[] = []
  const push = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) push(item)
      return
    }
    if (typeof value !== "string") return
    for (const part of value.split(",")) {
      const agent = cleanAgent(part)
      if (agent) collected.push(agent)
    }
  }
  push(agentsValue)
  push(agentValue)

  const seen = new Map<string, string>()
  for (const agent of collected) {
    const key = agent.toLowerCase()
    if (!seen.has(key)) seen.set(key, agent)
    if (seen.size >= MAX_AGENTS_PER_TASK) break
  }
  const fallback = cleanAgent(defaultAgent)
  if (seen.size === 0 && fallback) seen.set(fallback.toLowerCase(), fallback)
  return [...seen.values()]
}

export interface NormalizeTaskOptions {
  defaultAgent?: string
}

export function normalizeTask(raw: unknown, index: number, options: NormalizeTaskOptions = {}): PlanTask | undefined {
  const record = asRecord(raw)
  if (!record) return undefined
  const title = cleanText(record.title, 500) ?? cleanText(record.content, 500) ?? cleanText(record.name, 500)
  if (!title) return undefined
  const task: PlanTask = {
    id: cleanText(record.id, 120) ?? `task-${index + 1}`,
    title,
    status: normalizeStatus(record.status),
    agents: normalizeAgents(record.agents, record.agent, options.defaultAgent),
  }
  const notes = cleanText(record.notes, 2000) ?? cleanText(record.description, 2000)
  if (notes) task.notes = notes
  const phase = cleanText(record.phase, 120)
  if (phase) task.phase = phase
  const priority = normalizePriority(record.priority)
  if (priority) task.priority = priority
  return task
}

/** Reserve an id that is not in `used` yet, appending -2, -3… only when necessary. */
function claimUniqueId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 1
  while (used.has(candidate)) {
    suffix += 1
    candidate = `${base}-${suffix}`
  }
  used.add(candidate)
  return candidate
}

export type NormalizePlanResult =
  | { ok: true; plan: DevelopmentPlan }
  | { ok: false; error: string; errors: string[] }

export interface NormalizePlanOptions {
  defaultAgent?: string
  existing?: DevelopmentPlan | null
  project?: ProjectRef
  now?: number
}

/** Normalise the payload of a plan_update call (replace semantics, like todowrite). */
export function normalizePlanInput(input: unknown, options: NormalizePlanOptions = {}): NormalizePlanResult {
  const record = asRecord(input)
  if (!record) return { ok: false, error: "L'entrée doit être un objet.", errors: ["Entrée invalide."] }
  if (!Array.isArray(record.tasks)) {
    return { ok: false, error: "Le champ `tasks` doit être un tableau.", errors: ["`tasks` doit être un tableau."] }
  }
  if (record.tasks.length > MAX_TASKS) {
    return {
      ok: false,
      error: `Trop de tâches (${record.tasks.length}, maximum ${MAX_TASKS}).`,
      errors: [`Maximum ${MAX_TASKS} tâches.`],
    }
  }

  const tasks: PlanTask[] = []
  const errors: string[] = []
  const usedIds = new Set<string>()
  for (let index = 0; index < record.tasks.length; index += 1) {
    const raw = record.tasks[index]
    const task = normalizeTask(raw, index, { defaultAgent: options.defaultAgent })
    if (!task) {
      errors.push(`Tâche ${index + 1} : titre manquant (champ \`title\` obligatoire).`)
      continue
    }
    task.id = claimUniqueId(task.id, usedIds)
    tasks.push(task)
  }
  if (errors.length > 0) {
    return { ok: false, error: errors.join(" "), errors }
  }

  const existing = options.existing ?? null
  const now = options.now ?? Date.now()
  const title = cleanText(record.title, 160) ?? existing?.title ?? DEFAULT_PLAN_TITLE
  const hasSummary = "summary" in record
  const summary = hasSummary ? cleanText(record.summary, 1000) : existing?.summary

  const plan: DevelopmentPlan = {
    version: 1,
    title,
    tasks,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
  if (summary) plan.summary = summary
  const updatedBy = cleanText(record.updatedBy, 80)
  if (updatedBy) plan.updatedBy = updatedBy
  if (options.project?.id) plan.projectID = options.project.id
  if (options.project?.directory) plan.projectDirectory = options.project.directory
  return { ok: true, plan }
}

/** Validate a plan read from plugin storage. */
export function parseStoredPlan(value: unknown): DevelopmentPlan | undefined {
  const record = asRecord(value)
  if (!record || !Array.isArray(record.tasks)) return undefined
  const tasks: PlanTask[] = []
  const usedIds = new Set<string>()
  for (let index = 0; index < record.tasks.length; index += 1) {
    const task = normalizeTask(record.tasks[index], index)
    if (!task) continue
    task.id = claimUniqueId(task.id, usedIds)
    tasks.push(task)
  }
  if (tasks.length === 0) return undefined
  const now = Date.now()
  const plan: DevelopmentPlan = {
    version: 1,
    title: cleanText(record.title, 160) ?? DEFAULT_PLAN_TITLE,
    tasks,
    createdAt: typeof record.createdAt === "number" && Number.isFinite(record.createdAt) ? record.createdAt : now,
    updatedAt: typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : now,
  }
  const summary = cleanText(record.summary, 1000)
  if (summary) plan.summary = summary
  const updatedBy = cleanText(record.updatedBy, 80)
  if (updatedBy) plan.updatedBy = updatedBy
  if (typeof record.projectID === "string") plan.projectID = record.projectID
  if (typeof record.projectDirectory === "string") plan.projectDirectory = record.projectDirectory
  return plan
}

export function emptyStats(): PlanStats {
  return {
    total: 0,
    effectiveTotal: 0,
    done: 0,
    inProgress: 0,
    todo: 0,
    blocked: 0,
    cancelled: 0,
    active: 0,
    remaining: 0,
    progress: 0,
  }
}

export function computeStats(tasks: readonly PlanTask[]): PlanStats {
  const stats = emptyStats()
  stats.total = tasks.length
  for (const task of tasks) {
    switch (task.status) {
      case "done":
        stats.done += 1
        break
      case "in_progress":
        stats.inProgress += 1
        break
      case "blocked":
        stats.blocked += 1
        break
      case "cancelled":
        stats.cancelled += 1
        break
      default:
        stats.todo += 1
    }
  }
  stats.effectiveTotal = stats.total - stats.cancelled
  stats.active = stats.todo + stats.inProgress + stats.blocked
  stats.remaining = stats.active
  stats.progress = stats.effectiveTotal > 0 ? stats.done / stats.effectiveTotal : 0
  return stats
}

export function summarizeAgents(tasks: readonly PlanTask[]): AgentSummary[] {
  const byAgent = new Map<string, AgentSummary>()
  for (const task of tasks) {
    for (const agent of new Set(task.agents)) {
      const key = agent.toLowerCase()
      let summary = byAgent.get(key)
      if (!summary) {
        summary = { name: agent, total: 0, done: 0, active: 0, inProgress: 0, blocked: 0, todo: 0, cancelled: 0 }
        byAgent.set(key, summary)
      }
      summary.total += 1
      switch (task.status) {
        case "done":
          summary.done += 1
          break
        case "in_progress":
          summary.inProgress += 1
          summary.active += 1
          break
        case "blocked":
          summary.blocked += 1
          summary.active += 1
          break
        case "cancelled":
          summary.cancelled += 1
          break
        default:
          summary.todo += 1
          summary.active += 1
      }
    }
  }
  return [...byAgent.values()].sort((a, b) => {
    if (b.active !== a.active) return b.active - a.active
    if (b.total !== a.total) return b.total - a.total
    return a.name.localeCompare(b.name)
  })
}

/** Group tasks by phase, preserving the order in which phases and tasks appear. */
export function groupByPhase(tasks: readonly PlanTask[]): PhaseGroup[] {
  const groups = new Map<string, { phase?: string; tasks: PlanTask[] }>()
  for (const task of tasks) {
    const key = task.phase ?? "\u0000"
    let group = groups.get(key)
    if (!group) {
      group = { phase: task.phase, tasks: [] }
      groups.set(key, group)
    }
    group.tasks.push(task)
  }
  return [...groups.values()].map((group) => ({
    phase: group.phase,
    tasks: group.tasks,
    stats: computeStats(group.tasks),
  }))
}

const STATUS_RANK: Record<PlanStatus, number> = {
  in_progress: 0,
  blocked: 1,
  todo: 2,
  done: 3,
  cancelled: 4,
}

/** Active tasks prioritised for the sidebar: in progress first, then blocked, then todo. */
export function activeTasks(tasks: readonly PlanTask[], limit = 3): PlanTask[] {
  return tasks
    .map((task, index) => ({ task, index, rank: STATUS_RANK[task.status] }))
    .filter((entry) => entry.rank <= 2)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.task)
}

export function snapshotFromPlan(plan: DevelopmentPlan | null, project: ProjectRef, now = Date.now()): PlanSnapshot {
  if (!plan || plan.tasks.length === 0) {
    return {
      version: 1,
      generatedAt: now,
      hasPlan: false,
      plan: null,
      stats: emptyStats(),
      agents: [],
      project,
    }
  }
  return {
    version: 1,
    generatedAt: now,
    hasPlan: true,
    plan,
    stats: computeStats(plan.tasks),
    agents: summarizeAgents(plan.tasks),
    project,
  }
}

export function projectNameFromDirectory(directory: string): string {
  const parts = directory.replace(/[\\/]+$/, "").split(/[\\/]/)
  return parts[parts.length - 1] || directory
}

/**
 * Serialise async mutations (read-modify-write + storage writes) so concurrent plan_update
 * calls apply in call order and each response matches its own persisted plan.
 */
export function createSerialQueue(): <T>(task: () => Promise<T> | T) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T> | T): Promise<T> => {
    const run = tail.then(task, task)
    tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}
