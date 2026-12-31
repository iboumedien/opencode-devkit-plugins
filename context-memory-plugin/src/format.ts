import type {
  InstructionEntryInfo,
  ModelRef,
  SessionContextUsageBucket,
  SessionContextUsageBucketID,
  SessionContextUsageInfo,
  SessionContextUsagePromptPart,
  SessionStatsInfo,
  SessionStatsModelUsage,
  TokenUsageInfo,
} from "@opencode/client"
import type { ModelSortMode } from "./types.ts"

export const SORT_MODES: readonly ModelSortMode[] = ["steps", "tokens", "cost"]

export const SORT_LABELS: Record<ModelSortMode, string> = {
  steps: "étapes",
  tokens: "tokens",
  cost: "coût",
}

export function nextSortMode(mode: ModelSortMode): ModelSortMode {
  const index = SORT_MODES.indexOf(mode)
  return SORT_MODES[(index + 1) % SORT_MODES.length]!
}

export const BUCKET_LABELS: Record<SessionContextUsageBucketID, string> = {
  codemode: "Code Mode",
  files: "Fichiers lus",
  shell: "Shell",
  agents: "Instructions agents",
  agents_global: "AGENTS.md global",
  agents_local: "AGENTS.md projet",
  media: "Médias",
  compaction: "Compaction",
  notices: "Notices",
  skills: "Skills",
  mcp: "MCP",
  cm_catalog: "Catalogue d'outils",
  baseline: "Prompt de base",
  reasoning: "Raisonnement",
  chat: "Conversation",
}

/** Buckets holding the persistent/system prompt footprint (instructions, AGENTS.md, tools, skills, MCP). */
export const MEMORY_BUCKET_IDS: readonly SessionContextUsageBucketID[] = [
  "baseline",
  "codemode",
  "cm_catalog",
  "mcp",
  "skills",
  "agents",
  "agents_global",
  "agents_local",
  "notices",
]

const MEMORY_BUCKET_SET = new Set<string>(MEMORY_BUCKET_IDS)

export function bucketLabel(id: string): string {
  return BUCKET_LABELS[id as SessionContextUsageBucketID] ?? id
}

export function isMemoryBucket(id: string): boolean {
  return MEMORY_BUCKET_SET.has(id)
}

export function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0"
  if (value < 1_000) return `${Math.round(value)}`
  if (value < 1_000_000) {
    const k = value / 1_000
    const text = k >= 100 ? k.toFixed(0) : k.toFixed(1)
    return `${trimDecimal(text)}k`
  }
  if (value < 1_000_000_000) {
    const m = value / 1_000_000
    return `${trimDecimal(m >= 100 ? m.toFixed(0) : m.toFixed(1))}M`
  }
  const b = value / 1_000_000_000
  return `${trimDecimal(b >= 100 ? b.toFixed(0) : b.toFixed(1))}Md`
}

function trimDecimal(text: string): string {
  const trimmed = text.includes(".") ? text.replace(/\.?0+$/, "") : text
  const normalized = trimmed === "" ? "0" : trimmed
  return normalized.replace(".", ",")
}

export function formatPercent(ratio: number, digits = 0): string {
  if (!Number.isFinite(ratio)) return "0 %"
  const clamped = Math.max(0, Math.min(1, ratio))
  if (clamped > 0 && clamped < 0.01) return "<1 %"
  const value = clamped * 100
  const text = digits > 0 ? value.toFixed(digits).replace(".", ",") : `${Math.round(value)}`
  return `${text} %`
}

export function progressBar(ratio: number, width = 24): string {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0
  const safeWidth = Math.max(4, Math.floor(width))
  const filled = Math.round(clamped * safeWidth)
  return `${"█".repeat(filled)}${"░".repeat(safeWidth - filled)}`
}

