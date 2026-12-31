/**
 * Shared types between the server part, the TUI part and the tools.
 * Snapshots are JSON-serialisable because they travel over RPC.
 */

export type PlanStatus = "todo" | "in_progress" | "blocked" | "done" | "cancelled"
export type PlanPriority = "low" | "medium" | "high"

export const PLAN_STATUSES: readonly PlanStatus[] = ["todo", "in_progress", "blocked", "done", "cancelled"]
export const PLAN_PRIORITIES: readonly PlanPriority[] = ["low", "medium", "high"]

export interface PlanTask {
  id: string
  title: string
  status: PlanStatus
  /** One or more agents responsible for the task. Always contains at least one entry. */
  agents: string[]
  notes?: string
  phase?: string
  priority?: PlanPriority
}

export interface DevelopmentPlan {
  version: 1
  title: string
  summary?: string
  tasks: PlanTask[]
  createdAt: number
  updatedAt: number
  /** Agent that performed the latest update. */
  updatedBy?: string
  projectID?: string
  projectDirectory?: string
}

export interface PlanStats {
  total: number
  /** Total excluding cancelled tasks (the denominator used for progress). */
  effectiveTotal: number
  done: number
  inProgress: number
  todo: number
  blocked: number
  cancelled: number
  /** Tasks still needing work: todo + in_progress + blocked. */
  active: number
  remaining: number
  /** done / effectiveTotal, between 0 and 1. */
  progress: number
}

export interface AgentSummary {
  name: string
  total: number
  done: number
  active: number
  inProgress: number
  blocked: number
  todo: number
  cancelled: number
}

export interface PhaseGroup {
  /** Undefined when the tasks have no phase. */
  phase?: string
  tasks: PlanTask[]
  stats: PlanStats
}

export interface ProjectRef {
  id?: string
  name: string
  directory: string
}

export interface PlanSnapshot {
  version: 1
  generatedAt: number
  hasPlan: boolean
  plan: DevelopmentPlan | null
  stats: PlanStats
  agents: AgentSummary[]
  project: ProjectRef
}

export interface PlanUpdateInput {
  title?: unknown
  summary?: unknown
  tasks?: unknown
}

/** Shape accepted by the plan_update tool (kept permissive: the normaliser validates every field). */
export interface PlanTaskInput {
  id?: unknown
  title?: unknown
  content?: unknown
  status?: unknown
  agents?: unknown
  agent?: unknown
  notes?: unknown
  description?: unknown
  phase?: unknown
  priority?: unknown
}
