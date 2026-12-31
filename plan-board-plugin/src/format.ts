import { groupByPhase } from "./plan.ts"
import type { PlanPriority, PlanSnapshot, PlanStatus, PlanTask } from "./types.ts"

export const STATUS_LABELS: Record<PlanStatus, string> = {
  todo: "À faire",
  in_progress: "En cours",
  blocked: "Bloqué",
  done: "Terminé",
  cancelled: "Annulé",
}

export const STATUS_MARKERS: Record<PlanStatus, string> = {
  in_progress: "◐",
  blocked: "✖",
  done: "✓",
  todo: "○",
  cancelled: "–",
}

const TOOL_MARKERS: Record<PlanStatus, string> = {
  todo: "[ ]",
  in_progress: "[~]",
  blocked: "[!]",
  done: "[x]",
  cancelled: "[-]",
}

export const PRIORITY_LABELS: Record<PlanPriority, string> = {
  low: "basse",
  medium: "moyenne",
  high: "haute",
}

export function statusLabel(status: PlanStatus): string {
  return STATUS_LABELS[status]
}

export function statusMarker(status: PlanStatus): string {
  return STATUS_MARKERS[status]
}

export function priorityLabel(priority: PlanPriority | undefined): string | undefined {
  return priority ? PRIORITY_LABELS[priority] : undefined
}

export function formatDateTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp))
}

export function formatRelativeTime(timestamp: number | null | undefined, now = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "jamais"
  const delta = Math.max(0, now - timestamp)
  if (delta < 5_000) return "à l'instant"
  if (delta < 60_000) return `il y a ${Math.floor(delta / 1000)} s`
  if (delta < 3_600_000) return `il y a ${Math.floor(delta / 60_000)} min`
  if (delta < 86_400_000) return `il y a ${Math.floor(delta / 3_600_000)} h`
  return formatDateTime(timestamp)
}

export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return "0 %"
  const clamped = Math.max(0, Math.min(1, ratio))
  return `${Math.round(clamped * 100)} %`
}

/** Text progress bar, for example ████████░░░░░░░░░░░░ 40 %. */
export function progressBar(ratio: number, width = 18): string {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0
  const safeWidth = Math.max(4, Math.floor(width))
  const filled = Math.round(clamped * safeWidth)
  return `${"█".repeat(filled)}${"░".repeat(safeWidth - filled)}`
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(1, max - 1))}…`
}

function joinAgentsWithin(agents: readonly string[], max: number): string {
  const full = agents.map((agent) => `@${agent}`).join(" ")
  if (full.length <= max) return full
  let out = ""
  for (const agent of agents) {
    const candidate = out ? `${out} @${agent}` : `@${agent}`
    if (candidate.length > max) break
    out = candidate
  }
  if (!out) return truncate(full, max)
  return `${out}…`
}

export function agentBadges(agents: readonly string[], max = 32): string {
  if (agents.length === 0) return "non assigné"
  return joinAgentsWithin(agents, max)
}

export function taskAgentsShort(agents: readonly string[], max = 16): string {
  if (agents.length === 0) return ""
  return joinAgentsWithin(agents, max)
}

export interface PlanTextOptions {
  showDone?: boolean
  maxPerPhase?: number
}

function quickStatsLine(snapshot: PlanSnapshot): string {
  const stats = snapshot.stats
  const parts = [
    `**Progression : ${formatPercent(stats.progress)} (${stats.done}/${stats.effectiveTotal} terminés)**`,
    `En cours ${stats.inProgress}`,
    `À faire ${stats.todo}`,
    `Bloqué ${stats.blocked}`,
  ]
  if (stats.cancelled > 0) parts.push(`Annulé ${stats.cancelled}`)
  return parts.join(" · ")
}

function taskMarkdown(task: PlanTask): string[] {
  const lines: string[] = []
  const agents = task.agents.length > 0 ? task.agents.map((agent) => `\`@${agent}\``).join(" ") : "_non assigné_"
  const priority = priorityLabel(task.priority)
  const suffix = priority ? ` (priorité ${priority})` : ""
  lines.push(`- ${TOOL_MARKERS[task.status]} **${task.title}** — ${agents}${suffix}`)
  if (task.notes) lines.push(`  ${task.notes.replace(/\n+/g, " ")}`)
  return lines
}

