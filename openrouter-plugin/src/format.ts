import {
  creditSummary,
  rankPromos,
  type AccountModelUsage,
  type BackfillState,
  type OrchestratorMode,
  type OrchestratorRoute,
  type PromoSort,
  type Snapshot,
} from "./types.ts"
import { ORCHESTRATOR_TASK_LABELS, chosenOrchestratorModel, type RouteModelResult } from "./orchestrator.ts"

const EN_NUMBER = new Intl.NumberFormat("en-US")
const EN_COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })
const EN_PERCENT = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 })
const EN_DECIMAL_CACHE = new Map<number, Intl.NumberFormat>()

function decimalFormat(digits: number): Intl.NumberFormat {
  let format = EN_DECIMAL_CACHE.get(digits)
  if (!format) {
    format = new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    EN_DECIMAL_CACHE.set(digits, format)
  }
  return format
}

function cleanSpaces(value: string): string {
  // Some locales use narrow no-break spaces; terminals and tests are happier with plain spaces.
  return value.replace(/[\u00a0\u202f]/g, " ")
}

/** Format a USD amount. Small amounts keep enough precision to stay meaningful. */
export function formatUsd(value: number | null | undefined, options: { fixed?: number } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  const amount = Object.is(value, -0) ? 0 : value
  const abs = Math.abs(amount)
  const digits =
    options.fixed ?? (abs === 0 ? 2 : abs >= 0.1 ? 2 : abs >= 0.01 ? 3 : abs >= 0.0001 ? 4 : 6)
  return `${cleanSpaces(decimalFormat(digits).format(amount))} $`
}

/** Format a USD amount with exactly two decimals (hero numbers and balances). */
export function formatUsdFixed(value: number | null | undefined): string {
  return formatUsd(value, { fixed: 2 })
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  return cleanSpaces(EN_NUMBER.format(Math.round(value)))
}

export function formatTokens(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  if (Math.abs(value) < 1000) return formatNumber(value)
  return cleanSpaces(EN_COMPACT.format(value))
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "—"
  return cleanSpaces(EN_PERCENT.format(value))
}

/** Format a discount percentage without a trailing ".0" (70 -> "70", 12.5 -> "12.5"). */
export function formatDiscount(value: number): string {
  if (!Number.isFinite(value)) return "—"
  const digits = Math.abs(value - Math.round(value)) < 1e-9 ? 0 : 1
  return cleanSpaces(decimalFormat(digits).format(value))
}

export function formatDateTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp))
}

export function formatDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp))
}

export function formatTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp))
}

export function formatRelativeTime(timestamp: number | null | undefined, now = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "never"
  const delta = Math.max(0, now - timestamp)
  if (delta < 5_000) return "just now"
  if (delta < 60_000) return `${Math.floor(delta / 1000)}s ago`
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} min ago`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`
  return formatDateTime(timestamp)
}

/** Compact model label for narrow terminal columns. */
export function shortModel(model: string, max = 28): string {
  const clean = model.trim()
  if (!clean) return "(unknown model)"
  if (clean.length <= max) return clean
  const slash = clean.indexOf("/")
  const withoutAuthor = slash >= 0 ? clean.slice(slash + 1) : clean
  if (withoutAuthor.length <= max) return withoutAuthor
  return `${withoutAuthor.slice(0, Math.max(1, max - 1))}…`
}

export function backfillLabel(backfill: BackfillState): string {
  switch (backfill.status) {
    case "pending":
      return "history import pending"
    case "running":
      return `importing history… (${backfill.scannedSessions} session(s))`
    case "done":
      return `history imported (${backfill.scannedSessions} session(s), ${backfill.importedMessages} message(s))`
    case "skipped":
      return "history import disabled"
    case "failed":
      return `history import interrupted${backfill.error ? `: ${backfill.error}` : ""}`
  }
}

export function modelShares(models: readonly AccountModelUsage[]): Map<string, number> {
  const total = models.reduce((sum, model) => sum + model.costUsd, 0)
  const shares = new Map<string, number>()
  for (const model of models) shares.set(model.model, total > 0 ? model.costUsd / total : 0)
  return shares
}

export interface UsageTextOptions {
  source?: "local" | "account" | "both"
  limit?: number
}