export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd === 0) return "0 $"
  if (Math.abs(usd) < 0.01) return `${usd.toFixed(4).replace(".", ",")} $`
  return `${usd.toFixed(2).replace(".", ",")} $`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 o"
  if (bytes < 1024) return `${Math.round(bytes)} o`
  if (bytes < 1024 * 1024) return `${trimDecimal((bytes / 1024).toFixed(1))} Ko`
  return `${trimDecimal((bytes / (1024 * 1024)).toFixed(1))} Mo`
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

export function truncate(value: string, max: number): string {
  if (max <= 0) return ""
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(1, max - 1))}…`
}

// ---------------------------------------------------------------------------
// Context & memory calculations
// ---------------------------------------------------------------------------

export function contextUsedTokens(usage: SessionContextUsageInfo): number {
  const estimated = Number.isFinite(usage.estimatedTotal) ? usage.estimatedTotal : 0
  const measured = Number.isFinite(usage.window?.measured) ? usage.window.measured : 0
  return Math.max(0, estimated || measured)
}

export function contextLimit(usage: SessionContextUsageInfo): number {
  const limit = Number.isFinite(usage.window?.limit) ? usage.window.limit : 0
  return Math.max(0, limit)
}

export function contextRatio(usage: SessionContextUsageInfo): number {
  const limit = contextLimit(usage)
  return limit > 0 ? contextUsedTokens(usage) / limit : 0
}

export function compactionRatio(usage: SessionContextUsageInfo): number {
  const trigger = usage.window?.compactionTrigger
  return trigger && trigger > 0 ? contextUsedTokens(usage) / trigger : 0
}

export function sortedBuckets(usage: SessionContextUsageInfo): SessionContextUsageBucket[] {
  return [...(usage.buckets ?? [])]
    .filter((bucket) => bucket.tokens > 0 || bucket.count > 0)
    .sort((a, b) => b.tokens - a.tokens || bucketLabel(a.id).localeCompare(bucketLabel(b.id), "fr"))
}

export function memoryBuckets(usage: SessionContextUsageInfo): SessionContextUsageBucket[] {
  return [...(usage.buckets ?? [])]
    .filter((bucket) => isMemoryBucket(bucket.id) && (bucket.tokens > 0 || bucket.count > 0))
    .sort((a, b) => b.tokens - a.tokens || bucketLabel(a.id).localeCompare(bucketLabel(b.id), "fr"))
}

export function promptSystemTokens(usage: SessionContextUsageInfo): number {
  return (usage.prompt?.system ?? []).reduce((sum, part) => sum + (part.tokens || 0), 0)
}

export function promptToolsTokens(usage: SessionContextUsageInfo): number {
  return (usage.prompt?.tools ?? []).reduce((sum, part) => sum + (part.tokens || 0), 0)
}

export function memoryTokens(usage: SessionContextUsageInfo): number {
  if ((usage.buckets ?? []).length > 0) {
    return memoryBuckets(usage).reduce((sum, bucket) => sum + (bucket.tokens || 0), 0)
  }
  return promptSystemTokens(usage) + promptToolsTokens(usage)
}

export function memoryRatio(usage: SessionContextUsageInfo): number {
  const used = contextUsedTokens(usage)
  return used > 0 ? memoryTokens(usage) / used : 0
}

export function topBucketItems(bucket: SessionContextUsageBucket, max = 3): SessionContextUsageBucket["items"] {
  return [...(bucket.items ?? [])].sort((a, b) => b.tokens - a.tokens).slice(0, Math.max(0, max))
}

export interface PromptPartGroup {
  label: string
  tokens: number
  count: number
  parts: SessionContextUsagePromptPart[]
}

export function promptPartGroups(usage: SessionContextUsageInfo): PromptPartGroup[] {
  const groups: PromptPartGroup[] = [
    {
      label: "Prompt système",
      tokens: promptSystemTokens(usage),
      count: usage.prompt?.system?.length ?? 0,
      parts: [...(usage.prompt?.system ?? [])].sort((a, b) => b.tokens - a.tokens),
    },
    {
      label: "Outils",
      tokens: promptToolsTokens(usage),
      count: usage.prompt?.tools?.length ?? 0,
      parts: [...(usage.prompt?.tools ?? [])].sort((a, b) => b.tokens - a.tokens),
    },
  ]
  return groups
}

export function contextTone(ratio: number): "ok" | "warn" | "danger" {
  if (ratio >= 0.85) return "danger"
  if (ratio >= 0.65) return "warn"
  return "ok"
}

// ---------------------------------------------------------------------------
// Per-model counters
// ---------------------------------------------------------------------------

export function totalTokens(tokens: TokenUsageInfo | undefined): number {
  if (!tokens) return 0
  return (
    (tokens.input || 0) +
    (tokens.output || 0) +
    (tokens.reasoning || 0) +
    (tokens.cache?.read || 0) +
    (tokens.cache?.write || 0)
  )
}

export function cacheTokens(tokens: TokenUsageInfo | undefined): number {
  if (!tokens) return 0
  return (tokens.cache?.read || 0) + (tokens.cache?.write || 0)
}

export function modelRefLabel(model: ModelRef): string {
  const variant = model.variant && model.variant !== "default" ? ` (${model.variant})` : ""
  return `${model.id}${variant}`
}

export function modelRefFullLabel(model: ModelRef): string {
  const variant = model.variant && model.variant !== "default" ? ` (${model.variant})` : ""
  return `${model.providerID}/${model.id}${variant}`
}

export function statsModels(stats: SessionStatsInfo | null | undefined, includeIdle = false): SessionStatsModelUsage[] {
  if (!stats?.models) return []
  if (includeIdle) return [...stats.models]
  return stats.models.filter((entry) => entry.steps > 0 || totalTokens(entry.tokens) > 0 || entry.cost > 0)
}

export function sortedModels(
  stats: SessionStatsInfo | null | undefined,
  mode: ModelSortMode,
  includeIdle = false,
): SessionStatsModelUsage[] {
  const models = statsModels(stats, includeIdle)
  return models.sort((a, b) => {
    if (mode === "steps") {
      return (
        b.steps - a.steps ||
        totalTokens(b.tokens) - totalTokens(a.tokens) ||
        modelRefFullLabel(a.model).localeCompare(modelRefFullLabel(b.model))
      )
    }
    if (mode === "tokens") {
      return (
        totalTokens(b.tokens) - totalTokens(a.tokens) ||
        b.steps - a.steps ||
        modelRefFullLabel(a.model).localeCompare(modelRefFullLabel(b.model))
      )
    }
    return (
      b.cost - a.cost ||
      totalTokens(b.tokens) - totalTokens(a.tokens) ||
      modelRefFullLabel(a.model).localeCompare(modelRefFullLabel(b.model))
    )
  })
}

export function modelShare(entry: SessionStatsModelUsage, models: SessionStatsModelUsage[], mode: ModelSortMode): number {
  const valueOf = (model: SessionStatsModelUsage) =>
    mode === "steps" ? model.steps : mode === "tokens" ? totalTokens(model.tokens) : model.cost
  const total = models.reduce((sum, model) => sum + valueOf(model), 0)
  return total > 0 ? valueOf(entry) / total : 0
}

export function modelCountersLine(entry: SessionStatsModelUsage): string {
  const tokens = entry.tokens
  const parts = [
    `${entry.steps} étape(s)`,
    `${formatTokens(totalTokens(tokens))} tokens`,
    `entrée ${formatTokens(tokens.input)}`,
    `sortie ${formatTokens(tokens.output)}`,
  ]
  if (tokens.reasoning > 0) parts.push(`raisonnement ${formatTokens(tokens.reasoning)}`)
  if (cacheTokens(tokens) > 0) parts.push(`cache ${formatTokens(cacheTokens(tokens))}`)
  parts.push(formatCost(entry.cost))
  return parts.join(" · ")
}

// ---------------------------------------------------------------------------
// Text reports (home-screen dialog / README examples)
// ---------------------------------------------------------------------------

export function instructionPreview(entry: InstructionEntryInfo, max = 60): string {
  let value: string
  try {
    const raw = typeof entry.value === "string" ? entry.value : JSON.stringify(entry.value)
    value = (raw ?? "").replace(/\s+/g, " ").trim()
  } catch {
    value = ""
  }
  if (!value) return "(vide)"
  return truncate(value, max)
}

export function buildContextSummaryText(
  usage: SessionContextUsageInfo,
  instructions: readonly InstructionEntryInfo[] = [],
): string {
  const used = contextUsedTokens(usage)
  const limit = contextLimit(usage)
  const ratio = contextRatio(usage)
  const memory = memoryTokens(usage)
  const model = usage.window?.model ? modelRefFullLabel(usage.window.model) : "modèle inconnu"
  const lines: string[] = ["## Contexte & mémoire"]

  lines.push(
    "",
    `- Contexte : **${formatTokens(used)} / ${formatTokens(limit)} (${formatPercent(ratio)})** · modèle \`${model}\``,
  )
  if (usage.window?.compactionTrigger) {
    lines.push(
      `- Compaction automatique à ${formatTokens(usage.window.compactionTrigger)} (${formatPercent(
        compactionRatio(usage),
      )} du contexte actuel)${usage.compacted ? ` · session compactée ${usage.compactionCount}×` : ""}`,
    )
  }
  lines.push(
    `- Mémoire & instructions : **${formatTokens(memory)} (${formatPercent(memoryRatio(usage))})** · ${instructions.length} entrée(s) d'instructions persistantes`,
  )
  lines.push(
    `- Cache : dernier ${formatTokens(usage.cache?.last?.cacheRead ?? 0)} lu, ${formatTokens(
      usage.cache?.last?.input ?? 0,
    )} entrée · session ${formatTokens(usage.cache?.session?.cacheRead ?? 0)} lus, ${formatTokens(
      usage.cache?.session?.input ?? 0,
    )} entrée · ${usage.cache?.misses ?? 0} échec(s)`,
  )

  const buckets = sortedBuckets(usage)
  if (buckets.length > 0) {
    lines.push("", "### Répartition du contexte")
    for (const bucket of buckets) {
      lines.push(
        `- ${bucketLabel(bucket.id)} — ${formatTokens(bucket.tokens)} (${formatPercent(
          used > 0 ? bucket.tokens / used : 0,
        )})${bucket.count > 1 ? ` · ${bucket.count} éléments` : ""}`,
      )
    }
  }

  if (instructions.length > 0) {
    lines.push("", "### Instructions persistantes")
    for (const entry of instructions.slice(0, 8)) {
      lines.push(`- \`${entry.key}\` — ${instructionPreview(entry)}`)
    }
    if (instructions.length > 8) lines.push(`- … ${instructions.length - 8} autre(s) entrée(s)`)
  }

  return lines.join("\n")
}

export function buildModelCountersText(
  stats: SessionStatsInfo | null | undefined,
  mode: ModelSortMode = "steps",
  limit = 12,
): string {
  const models = sortedModels(stats, mode)
  const lines: string[] = [`## Compteurs par modèle (tri : ${SORT_LABELS[mode]})`]
  if (!stats) {
    lines.push("", "Compteurs indisponibles.")
    return lines.join("\n")
  }
  lines.push(
    "",
    `**${stats.sessions} session(s)** · ${stats.steps} étapes · ${stats.prompts} prompts · ${formatTokens(
      totalTokens(stats.tokens),
    )} tokens · ${formatCost(stats.cost)}`,
  )
  if (models.length === 0) {
    lines.push("", "Aucun modèle utilisé pour l'instant.")
    return lines.join("\n")
  }
  lines.push("")
  for (const entry of models.slice(0, Math.max(1, limit))) {
    lines.push(`- \`${modelRefFullLabel(entry.model)}\` — ${modelCountersLine(entry)}`)
  }
  if (models.length > limit) lines.push(`- … ${models.length - limit} autre(s) modèle(s)`)
  return lines.join("\n")
}
