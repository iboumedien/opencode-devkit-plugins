import {
  DEFAULT_BASE_URL,
  rankPromos,
  type AccountCredits,
  type AccountModelUsage,
  type AccountUsageSnapshot,
  type KeyBudget,
  type KeyInfo,
  type PromoModel,
} from "./types.ts"

export type ApiErrorKind =
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "network"
  | "timeout"
  | "server"
  | "invalid"
  | "http"

export interface ApiError {
  kind: ApiErrorKind
  status?: number
  message: string
  detail?: string
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError }

export type ApiContext = "key" | "credits" | "analytics" | "promos"

export interface OpenRouterRequestOptions {
  baseUrl?: string
  timeoutMs?: number
  signal?: AbortSignal
  fetch?: typeof fetch
}

interface RequestOptions extends OpenRouterRequestOptions {
  method?: "GET" | "POST"
  /** Omitted for public endpoints (model catalog), which are called without credentials. */
  apiKey?: string
  body?: unknown
  context: ApiContext
  path: string
}

const DEFAULT_TIMEOUT_MS = 12_000

export function normalizeBaseUrl(value?: string | null): string {
  const trimmed = typeof value === "string" ? value.trim() : ""
  const url = trimmed || DEFAULT_BASE_URL
  return url.replace(/\/+$/, "")
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`
}

function errorMessage(kind: ApiErrorKind, status: number | undefined, detail: string | undefined, context: ApiContext): string {
  switch (kind) {
    case "unauthorized":
      return "Clé API OpenRouter invalide ou révoquée."
    case "forbidden":
      if (context === "analytics") {
        return "Usage par modèle du compte indisponible : une clé de gestion OpenRouter est requise (option managementKey ou variable OPENROUTER_MANAGEMENT_KEY)."
      }
      if (context === "credits") {
        return "Solde du compte indisponible avec cette clé : une clé de gestion (ou une clé admin) est requise. Le plafond de la clé reste affiché."
      }
      if (context === "promos") {
        return "Liste des promotions OpenRouter indisponible : accès refusé par OpenRouter."
      }
      return "Accès refusé par OpenRouter pour cette clé."
    case "rate_limited":
      return "Limite de requêtes OpenRouter atteinte ; nouvelle tentative automatique dans un instant."
    case "timeout":
      return "OpenRouter n'a pas répondu à temps (délai dépassé)."
    case "network":
      return "OpenRouter injoignable (réseau indisponible ou requête annulée)."
    case "server":
      return `OpenRouter a renvoyé une erreur serveur (HTTP ${status ?? "?"}).`
    case "invalid":
      return `Réponse OpenRouter invalide${detail ? ` : ${detail}` : ""}.`
    case "http":
      return `Erreur OpenRouter (HTTP ${status ?? "?"})${detail ? ` : ${detail}` : ""}.`
  }
}

function extractErrorDetail(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined
  const record = payload as Record<string, unknown>
  const error = record.error
  if (typeof error === "string") return error.slice(0, 240)
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message
    if (typeof message === "string" && message.trim()) return message.slice(0, 240)
  }
  if (typeof record.message === "string" && record.message.trim()) return record.message.slice(0, 240)
  return undefined
}

async function requestJson<T>(options: RequestOptions): Promise<ApiResult<T>> {
  const baseUrl = normalizeBaseUrl(options.baseUrl)
  const doFetch = options.fetch ?? globalThis.fetch
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener("abort", onAbort, { once: true })
  }

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Title": "OpenCode OpenRouter Credits",
      "HTTP-Referer": "https://opencode.ai",
    }
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
    let body: string | undefined
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(options.body)
    }

    let response: Response
    try {
      response = await doFetch(joinUrl(baseUrl, options.path), {
        method: options.method ?? "GET",
        headers,
        body,
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut) {
        return {
          ok: false,
          error: { kind: "timeout", message: errorMessage("timeout", undefined, undefined, options.context) },
        }
      }
      return {
        ok: false,
        error: { kind: "network", message: errorMessage("network", undefined, undefined, options.context) },
      }
    }

    const raw = await response.text().catch(() => "")
    let payload: unknown
    if (raw) {
      try {
        payload = JSON.parse(raw)
      } catch {
        payload = undefined
      }
    }

    if (!response.ok) {
      const detail = extractErrorDetail(payload)
      const kind: ApiErrorKind =
        response.status === 401
          ? "unauthorized"
          : response.status === 403
            ? "forbidden"
            : response.status === 429
              ? "rate_limited"
              : response.status >= 500
                ? "server"
                : "http"
      return {
        ok: false,
        error: {
          kind,
          status: response.status,
          detail,
          message: errorMessage(kind, response.status, detail, options.context),
        },
      }
    }

    if (payload === undefined || payload === null || typeof payload !== "object") {
      return {
        ok: false,
        error: {
          kind: "invalid",
          message: errorMessage("invalid", undefined, "corps JSON absent", options.context),
        },
      }
    }

    return { ok: true, data: payload as T }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener("abort", onAbort)
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = toNumber(value, Number.NaN)
  return Number.isFinite(parsed) ? parsed : null
}

function toBoolean(value: unknown): boolean {
  return value === true
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null
}

function mapBudget(value: unknown): KeyBudget | undefined {
  const budget = asRecord(value)
  if (!budget) return undefined
  return {
    scope: typeof budget.scope === "string" ? budget.scope : undefined,
    limitUsd: toNumber(budget.limit_usd),
    spendUsd: toNumber(budget.spend_usd),
    remainingUsd: toNumber(budget.remaining_usd),
    resetInterval: toNullableString(budget.reset_interval),
    resetsAt: toNullableString(budget.resets_at),
  }
}

/** GET /key — works with any inference key and returns key-scoped spend and caps. */
export async function fetchKey(apiKey: string, options: OpenRouterRequestOptions = {}): Promise<ApiResult<KeyInfo>> {
  const result = await requestJson<Record<string, unknown>>({
    ...options,
    apiKey,
    path: "/key",
    context: "key",
  })
  if (!result.ok) return result
  const data = asRecord(result.data.data)
  if (!data) {
    return {
      ok: false,
      error: { kind: "invalid", message: errorMessage("invalid", undefined, "champ data manquant", "key") },
    }
  }

  const freeRequests = asRecord(data.free_model_daily_requests)
  const info: KeyInfo = {
    label: toNullableString(data.label) ?? undefined,
    isManagementKey: toBoolean(data.is_management_key),
    isFreeTier: toBoolean(data.is_free_tier),
    limit: toNullableNumber(data.limit),
    limitRemaining: toNullableNumber(data.limit_remaining),
    limitReset: toNullableString(data.limit_reset),
    usage: toNumber(data.usage),
    usageDaily: toNumber(data.usage_daily),
    usageWeekly: toNumber(data.usage_weekly),
    usageMonthly: toNumber(data.usage_monthly),
    byokUsage: data.byok_usage === undefined ? undefined : toNumber(data.byok_usage),
    byokUsageDaily: data.byok_usage_daily === undefined ? undefined : toNumber(data.byok_usage_daily),
    byokUsageWeekly: data.byok_usage_weekly === undefined ? undefined : toNumber(data.byok_usage_weekly),
    byokUsageMonthly: data.byok_usage_monthly === undefined ? undefined : toNumber(data.byok_usage_monthly),
    effectiveBudget: mapBudget(data.effective_budget),
    freeModelDailyRequests: freeRequests
      ? {
          used: toNumber(freeRequests.used),
          limit: toNumber(freeRequests.limit),
          remaining: toNumber(freeRequests.remaining),
        }
      : undefined,
    expiresAt: toNullableString(data.expires_at),
  }
  return { ok: true, data: info }
}

/** GET /credits — account-wide purchased credits and usage (remaining = total_credits - total_usage). */
export async function fetchCredits(apiKey: string, options: OpenRouterRequestOptions = {}): Promise<ApiResult<AccountCredits>> {
  const result = await requestJson<Record<string, unknown>>({
    ...options,
    apiKey,
    path: "/credits",
    context: "credits",
  })
  if (!result.ok) return result
  const data = asRecord(result.data.data)
  if (!data) {
    return {
      ok: false,
      error: { kind: "invalid", message: errorMessage("invalid", undefined, "champ data manquant", "credits") },
    }
  }
  const totalCredits = toNumber(data.total_credits)
  const totalUsage = toNumber(data.total_usage)
  const credits: AccountCredits = {
    totalCredits,
    totalUsage,
    remaining: totalCredits - totalUsage,
    fetchedAt: Date.now(),
  }
  if (data.grant_credits !== undefined) credits.grantCredits = toNumber(data.grant_credits)
  if (data.grant_usage !== undefined) credits.grantUsage = toNumber(data.grant_usage)
  return { ok: true, data: credits }
}

export interface AnalyticsRange {
  /** ISO 8601 UTC timestamp with seconds, for example 2026-12-01T00:00:00Z. */
  start: string
  end: string
}

export interface AccountUsageResult {
  models: AccountModelUsage[]
  totals: AccountUsageSnapshot["totals"]
  truncated: boolean
}

export function toIsoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z")
}

/** UTC calendar month range matching the key's usage_monthly reset. */
export function currentMonthRange(now = new Date()): AnalyticsRange {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0))
  const end = now.getTime() > start.getTime() ? now : new Date(start.getTime() + 1000)
  return { start: toIsoSeconds(start), end: toIsoSeconds(end) }
}

/**
 * POST /analytics/query — account-wide spend grouped by model for the current month.
 * Requires a management key (or a scoped key with analytics:read).
 */
export async function fetchAccountUsage(
  apiKey: string,
  range: AnalyticsRange,
  options: OpenRouterRequestOptions & { limit?: number } = {},
): Promise<ApiResult<AccountUsageResult>> {
  const result = await requestJson<Record<string, unknown>>({
    ...options,
    apiKey,
    method: "POST",
    path: "/analytics/query",
    context: "analytics",
    body: {
      metrics: ["total_usage", "credits_usage", "byok_usage", "tokens_total", "request_count"],
      dimensions: ["model"],
      order_by: { field: "total_usage", direction: "desc" },
      time_range: { start: range.start, end: range.end },
      limit: Math.max(1, Math.min(200, Math.floor(options.limit ?? 100))),
    },
  })
  if (!result.ok) return result
  const data = asRecord(result.data.data)
  const rows = data?.data
  if (!data || !Array.isArray(rows)) {
    return {
      ok: false,
      error: { kind: "invalid", message: errorMessage("invalid", undefined, "résultat analytique illisible", "analytics") },
    }
  }

  const models: AccountModelUsage[] = rows.map((row) => {
    const record = asRecord(row) ?? {}
    const model = toNullableString(record.model) ?? "(modèle inconnu)"
    const costUsd = toNumber(record.total_usage)
    return {
      model,
      requests: toNumber(record.request_count),
      tokens: toNumber(record.tokens_total),
      costUsd,
      creditsUsd: record.credits_usage === undefined || record.credits_usage === null ? costUsd : toNumber(record.credits_usage),
      byokUsd: toNumber(record.byok_usage),
    }
  })
  models.sort((a, b) => b.costUsd - a.costUsd)

  const totals = models.reduce(
    (sum, model) => {
      sum.costUsd += model.costUsd
      sum.creditsUsd += model.creditsUsd
      sum.byokUsd += model.byokUsd
      sum.tokens += model.tokens
      sum.requests += model.requests
      return sum
    },
    { costUsd: 0, creditsUsd: 0, byokUsd: 0, tokens: 0, requests: 0 },
  )
  const metadata = asRecord(data.metadata)
  return { ok: true, data: { models, totals, truncated: toBoolean(metadata?.truncated) } }
}

export interface PromosResult {
  models: PromoModel[]
  totalDiscounted: number
}

/** Public catalog lives on the OpenRouter origin, next to the /api/v1 API. */
export function catalogOrigin(baseUrl?: string | null): string {
  return normalizeBaseUrl(baseUrl).replace(/\/api\/v\d+$/i, "")
}

/** A model wins over its duplicate when it shows a bigger discount, then a cheaper input price, then more usage. */
function betterPromo(candidate: PromoModel, current: PromoModel): boolean {
  if (candidate.discountPercent !== current.discountPercent) return candidate.discountPercent > current.discountPercent
  if (candidate.promptPerMillionUsd !== current.promptPerMillionUsd) return candidate.promptPerMillionUsd < current.promptPerMillionUsd
  return candidate.requests > current.requests
}

/**
 * GET /api/frontend/v1/public/catalog/models/find?discount=true — models currently on promotion.
 * Public, undocumented endpoint used by the openrouter.ai/models?discount=true page: no API key is sent.
 * One model may appear once per discounted endpoint; entries are merged by slug (best offer wins).
 */
export async function fetchPromos(options: OpenRouterRequestOptions = {}): Promise<ApiResult<PromosResult>> {
  const result = await requestJson<Record<string, unknown>>({
    ...options,
    baseUrl: catalogOrigin(options.baseUrl),
    path: "/api/frontend/v1/public/catalog/models/find?discount=true",
    context: "promos",
  })
  if (!result.ok) return result

  const data = asRecord(result.data.data)
  const rows = data?.models
  if (!data || !Array.isArray(rows)) {
    return {
      ok: false,
      error: { kind: "invalid", message: errorMessage("invalid", undefined, "liste des promotions absente", "promos") },
    }
  }

  const analytics = asRecord(data.analytics) ?? {}
  const byId = new Map<string, PromoModel>()
  for (const row of rows) {
    const model = asRecord(row)
    if (!model) continue
    const id = toNullableString(model.slug)
    const endpoint = asRecord(model.endpoint)
    const pricing = asRecord(endpoint?.pricing)
    if (!id || !endpoint || !pricing) continue

    const discount = toNumber(pricing.discount) || toNumber(endpoint.discount_to_user)
    if (!(discount > 0)) continue

    const permaslug = toNullableString(model.permaslug) ?? id
    const stats = asRecord(analytics[permaslug])
    const candidate: PromoModel = {
      id,
      name: toNullableString(model.name) ?? id,
      discountPercent: Math.round(Math.min(1, discount) * 100),
      promptPerMillionUsd: toNumber(pricing.prompt) * 1_000_000,
      completionPerMillionUsd: toNumber(pricing.completion) * 1_000_000,
      contextLength: toNumber(model.context_length) || toNumber(endpoint.context_length),
      requests: toNumber(stats?.count),
    }
    const current = byId.get(id)
    if (!current || betterPromo(candidate, current)) byId.set(id, candidate)
  }

  const models = rankPromos([...byId.values()], "discount")
  return { ok: true, data: { models, totalDiscounted: models.length } }
}