function accountUsageReason(snapshot: Snapshot): string {
  if (snapshot.errors.analytics) return snapshot.errors.analytics
  return "Account per-model usage unavailable: add an OpenRouter management key (managementKey option or OPENROUTER_MANAGEMENT_KEY environment variable)."
}

/** Markdown summary used by the openrouter_balance tool and the home dialog fallback. */
export function buildBalanceText(snapshot: Snapshot): string {
  const c = creditSummary(snapshot)
  const lines: string[] = ["## OpenRouter credit"]

  if (c.remaining !== null) {
    const suffix = c.remainingSource === "account" ? "account" : "key cap"
    lines.push(`- **Remaining credit (current, ${suffix})**: ${formatUsd(c.remaining)}`)
  } else {
    lines.push("- **Remaining credit (current)**: unavailable")
  }

  if (snapshot.account) {
    lines.push(
      `- **Consumed credit (account)**: ${formatUsd(snapshot.account.totalUsage)} of ${formatUsd(snapshot.account.totalCredits)} purchased`,
    )
    if (snapshot.account.grantCredits !== undefined) {
      const grantRemaining = snapshot.account.grantCredits - (snapshot.account.grantUsage ?? 0)
      lines.push(
        `- **Active promotional credits**: ${formatUsd(grantRemaining)} remaining of ${formatUsd(snapshot.account.grantCredits)}`,
      )
    }
  }

  if (snapshot.key) {
    const key = snapshot.key
    if (key.limit !== null) {
      lines.push(
        `- **Key cap**: ${formatUsd(key.limitRemaining ?? 0)} remaining of ${formatUsd(key.limit)}${
          key.limitReset ? ` (resets: ${key.limitReset})` : ""
        }`,
      )
    } else {
      lines.push("- **Key cap**: no cap configured")
    }
    lines.push(
      `- **Key spend**: today ${formatUsd(key.usageDaily)} · week ${formatUsd(
        key.usageWeekly,
      )} · month ${formatUsd(key.usageMonthly)} · total ${formatUsd(key.usage)}`,
    )
    if (key.effectiveBudget) {
      const budget = key.effectiveBudget
      const reset = budget.resetInterval ? ` (${budget.resetInterval})` : ""
      lines.push(
        `- **Effective budget**: ${formatUsd(budget.remainingUsd)} remaining of ${formatUsd(budget.limitUsd)}${reset}`,
      )
    }
    if (key.freeModelDailyRequests) {
      lines.push(
        `- **Free models today**: ${formatNumber(key.freeModelDailyRequests.used)} / ${formatNumber(
          key.freeModelDailyRequests.limit,
        )} requests`,
      )
    }
    if (key.expiresAt) lines.push(`- **Key expiration**: ${key.expiresAt}`)
  }

  const local = snapshot.local
  lines.push(
    `- **OpenCode local tracking**: ${formatUsd(c.localTotal)} across ${formatNumber(local.totals.requests)} request(s) · today ${formatUsd(
      c.localToday,
    )} · this month ${formatUsd(c.localMonth)} · ${local.models.length} model(s)`,
  )
  if (local.backfill.status === "running" || local.backfill.status === "pending" || local.backfill.status === "failed") {
    lines.push(`- **Local history**: ${backfillLabel(local.backfill)}`)
  }
  if (snapshot.fetchedOkAt) {
    lines.push(`- **Last refresh**: ${formatDateTime(snapshot.fetchedOkAt)}`)
  }

  if (!snapshot.source.hasApiKey && !snapshot.source.hasManagementKey) {
    lines.push("")
    lines.push(
      "No OpenRouter key detected. Configure the OpenRouter provider in OpenCode, or set `OPENROUTER_API_KEY` (and optionally `OPENROUTER_MANAGEMENT_KEY`).",
    )
  }

  const notes: string[] = []
  if (snapshot.errors.key) notes.push(`Key: ${snapshot.errors.key}`)
  if (snapshot.errors.credits) notes.push(snapshot.errors.credits)
  if (snapshot.errors.general) notes.push(snapshot.errors.general)
  if (notes.length > 0) {
    lines.push("")
    for (const note of notes) lines.push(`> ${note}`)
  }

  return lines.join("\n")
}

