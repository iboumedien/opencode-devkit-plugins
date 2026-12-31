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

const FR_NUMBER = new Intl.NumberFormat("fr-FR")
const FR_COMPACT = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 })
const FR_PERCENT = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 })
const FR_DECIMAL_CACHE = new Map<number, Intl.NumberFormat>()

function decimalFormat(digits: number): Intl.NumberFormat {
  let format = FR_DECIMAL_CACHE.get(digits)
  if (!format) {
    format = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    FR_DECIMAL_CACHE.set(digits, format)
  }
  return format
}

function cleanSpaces(value: string): string {
  // Intl uses narrow no-break spaces in French; terminals and tests are happier with plain spaces.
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
  return cleanSpaces(FR_NUMBER.format(Math.round(value)))
}

export function formatTokens(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  if (Math.abs(value) < 1000) return formatNumber(value)
  return cleanSpaces(FR_COMPACT.format(value))
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "—"
  return cleanSpaces(FR_PERCENT.format(value))
}

/** Format a discount percentage without a trailing ",0" (70 -> "70", 12.5 -> "12,5"). */
export function formatDiscount(value: number): string {
  if (!Number.isFinite(value)) return "—"
  const digits = Math.abs(value - Math.round(value)) < 1e-9 ? 0 : 1
  return cleanSpaces(decimalFormat(digits).format(value))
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

export function formatDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp))
}