export const EMPTY_PLAN_HINT =
  "Aucun plan de développement pour ce projet. Demandez à l'agent de créer le plan : il appellera l'outil `plan_update` avec les tâches, leur statut (`todo`, `in_progress`, `blocked`, `done`, `cancelled`) et le ou les agents responsables."

/** Markdown report used by the plan_get / plan_update tools and the home-screen dialog. */
export function buildPlanText(snapshot: PlanSnapshot, options: PlanTextOptions = {}): string {
  const showDone = options.showDone !== false
  const plan = snapshot.plan
  if (!snapshot.hasPlan || !plan) {
    return ["## Plan de développement", "", EMPTY_PLAN_HINT].join("\n")
  }

  const lines: string[] = [`## Plan de développement — ${plan.title}`]
  if (plan.summary) lines.push("", `_${plan.summary}_`)
  lines.push("", quickStatsLine(snapshot))

  let hidden = 0
  const groups = groupByPhase(plan.tasks)
  for (const group of groups) {
    const visible = showDone ? group.tasks : group.tasks.filter((task) => task.status !== "done" && task.status !== "cancelled")
    hidden += group.tasks.length - visible.length
    if (visible.length === 0) continue
    lines.push("", `### ${group.phase ?? "Tâches"}${group.phase ? ` — ${group.stats.done}/${group.stats.effectiveTotal} terminés` : ""}`)
    const shown = typeof options.maxPerPhase === "number" ? visible.slice(0, Math.max(0, options.maxPerPhase)) : visible
    for (const task of shown) lines.push(...taskMarkdown(task))
    if (shown.length < visible.length) lines.push(`- … et ${visible.length - shown.length} autre(s) tâche(s)`)
  }
  if (hidden > 0) {
    lines.push("", `_${hidden} tâche(s) terminée(s) ou annulée(s) masquée(s)._`)
  }

  const agentNames = snapshot.agents.map((agent) => `@${agent.name}`).join(", ")
  if (agentNames) lines.push("", `**Agents impliqués :** ${agentNames}`)

  const meta = [`Dernière mise à jour : ${formatDateTime(plan.updatedAt)}`]
  if (plan.updatedBy) meta.push(`par @${plan.updatedBy}`)
  if (snapshot.project.name) meta.push(`projet ${snapshot.project.name}`)
  lines.push("", `_${meta.join(" · ")}_`)
  return lines.join("\n")
}

/** Short confirmation returned by plan_update. */
export function buildPlanUpdateSummary(snapshot: PlanSnapshot): string {
  const plan = snapshot.plan
  if (!plan || !snapshot.hasPlan) return "Plan de développement effacé."
  const stats = snapshot.stats
  const parts = [
    `${stats.done} terminée(s)`,
    `${stats.inProgress} en cours`,
    `${stats.todo} à faire`,
    `${stats.blocked} bloquée(s)`,
  ]
  if (stats.cancelled > 0) parts.push(`${stats.cancelled} annulée(s)`)
  const agents = snapshot.agents.map((agent) => `@${agent.name}`).join(", ")
  return `Plan « ${plan.title} » mis à jour : ${stats.total} tâche(s) — ${parts.join(", ")}${agents ? ` · agents : ${agents}` : ""}.`
}

/** Compact agent workload, used on the dashboard. */
export function agentSummaryText(agent: {
  name: string
  total: number
  active: number
  done: number
  cancelled?: number
}): string {
  const parts = [`${agent.total} tâche(s)`]
  if (agent.active > 0) parts.push(`${agent.active} active(s)`)
  if (agent.done > 0) parts.push(`${agent.done} terminée(s)`)
  if ((agent.cancelled ?? 0) > 0) parts.push(`${agent.cancelled} annulée(s)`)
  return parts.join(" · ")
}