function modelTable(models: readonly { model: string; requests: number; tokens: number; costUsd: number }[], totalCost: number): string[] {
  const lines = ["| Model | Requests | Tokens | Cost | Share |", "| --- | ---: | ---: | ---: | ---: |"]
  for (const model of models) {
    const share = totalCost > 0 ? model.costUsd / totalCost : 0
    lines.push(
      `| \`${model.model}\` | ${formatNumber(model.requests)} | ${formatTokens(model.tokens)} | ${formatUsd(
        model.costUsd,
      )} | ${formatPercent(share)} |`,
    )
  }
  return lines
}

/** Markdown per-model usage report used by the openrouter_usage tool. */
export function buildUsageText(snapshot: Snapshot, options: UsageTextOptions = {}): string {
  const source = options.source ?? "both"
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 10)))
  const lines: string[] = ["## OpenRouter usage per model"]

  if (source === "local" || source === "both") {
    const local = snapshot.local
    const models = local.models
    const totalCost = local.totals.costUsd
    lines.push("")
    lines.push("### OpenCode (local tracking)")
    lines.push(
      `_${formatNumber(local.totals.requests)} request(s) · ${formatUsd(totalCost)} · ${formatTokens(
        local.totals.totalTokens,
      )} tokens · today ${formatUsd(local.periods.today.costUsd)} · this month ${formatUsd(
        local.periods.month.costUsd,
      )}${local.since ? ` · since ${formatDate(local.since)}` : ""}_`,
    )
    if (models.length === 0) {
      lines.push("")
      lines.push("_No local OpenRouter usage recorded yet._")
      if (local.backfill.status !== "done" && local.backfill.status !== "skipped") {
        lines.push(`_Local history: ${backfillLabel(local.backfill)}._`)
      }
    } else {
      lines.push("")
      const shown = models.slice(0, limit)
      lines.push(
        ...modelTable(
          shown.map((model) => ({
            model: model.modelID,
            requests: model.requests,
            tokens: model.totalTokens,
            costUsd: model.costUsd,
          })),
          totalCost,
        ),
      )
      if (models.length > shown.length) {
        const rest = models.slice(shown.length)
        const restCost = rest.reduce((sum, model) => sum + model.costUsd, 0)
        lines.push("")
        lines.push(`_… and ${rest.length} more model(s) for ${formatUsd(restCost)} total._`)
      }
    }
  }

  if (source === "account" || source === "both") {
    const usage = snapshot.accountUsage
    lines.push("")
    lines.push("### OpenRouter account (current month, UTC)")
    if (usage) {
      lines.push(
        `_${formatNumber(usage.totals.requests)} request(s) · ${formatUsd(usage.totals.costUsd)} (including ${formatUsd(
          usage.totals.creditsUsd,
        )} of OpenRouter credits${usage.totals.byokUsd > 0 ? ` and ${formatUsd(usage.totals.byokUsd)} BYOK` : ""}) · ${formatTokens(
          usage.totals.tokens,
        )} tokens_\n_${usage.start} → ${usage.end}_`,
      )
      if (usage.models.length === 0) {
        lines.push("")
        lines.push("_No account spend recorded for this period._")
      } else {
        lines.push("")
        const shown = usage.models.slice(0, limit)
        lines.push(
          ...modelTable(
            shown.map((model) => ({
              model: model.model,
              requests: model.requests,
              tokens: model.tokens,
              costUsd: model.costUsd,
            })),
            usage.totals.costUsd,
          ),
        )
        if (usage.models.length > shown.length) {
          lines.push("")
          lines.push(`_… and ${usage.models.length - shown.length} more model(s) (list truncated by limit ${limit})._`)
        }
        if (usage.truncated) {
          lines.push("")
          lines.push("> The OpenRouter analytics response reports truncated results.")
        }
      }
    } else {
      lines.push("")
      lines.push(`_${accountUsageReason(snapshot)}_`)
    }
  }

  if (snapshot.fetchedOkAt) {
    lines.push("")
    lines.push(`_Last refresh: ${formatDateTime(snapshot.fetchedOkAt)}_`)
  }

  return lines.join("\n")
}

export interface PromosTextOptions {
  sort?: PromoSort
  limit?: number
}