export function formatTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—"
  return new Intl.DateTimeFormat("fr-FR", {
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

/** Compact model label for narrow terminal columns. */
export function shortModel(model: string, max = 28): string {
  const clean = model.trim()
  if (!clean) return "(modèle inconnu)"
  if (clean.length <= max) return clean
  const slash = clean.indexOf("/")
  const withoutAuthor = slash >= 0 ? clean.slice(slash + 1) : clean
  if (withoutAuthor.length <= max) return withoutAuthor
  return `${withoutAuthor.slice(0, Math.max(1, max - 1))}…`
}

export function backfillLabel(backfill: BackfillState): string {
  switch (backfill.status) {
    case "pending":
      return "historique en attente d'import"
    case "running":
      return `import de l'historique… (${backfill.scannedSessions} session(s))`
    case "done":
      return `historique importé (${backfill.scannedSessions} session(s), ${backfill.importedMessages} message(s))`
    case "skipped":
      return "import de l'historique désactivé"
    case "failed":
      return `import de l'historique interrompu${backfill.error ? ` : ${backfill.error}` : ""}`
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
  return "Usage par modèle du compte indisponible : ajoutez une clé de gestion OpenRouter (option managementKey ou variable OPENROUTER_MANAGEMENT_KEY)."
}

/** Markdown summary used by the openrouter_balance tool and the home dialog fallback. */
export function buildBalanceText(snapshot: Snapshot): string {
  const c = creditSummary(snapshot)
  const lines: string[] = ["## Crédit OpenRouter"]

  if (c.remaining !== null) {
    const suffix = c.remainingSource === "account" ? "compte" : "plafond de la clé"
    lines.push(`- **Crédit restant (en cours, ${suffix})** : ${formatUsd(c.remaining)}`)
  } else {
    lines.push("- **Crédit restant (en cours)** : indisponible")
  }

  if (snapshot.account) {
    lines.push(
      `- **Crédit consommé (compte)** : ${formatUsd(snapshot.account.totalUsage)} sur ${formatUsd(snapshot.account.totalCredits)} achetés`,
    )
    if (snapshot.account.grantCredits !== undefined) {
      const grantRemaining = snapshot.account.grantCredits - (snapshot.account.grantUsage ?? 0)
      lines.push(
        `- **Crédits promotionnels actifs** : ${formatUsd(grantRemaining)} restants sur ${formatUsd(snapshot.account.grantCredits)}`,
      )
    }
  }

  if (snapshot.key) {
    const key = snapshot.key
    if (key.limit !== null) {
      lines.push(
        `- **Plafond de la clé** : ${formatUsd(key.limitRemaining ?? 0)} restants sur ${formatUsd(key.limit)}${
          key.limitReset ? ` (réinitialisation : ${key.limitReset})` : ""
        }`,
      )
    } else {
      lines.push("- **Plafond de la clé** : aucun plafond configuré")
    }
    lines.push(
      `- **Dépenses de la clé** : aujourd'hui ${formatUsd(key.usageDaily)} · semaine ${formatUsd(
        key.usageWeekly,
      )} · mois ${formatUsd(key.usageMonthly)} · total ${formatUsd(key.usage)}`,
    )
    if (key.effectiveBudget) {
      const budget = key.effectiveBudget
      const reset = budget.resetInterval ? ` (${budget.resetInterval})` : ""
      lines.push(
        `- **Budget effectif** : ${formatUsd(budget.remainingUsd)} restants sur ${formatUsd(budget.limitUsd)}${reset}`,
      )
    }
    if (key.freeModelDailyRequests) {
      lines.push(
        `- **Modèles gratuits aujourd'hui** : ${formatNumber(key.freeModelDailyRequests.used)} / ${formatNumber(
          key.freeModelDailyRequests.limit,
        )} requêtes`,
      )
    }
    if (key.expiresAt) lines.push(`- **Expiration de la clé** : ${key.expiresAt}`)
  }

  const local = snapshot.local
  lines.push(
    `- **Suivi local OpenCode** : ${formatUsd(c.localTotal)} sur ${formatNumber(local.totals.requests)} requête(s) · aujourd'hui ${formatUsd(
      c.localToday,
    )} · ce mois ${formatUsd(c.localMonth)} · ${local.models.length} modèle(s)`,
  )
  if (local.backfill.status === "running" || local.backfill.status === "pending" || local.backfill.status === "failed") {
    lines.push(`- **Historique local** : ${backfillLabel(local.backfill)}`)
  }
  if (snapshot.fetchedOkAt) {
    lines.push(`- **Dernière actualisation** : ${formatDateTime(snapshot.fetchedOkAt)}`)
  }

  if (!snapshot.source.hasApiKey && !snapshot.source.hasManagementKey) {
    lines.push("")
    lines.push(
      "Aucune clé OpenRouter détectée. Configurez le provider OpenRouter dans OpenCode, ou définissez `OPENROUTER_API_KEY` (et éventuellement `OPENROUTER_MANAGEMENT_KEY`).",
    )
  }

  const notes: string[] = []
  if (snapshot.errors.key) notes.push(`Clé : ${snapshot.errors.key}`)
  if (snapshot.errors.credits) notes.push(snapshot.errors.credits)
  if (snapshot.errors.general) notes.push(snapshot.errors.general)
  if (notes.length > 0) {
    lines.push("")
    for (const note of notes) lines.push(`> ${note}`)
  }

  return lines.join("\n")
}

function modelTable(models: readonly { model: string; requests: number; tokens: number; costUsd: number }[], totalCost: number): string[] {
  const lines = ["| Modèle | Requêtes | Tokens | Coût | Part |", "| --- | ---: | ---: | ---: | ---: |"]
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
  const lines: string[] = ["## Usage OpenRouter par modèle"]

  if (source === "local" || source === "both") {
    const local = snapshot.local
    const models = local.models
    const totalCost = local.totals.costUsd
    lines.push("")
    lines.push("### OpenCode (suivi local)")
    lines.push(
      `_${formatNumber(local.totals.requests)} requête(s) · ${formatUsd(totalCost)} · ${formatTokens(
        local.totals.totalTokens,
      )} tokens · aujourd'hui ${formatUsd(local.periods.today.costUsd)} · ce mois ${formatUsd(
        local.periods.month.costUsd,
      )}${local.since ? ` · depuis le ${formatDate(local.since)}` : ""}_`,
    )
    if (models.length === 0) {
      lines.push("")
      lines.push("_Aucun usage OpenRouter local enregistré pour l'instant._")
      if (local.backfill.status !== "done" && local.backfill.status !== "skipped") {
        lines.push(`_Historique local : ${backfillLabel(local.backfill)}._`)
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
        lines.push(`_… et ${rest.length} autre(s) modèle(s) pour ${formatUsd(restCost)} au total._`)
      }
    }
  }

  if (source === "account" || source === "both") {
    const usage = snapshot.accountUsage
    lines.push("")
    lines.push("### Compte OpenRouter (mois en cours, UTC)")
    if (usage) {
      lines.push(
        `_${formatNumber(usage.totals.requests)} requête(s) · ${formatUsd(usage.totals.costUsd)} (dont ${formatUsd(
          usage.totals.creditsUsd,
        )} de crédits OpenRouter${usage.totals.byokUsd > 0 ? ` et ${formatUsd(usage.totals.byokUsd)} BYOK` : ""}) · ${formatTokens(
          usage.totals.tokens,
        )} tokens_\n_${usage.start} → ${usage.end}_`,
      )
      if (usage.models.length === 0) {
        lines.push("")
        lines.push("_Aucune dépense enregistrée sur le compte pour cette période._")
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
          lines.push(`_… et ${usage.models.length - shown.length} autre(s) modèle(s) (liste tronquée par la limite de ${limit})._`)
        }
        if (usage.truncated) {
          lines.push("")
          lines.push("> La réponse analytique d'OpenRouter indique que les résultats sont tronqués.")
        }
      }
    } else {
      lines.push("")
      lines.push(`_${accountUsageReason(snapshot)}_`)
    }
  }

  if (snapshot.fetchedOkAt) {
    lines.push("")
    lines.push(`_Dernière actualisation : ${formatDateTime(snapshot.fetchedOkAt)}_`)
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
  const lines: string[] = ["## Modèles OpenRouter en promotion"]
  const promos = snapshot.promos

  if (!promos) {
    lines.push("")
    lines.push(`_${snapshot.errors.promos ?? "Liste des promotions OpenRouter indisponible."}_`)
    return lines.join("\n")
  }

  const ranked = rankPromos(promos.models, sort)
  if (ranked.length === 0) {
    lines.push("")
    lines.push("_Aucun modèle en promotion pour l'instant._")
    return lines.join("\n")
  }

  const shown = ranked.slice(0, limit)
  const orderLabel = sort === "popularity" ? "les plus utilisés d'abord" : "remise la plus forte d'abord"
  lines.push(
    `_${formatNumber(promos.totalDiscounted)} modèle(s) en promotion · ${orderLabel} · prix en USD par million de tokens_`,
  )
  lines.push("")
  lines.push("| Modèle | Remise | Entrée / M | Sortie / M | Contexte | Requêtes |")
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |")
  for (const model of shown) {
    lines.push(
      `| \`${model.id}\` | -${formatNumber(model.discountPercent)} % | ${formatUsd(
        model.promptPerMillionUsd,
      )} | ${formatUsd(model.completionPerMillionUsd)} | ${formatTokens(model.contextLength)} | ${formatNumber(
        model.requests,
      )} |`,
    )
  }
  if (ranked.length > shown.length) {
    lines.push("")
    lines.push(`_… et ${ranked.length - shown.length} autre(s) modèle(s) en promotion (limite : ${limit})._`)
  }
  if (snapshot.errors.promos) {
    lines.push("")
    lines.push(`> ${snapshot.errors.promos}`)
  }

  return lines.join("\n")
}

function orchestratorRouteTable(routes: readonly OrchestratorRoute[]): string[] {
  const lines = [
    "| Tâche | Modèle | Promo | Entrée / M | Sortie / M | Coût estimé / requête |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
  ]
  for (const route of routes) {
    lines.push(
      `| ${route.label}${route.forced ? " (forcée)" : ""} | \`${route.modelID}\` | ${
        route.promo ? `-${formatDiscount(route.discountPercent)} %` : "—"
      } | ${formatUsd(route.inputPerMillionUsd)} | ${formatUsd(route.outputPerMillionUsd)} | ${formatUsd(
        route.estimatedCostUsd,
      )} |`,
    )
  }
  return lines
}

function orchestratorModeLabel(mode: OrchestratorMode): string {
  return mode === "promo" ? "promo (la moins chère en promotion)" : "éco (la moins chère, promo appliquée)"
}

/** Markdown routing table used by the openrouter_orchestrator tool and the home dialog. */
export function buildOrchestratorText(snapshot: Snapshot, options: { limit?: number } = {}): string {
  const limit = Math.max(1, Math.min(ORCHESTRATOR_ROUTE_LIMIT, Math.floor(options.limit ?? ORCHESTRATOR_ROUTE_LIMIT)))
  const lines: string[] = ["## Orchestrateur de modèles OpenRouter"]
  const orchestrator = snapshot.orchestrator

  if (!orchestrator) {
    lines.push("")
    lines.push("_Orchestrateur indisponible._")
    return lines.join("\n")
  }

  const routes = orchestrator.routes.slice(0, limit)
  lines.push("")
  lines.push(
    `_${orchestrator.enabled ? "Activé" : "Désactivé"} · mode ${orchestratorModeLabel(orchestrator.mode)} · fournisseur \`${
      orchestrator.providerID
    }\` · ${formatNumber(orchestrator.routes.length)} tâche(s) routée(s)_`,
  )
  const chosen = chosenOrchestratorModel(snapshot)
  if (chosen) {
    const taskLabel = ORCHESTRATOR_TASK_LABELS[chosen.task]
    if (chosen.error && chosen.changed === false) {
      lines.push(`_Aucun modèle éligible pour la dernière tâche (${taskLabel})._`)
    } else {
      const name = chosen.modelName && chosen.modelName !== chosen.modelID ? ` — ${chosen.modelName}` : ""
      const promo = chosen.promo ? ` · promo -${formatDiscount(chosen.discountPercent)} %` : ""
      const origin = chosen.source === "preview" ? " (route par défaut)" : ""
      lines.push(`_Modèle choisi : \`${chosen.modelID}\`${name} · tâche ${taskLabel}${promo}${origin}_`)
    }
  }
  const forced = Object.entries(orchestrator.configuredRoutes ?? {})
  if (forced.length > 0) {
    lines.push(`_Routes forcées : ${forced.map(([task, model]) => `${task} → \`${model}\``).join(" · ")}._`)
  }
  if (orchestrator.error) {
    lines.push("")
    lines.push(`> ${orchestrator.error}`)
  }
  if (routes.length === 0) {
    lines.push("")
    lines.push("_Aucun modèle éligible pour l'instant (vérifiez les modèles OpenRouter disponibles dans OpenCode)._")
  } else {
    lines.push("")
    lines.push(...orchestratorRouteTable(routes))
    lines.push("")
    lines.push("_Coût estimé pour une requête typique de chaque tâche, prix promo appliqués (USD par million de tokens)._")
  }
  if (orchestrator.lastDecision) {
    const decision = orchestrator.lastDecision
    const chosenName = decision.modelName && decision.modelName !== decision.toModelID ? ` (${decision.modelName})` : ""
    lines.push("")
    lines.push(
      `_Dernière décision : ${ORCHESTRATOR_TASK_LABELS[decision.task]} (${decision.kind}) · \`${decision.fromModelID}\` → \`${
        decision.toModelID
      }\`${chosenName}${decision.changed ? "" : " (inchangé)"}${decision.promo ? ` · promo -${formatDiscount(decision.discountPercent)} %` : ""}${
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
  const lines: string[] = [`## Orchestrateur OpenRouter — ${ORCHESTRATOR_TASK_LABELS[result.task]}`]
  lines.push("")
  lines.push(
    `_Tâche \`${result.task}\` (${result.classification.reason}) · mode ${mode} · fournisseur \`${providerID}\` · ${formatNumber(
      result.eligibleCount,
    )} modèle(s) éligible(s), ${formatNumber(result.promoEligibleCount)} en promo_`,
  )

  const selected = result.selected
  if (!selected) {
    lines.push("")
    lines.push(`_${result.error ?? "Aucun modèle éligible."}_`)
    return lines.join("\n")
  }

  const badge = selected.promo ? `promo -${formatDiscount(selected.discountPercent)} %` : "hors promo"
  lines.push("")
  lines.push(
    `- **Modèle choisi** : \`${selected.modelID}\` (${badge}${selected.forced ? ", route forcée" : ""})`,
  )
  if (selected.name && selected.name !== selected.modelID) lines.push(`- **Nom du modèle** : ${selected.name}`)
  lines.push(
    `- **Coût estimé de la requête** : ${formatUsd(selected.estimatedCostUsd)} (prix liste : ${formatUsd(selected.listCostUsd)})`,
  )
  lines.push(
    `- **Prix effectif** : ${formatUsd(selected.inputPerMillionUsd)} / M en entrée · ${formatUsd(
      selected.outputPerMillionUsd,
    )} / M en sortie`,
  )
  lines.push(
    `- **Dimensionnement** : ~${formatNumber(selected.estimatedInputTokens)} tokens d'entrée, ~${formatNumber(
      selected.estimatedOutputTokens,
    )} de sortie${selected.contextLength > 0 ? ` · contexte ${formatTokens(selected.contextLength)}` : ""}`,
  )
  lines.push(`- **Justification** : ${selected.reason}`)
  if (options.applied) lines.push("- **Appliqué à la session** : oui")
  if (options.applyError) lines.push(`- **Application à la session impossible** : ${options.applyError}`)

  if (result.alternatives.length > 0) {
    lines.push("")
    lines.push("### Alternatives")
    lines.push("")
    lines.push("| Modèle | Promo | Entrée / M | Sortie / M | Coût estimé |")
    lines.push("| --- | ---: | ---: | ---: | ---: |")
    for (const alternative of result.alternatives) {
      lines.push(
        `| \`${alternative.modelID}\` | ${
          alternative.promo ? `-${formatDiscount(alternative.discountPercent)} %` : "—"
        } | ${formatUsd(alternative.inputPerMillionUsd)} | ${formatUsd(alternative.outputPerMillionUsd)} | ${formatUsd(
          alternative.estimatedCostUsd,
        )} |`,
      )
    }
  }
  return lines.join("\n")
}
