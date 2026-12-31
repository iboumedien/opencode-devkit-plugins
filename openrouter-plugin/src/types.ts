/**
 * Shared snapshot types between the server part, the TUI part and the tools.
 * Everything in this file must stay JSON-serialisable: snapshots travel over RPC.
 */

export type KeyOrigin = "options" | "env" | "provider" | "none"

export interface TokenBreakdown {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

export interface UsageTotals {
  costUsd: number
  requests: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  firstUsedAt: number | null
  lastUsedAt: number | null
}

export interface LocalModelUsage extends UsageTotals {
  key: string
  providerID: string
  modelID: string
}

export interface PeriodTotals {
  costUsd: number
  requests: number
  totalTokens: number
}

export type BackfillStatus = "pending" | "running" | "done" | "skipped" | "failed"

export interface BackfillState {
  status: BackfillStatus
  scannedSessions: number
  importedMessages: number
  startedAt?: number
  finishedAt?: number
  error?: string
}

export interface LocalUsageSnapshot {
  generatedAt: number
  since: number | null
  totals: UsageTotals
  periods: {
    today: PeriodTotals
    month: PeriodTotals
  }
  models: LocalModelUsage[]
  backfill: BackfillState
}

export interface AccountCredits {
  totalCredits: number
  totalUsage: number
  remaining: number
  grantCredits?: number
  grantUsage?: number
  fetchedAt: number
}

export interface KeyBudget {
  scope?: string
  limitUsd: number
  spendUsd: number
  remainingUsd: number
  resetInterval?: string | null
  resetsAt?: string | null
}

export interface KeyInfo {
  label?: string
  isManagementKey: boolean
  isFreeTier: boolean
  limit: number | null
  limitRemaining: number | null
  limitReset: string | null
  usage: number
  usageDaily: number
  usageWeekly: number
  usageMonthly: number
  byokUsage?: number
  byokUsageDaily?: number
  byokUsageWeekly?: number
  byokUsageMonthly?: number
  effectiveBudget?: KeyBudget
  freeModelDailyRequests?: {
    used: number
    limit: number
    remaining: number
  }
  expiresAt?: string | null
}

export interface AccountModelUsage {
  model: string
  requests: number
  tokens: number
  costUsd: number
  creditsUsd: number
  byokUsd: number
}

export interface AccountUsageSnapshot {
  period: "month"
  start: string
  end: string
  fetchedAt: number
  models: AccountModelUsage[]
  totals: {
    costUsd: number
    creditsUsd: number
    byokUsd: number
    tokens: number
    requests: number
  }
  truncated: boolean
}

export interface PromoModel {
  /** Public model slug, for example "mistralai/mistral-5-flash". */
  id: string
  name: string
  /** Percentage off the list price, 0-100 (70 means "-70 %"). */
  discountPercent: number
  /** Discounted price in USD per million input tokens. */
  promptPerMillionUsd: number
  /** Discounted price in USD per million output tokens. */
  completionPerMillionUsd: number
  contextLength: number
  /** Requests counted by OpenRouter analytics for this model (popularity). */
  requests: number
}

export type PromoSort = "discount" | "popularity"

export interface PromosSnapshot {
  fetchedAt: number
  totalDiscounted: number
  models: PromoModel[]
}

export type OrchestratorMode = "promo" | "eco"

export type OrchestratorKind = "primary" | "compaction" | "title" | "generate"

export type OrchestratorTask =
  | "quick"
  | "code"
  | "reasoning"
  | "writing"
  | "translation"
  | "summarization"
  | "vision"

export type OrchestratorTaskRoutes = Partial<Record<OrchestratorTask, string>>

export interface OrchestratorOptions {
  enabled: boolean
  /** "promo" picks the cheapest model currently on promotion (fallback: cheapest overall); "eco" picks the absolute cheapest. */
  mode: OrchestratorMode
  /** Request kinds the orchestrator is allowed to reroute. */
  applyTo: OrchestratorKind[]
  /** Optional per-task model overrides (provider/modelID or modelID). */
  routes: OrchestratorTaskRoutes
}

export interface OrchestratorRoute {
  task: OrchestratorTask
  label: string
  providerID: string
  modelID: string
  /** Human-readable model name when the provider exposes one. */
  modelName?: string
  /** Effective (promo) price in USD per million input tokens. */
  inputPerMillionUsd: number
  /** Effective (promo) price in USD per million output tokens. */
  outputPerMillionUsd: number
  /** Estimated USD for one typical request of this task, with the promo applied. */
  estimatedCostUsd: number
  /** Same estimate at the list price, without the promo. */
  listCostUsd: number
  discountPercent: number
  promo: boolean
  forced: boolean
  estimatedInputTokens: number
  estimatedOutputTokens: number
  contextLength: number
  reason: string
}

export type OrchestratorDecisionSource = "prompt" | "history" | "session" | "kind"

export interface OrchestratorDecision {
  at: number
  sessionID?: string
  kind: OrchestratorKind
  task: OrchestratorTask
  providerID: string
  fromModelID: string
  toModelID: string
  /** Human-readable name of the chosen model when the provider exposes one. */
  modelName?: string
  changed: boolean
  promo: boolean
  discountPercent: number
  estimatedCostUsd: number
  listCostUsd: number
  reason: string
  source: OrchestratorDecisionSource
  error?: string
}

export interface OrchestratorSnapshot {
  enabled: boolean
  mode: OrchestratorMode
  providerID: string
  updatedAt: number
  applyTo: OrchestratorKind[]
  configuredRoutes: OrchestratorTaskRoutes
  routes: OrchestratorRoute[]
  lastDecision?: OrchestratorDecision
  error?: string
}

export const DEFAULT_ORCHESTRATOR_APPLY_TO: readonly OrchestratorKind[] = ["primary", "compaction", "title", "generate"]

export const DEFAULT_ORCHESTRATOR_OPTIONS: OrchestratorOptions = {
  enabled: true,
  mode: "promo",
  applyTo: [...DEFAULT_ORCHESTRATOR_APPLY_TO],
  routes: {},
}

export interface SnapshotErrors {
  key?: string
  credits?: string
  analytics?: string
  promos?: string
  general?: string
}

export interface SnapshotSource {
  baseUrl: string
  hasApiKey: boolean
  hasManagementKey: boolean
  keyOrigin: KeyOrigin
}

export interface Snapshot {
  version: 1
  fetchedAt: number
  fetchedOkAt: number | null
  source: SnapshotSource
  account?: AccountCredits
  key?: KeyInfo
  accountUsage?: AccountUsageSnapshot
  promos?: PromosSnapshot
  orchestrator?: OrchestratorSnapshot
  local: LocalUsageSnapshot
  errors: SnapshotErrors
}

export type CreditSource = "account" | "key" | null

export interface CreditSummary {
  /** Best available "remaining credit": account balance first, then key cap. */
  remaining: number | null
  remainingSource: CreditSource
  /** Total purchased credits (account) or key cap (key). */
  total: number | null
  totalSource: CreditSource
  /** Total consumed credits (account) or key usage. */
  spent: number | null
  spentSource: CreditSource
  accountRemaining: number | null
  keyLimitRemaining: number | null
  keyLimit: number | null
  keyUsage: number | null
  today: number | null
  week: number | null
  month: number | null
  localToday: number
  localMonth: number
  localTotal: number
}

export interface ResolvedOptions {
  apiKey?: string
  managementKey?: string
  baseUrl?: string
  refreshIntervalMs: number
  trackedProviders: string[]
  backfill: boolean
  backfillSessions: number
  analytics: boolean
  promos: boolean
  orchestrator: OrchestratorOptions
  lowBalanceThreshold: number
}

export const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
export const DEFAULT_REFRESH_SECONDS = 60
export const MIN_REFRESH_SECONDS = 15
export const DEFAULT_BACKFILL_SESSIONS = 50
export const DEFAULT_LOW_BALANCE_THRESHOLD = 5
export const ANALYTICS_REFRESH_MS = 5 * 60_000
export const PROMOS_REFRESH_MS = 5 * 60_000
export const STEP_REFRESH_THROTTLE_MS = 5_000

/** Rank promo models: strongest discount first, ties broken by popularity (or pure popularity). */
export function rankPromos(models: readonly PromoModel[], sort: PromoSort = "discount"): PromoModel[] {
  const byPopularity = (a: PromoModel, b: PromoModel) =>
    b.requests - a.requests || a.promptPerMillionUsd - b.promptPerMillionUsd || a.id.localeCompare(b.id)
  const ranked = [...models]
  if (sort === "popularity") return ranked.sort(byPopularity)
  return ranked.sort((a, b) => b.discountPercent - a.discountPercent || byPopularity(a, b))
}

export function creditSummary(snapshot: Snapshot): CreditSummary {
  const account = snapshot.account
  const key = snapshot.key
  const accountRemaining = account ? account.remaining : null
  const keyLimitRemaining = key && key.limitRemaining !== null ? key.limitRemaining : null
  const remaining = accountRemaining ?? keyLimitRemaining
  const remainingSource: CreditSource = accountRemaining !== null ? "account" : keyLimitRemaining !== null ? "key" : null

  const accountTotal = account ? account.totalCredits : null
  const keyTotal = key && key.limit !== null ? key.limit : null
  const total = accountTotal ?? keyTotal
  const totalSource: CreditSource = accountTotal !== null ? "account" : keyTotal !== null ? "key" : null

  const accountSpent = account ? account.totalUsage : null
  const keySpent = key ? key.usage : null
  const spent = accountSpent ?? keySpent
  const spentSource: CreditSource = accountSpent !== null ? "account" : keySpent !== null ? "key" : null

  return {
    remaining,
    remainingSource,
    total,
    totalSource,
    spent,
    spentSource,
    accountRemaining,
    keyLimitRemaining,
    keyLimit: keyTotal,
    keyUsage: keySpent,
    today: key ? key.usageDaily : null,
    week: key ? key.usageWeekly : null,
    month: key ? key.usageMonthly : null,
    localToday: snapshot.local.periods.today.costUsd,
    localMonth: snapshot.local.periods.month.costUsd,
    localTotal: snapshot.local.totals.costUsd,
  }
}

/** Read a positive numeric option, falling back when absent or invalid. */
export function readNumberOption(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

export function readStringOption(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed === "" ? undefined : trimmed
}

export function lowBalanceThresholdFromOptions(options: Readonly<Record<string, unknown>>): number {
  const value = readNumberOption(options.lowBalanceThreshold, DEFAULT_LOW_BALANCE_THRESHOLD)
  return Math.max(0, value)
}