/** Markdown list of the OpenRouter models currently on promotion, used by the openrouter_promos tool. */
export function buildPromosText(snapshot: Snapshot, options: PromosTextOptions = {}): string {
  const sort: PromoSort = options.sort === "popularity" ? "popularity" : "discount"
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 5)))
  const lines: string[] = ["## OpenRouter models on promotion"]
  const promos = snapshot.promos

  if (!promos) {
    lines.push("")
    lines.push(`_${snapshot.errors.promos ?? "OpenRouter promotions list unavailable."}_`)
    return lines.join("\n")
  }

  const ranked = rankPromos(promos.models, sort)
  if (ranked.length === 0) {
    lines.push("")
    lines.push("_No models on promotion right now._")
    return lines.join("\n")
  }

  const shown = ranked.slice(0, limit)
  const orderLabel = sort === "popularity" ? "most used first" : "largest discount first"
  lines.push(
    `_${formatNumber(promos.totalDiscounted)} model(s) on promotion · ${orderLabel} · prices in USD per million tokens_`,
  )
  lines.push("")
  lines.push("| Model | Discount | Input / M | Output / M | Context | Requests |")
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |")
  for (const model of shown) {
    lines.push(
      `| \`${model.id}\` | -${formatNumber(model.discountPercent)}% | ${formatUsd(
        model.promptPerMillionUsd,
      )} | ${formatUsd(model.completionPerMillionUsd)} | ${formatTokens(model.contextLength)} | ${formatNumber(
        model.requests,
      )} |`,
    )
  }
  if (ranked.length > shown.length) {
    lines.push("")
    lines.push(`_… and ${ranked.length - shown.length} more model(s) on promotion (limit: ${limit})._`)
  }
  if (snapshot.errors.promos) {
    lines.push("")
    lines.push(`> ${snapshot.errors.promos}`)
  }

  return lines.join("\n")
}

function orchestratorRouteTable(routes: readonly OrchestratorRoute[]): string[] {
  const lines = [
    "| Task | Model | Promo | Input / M | Output / M | Estimated cost / request |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
  ]
  for (const route of routes) {
    lines.push(
      `| ${route.label}${route.forced ? " (forced)" : ""} | \`${route.modelID}\` | ${
        route.promo ? `-${formatDiscount(route.discountPercent)}%` : "—"
      } | ${formatUsd(route.inputPerMillionUsd)} | ${formatUsd(route.outputPerMillionUsd)} | ${formatUsd(
        route.estimatedCostUsd,
      )} |`,
    )
  }
  return lines
}

function orchestratorModeLabel(mode: OrchestratorMode): string {
  return mode === "promo" ? "promo (cheapest on promotion)" : "eco (cheapest overall)"
}

/** Markdown routing table used by the openrouter_orchestrator tool and the home dialog. */
export function buildOrchestratorText(snapshot: Snapshot, options: { limit?: number } = {}): string {
  const limit = Math.max(1, Math.min(ORCHESTRATOR_ROUTE_LIMIT, Math.floor(options.limit ?? ORCHESTRATOR_ROUTE_LIMIT)))
  const lines: string[] = ["## OpenRouter model orchestrator"]
  const orchestrator = snapshot.orchestrator

  if (!orchestrator) {
    lines.push("")
    lines.push("_Orchestrator unavailable._")
    return lines.join("\n")
  }

  const routes = orchestrator.routes.slice(0, limit)
  lines.push("")
  lines.push(
    `_${orchestrator.enabled ? "Enabled" : "Disabled"} · mode ${orchestratorModeLabel(orchestrator.mode)} · provider \`${
      orchestrator.providerID
    }\` · ${formatNumber(orchestrator.routes.length)} task(s) routed_`,
  )
  const chosen = chosenOrchestratorModel(snapshot)
  if (chosen) {
    const taskLabel = ORCHESTRATOR_TASK_LABELS[chosen.task]
    if (chosen.error && chosen.changed === false) {
      lines.push(`_No eligible model for the last task (${taskLabel})._`)
    } else {
      const name = chosen.modelName && chosen.modelName !== chosen.modelID ? ` — ${chosen.modelName}` : ""
      const promo = chosen.promo ? ` · promo -${formatDiscount(chosen.discountPercent)}%` : ""
      const origin = chosen.source === "preview" ? " (default route)" : ""
      lines.push(`_Chosen model: \`${chosen.modelID}\`${name} · task ${taskLabel}${promo}${origin}_`)
    }
  }
  const forced = Object.entries(orchestrator.configuredRoutes ?? {})
  if (forced.length > 0) {
    lines.push(`_Forced routes: ${forced.map(([task, model]) => `${task} → \`${model}\``).join(" · ")}._`)
  }
  if (orchestrator.error) {
    lines.push("")
    lines.push(`> ${orchestrator.error}`)
  }
  if (routes.length === 0) {
    lines.push("")
    lines.push("_No eligible model right now (check the OpenRouter models available in OpenCode)._")
  } else {
    lines.push("")
    lines.push(...orchestratorRouteTable(routes))
    lines.push("")
    lines.push("_Estimated cost for one typical request per task, promo prices applied (USD per million tokens)._")
  }
  if (orchestrator.lastDecision) {
    const decision = orchestrator.lastDecision
    const chosenName = decision.modelName && decision.modelName !== decision.toModelID ? ` (${decision.modelName})` : ""
    lines.push("")
    lines.push(
      `_Last decision: ${ORCHESTRATOR_TASK_LABELS[decision.task]} (${decision.kind}) · \`${decision.fromModelID}\` → \`${
        decision.toModelID
      }\`${chosenName}${decision.changed ? "" : " (unchanged)"}${decision.promo ? ` · promo -${formatDiscount(decision.discountPercent)}%` : ""}${
        decision.error ? ` · ${decision.error}` : ""
      } · ${formatDateTime(decision.at)}._`,
    )
  }
  return lines.join("\n")
}

const ORCHESTRATOR_ROUTE_LIMIT = 20

export interface RouteRecommendationTextOptions {
  mode?: OrchestratorMode
  providerID?: string
  applied?: boolean
  applyError?: string
}

/** Markdown recommendation for one prompt/task, used by the openrouter_orchestrator tool. */
export function buildRouteRecommendationText(result: RouteModelResult, options: RouteRecommendationTextOptions = {}): string {
  const mode = options.mode ?? result.mode
  const providerID = options.providerID ?? result.selected?.providerID ?? "openrouter"
  const lines: string[] = [`## OpenRouter orchestrator — ${ORCHESTRATOR_TASK_LABELS[result.task]}`]
  lines.push("")
  lines.push(
    `_Task \`${result.task}\` (${result.classification.reason}) · mode ${mode} · provider \`${providerID}\` · ${formatNumber(
      result.eligibleCount,
    )} eligible model(s), ${formatNumber(result.promoEligibleCount)} on promo_`,
  )

  const selected = result.selected
  if (!selected) {
    lines.push("")
    lines.push(`_${result.error ?? "No eligible model."}_`)
    return lines.join("\n")
  }

  const badge = selected.promo ? `promo -${formatDiscount(selected.discountPercent)}%` : "off promo"
  lines.push("")
  lines.push(
    `- **Chosen model**: \`${selected.modelID}\` (${badge}${selected.forced ? ", forced route" : ""})`,
  )
  if (selected.name && selected.name !== selected.modelID) lines.push(`- **Model name**: ${selected.name}`)
  lines.push(
    `- **Estimated request cost**: ${formatUsd(selected.estimatedCostUsd)} (list price: ${formatUsd(selected.listCostUsd)})`,
  )
  lines.push(
    `- **Effective price**: ${formatUsd(selected.inputPerMillionUsd)} / M input · ${formatUsd(
      selected.outputPerMillionUsd,
    )} / M output`,
  )
  lines.push(
    `- **Sizing**: ~${formatNumber(selected.estimatedInputTokens)} input tokens, ~${formatNumber(
      selected.estimatedOutputTokens,
    )} output${selected.contextLength > 0 ? ` · context ${formatTokens(selected.contextLength)}` : ""}`,
  )
  lines.push(`- **Reason**: ${selected.reason}`)
  if (options.applied) lines.push("- **Applied to session**: yes")
  if (options.applyError) lines.push(`- **Could not apply to session**: ${options.applyError}`)

  if (result.alternatives.length > 0) {
    lines.push("")
    lines.push("### Alternatives")
    lines.push("")
    lines.push("| Model | Promo | Input / M | Output / M | Estimated cost |")
    lines.push("| --- | ---: | ---: | ---: | ---: |")
    for (const alternative of result.alternatives) {
      lines.push(
        `| \`${alternative.modelID}\` | ${
          alternative.promo ? `-${formatDiscount(alternative.discountPercent)}%` : "—"
        } | ${formatUsd(alternative.inputPerMillionUsd)} | ${formatUsd(alternative.outputPerMillionUsd)} | ${formatUsd(
          alternative.estimatedCostUsd,
        )} |`,
      )
    }
  }
  return lines.join("\n")
}
