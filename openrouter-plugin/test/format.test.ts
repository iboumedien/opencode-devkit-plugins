import { describe, expect, test } from "bun:test"
import {
  backfillLabel,
  buildBalanceText,
  buildOrchestratorText,
  buildPromosText,
  buildRouteRecommendationText,
  buildUsageText,
  formatDiscount,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  formatUsd,
  formatUsdFixed,
  shortModel,
} from "../src/format.ts"
import { normalizeModelInfo, routeModel, type OrchestratorModelInfo } from "../src/orchestrator.ts"
import { creditSummary, type OrchestratorRoute, type LocalModelUsage, type Snapshot } from "../src/types.ts"

function localModel(overrides: Partial<LocalModelUsage> & { modelID: string }): LocalModelUsage {
  return {
    key: `openrouter\u0000${overrides.modelID}`,
    providerID: "openrouter",
    costUsd: 1,
    requests: 2,
    inputTokens: 1000,
    outputTokens: 200,
    reasoningTokens: 50,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 1200,
    firstUsedAt: Date.UTC(2026, 11, 1),
    lastUsedAt: Date.UTC(2026, 11, 29, 10, 0, 0),
    ...overrides,
  }
}

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    version: 1,
    fetchedAt: Date.UTC(2026, 11, 29, 16, 45, 12),
    fetchedOkAt: Date.UTC(2026, 11, 29, 16, 45, 12),
    source: {
      baseUrl: "https://openrouter.ai/api/v1",
      hasApiKey: true,
      hasManagementKey: false,
      keyOrigin: "provider",
    },
    account: {
      totalCredits: 20,
      totalUsage: 4.524279019,
      remaining: 15.475720981,
      fetchedAt: Date.UTC(2026, 11, 29, 16, 45, 12),
    },
    key: {
      label: "sk-or-v1-a29...fee",
      isManagementKey: false,
      isFreeTier: false,
      limit: 30,
      limitRemaining: 26.319796506,
      limitReset: null,
      usage: 3.680203494,
      usageDaily: 0.145694176,
      usageWeekly: 0.193153533,
      usageMonthly: 3.407457697,
    },
    local: {
      generatedAt: Date.UTC(2026, 11, 29, 16, 45, 12),
      since: Date.UTC(2026, 11, 1),
      totals: {
        costUsd: 1.5,
        requests: 3,
        inputTokens: 2000,
        outputTokens: 400,
        reasoningTokens: 100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 2400,
        firstUsedAt: Date.UTC(2026, 11, 1),
        lastUsedAt: Date.UTC(2026, 11, 29, 10, 0, 0),
      },
      periods: {
        today: { costUsd: 0.5, requests: 1, totalTokens: 1200 },
        month: { costUsd: 1.5, requests: 3, totalTokens: 2400 },
      },
      models: [
        localModel({ modelID: "openai/gpt-6.3-astra", costUsd: 1.2, requests: 2, totalTokens: 2000 }),
        localModel({ modelID: "deepseek/deepseek-v4.1-flash-1214", costUsd: 0.3, requests: 1, totalTokens: 400 }),
      ],
      backfill: { status: "done", scannedSessions: 12, importedMessages: 48 },
    },
    errors: {},
    ...overrides,
  }
}

describe("formatting helpers", () => {
  test("formatDiscount keeps integers clean and one decimal for fractional promotions", () => {
    expect(formatDiscount(70)).toBe("70")
    expect(formatDiscount(12.5)).toBe("12,5")
    expect(formatDiscount(0.5)).toBe("0,5")
  })

  test("formatUsd keeps precision useful for micro spend", () => {
    expect(formatUsd(0)).toBe("0,00 $")
    expect(formatUsd(15.475720981)).toBe("15,48 $")
    expect(formatUsd(3.407457697)).toBe("3,41 $")
    expect(formatUsd(0.145694176)).toBe("0,15 $")
    expect(formatUsd(0.015)).toBe("0,015 $")
    expect(formatUsd(0.0042)).toBe("0,0042 $")
    expect(formatUsd(0.0000123)).toBe("0,000012 $")
    expect(formatUsd(null)).toBe("—")
    expect(formatUsdFixed(15.475720981)).toBe("15,48 $")
  })

  test("tokens, percentages and relative time", () => {
    expect(formatTokens(999)).toBe("999")
    expect(formatTokens(12_345)).toContain("12,3")
    expect(formatTokens(1_234_567)).toContain("1,2")
    expect(formatPercent(0.256)).toBe("25,6 %")
    const now = 1_000_000
    expect(formatRelativeTime(now - 2_000, now)).toBe("à l'instant")
    expect(formatRelativeTime(now - 12_000, now)).toBe("il y a 12 s")
    expect(formatRelativeTime(now - 180_000, now)).toBe("il y a 3 min")
    expect(formatRelativeTime(now - 7_200_000, now)).toBe("il y a 2 h")
    expect(formatRelativeTime(null, now)).toBe("jamais")
  })

  test("shortModel keeps the author when it fits, then falls back to the model slug", () => {
    expect(shortModel("openai/gpt-6.3-astra", 28)).toBe("openai/gpt-6.3-astra")
    expect(shortModel("openai/gpt-6.3-astra", 16)).toBe("gpt-6.3-astra")
    expect(shortModel("deepseek/deepseek-v4.1-flash-1214", 22)).toBe("deepseek-v4.1-flash-1…")
    expect(shortModel("", 10)).toBe("(modèle inconnu)")
  })

  test("backfillLabel describes import states", () => {
    expect(backfillLabel({ status: "pending", scannedSessions: 0, importedMessages: 0 })).toContain("en attente")
    expect(backfillLabel({ status: "running", scannedSessions: 10, importedMessages: 2 })).toContain("10 session")
    expect(backfillLabel({ status: "done", scannedSessions: 12, importedMessages: 48 })).toContain("12 session")
    expect(backfillLabel({ status: "skipped", scannedSessions: 0, importedMessages: 0 })).toContain("désactivé")
    expect(backfillLabel({ status: "failed", scannedSessions: 3, importedMessages: 1, error: "boom" })).toContain("boom")
  })
})

describe("creditSummary", () => {
  test("prefers the account balance and falls back to the key cap", () => {
    const full = creditSummary(makeSnapshot())
    expect(full.remaining).toBeCloseTo(15.475720981)
    expect(full.remainingSource).toBe("account")
    expect(full.total).toBe(20)
    expect(full.spent).toBeCloseTo(4.524279019)
    expect(full.keyLimitRemaining).toBeCloseTo(26.319796506)
    expect(full.today).toBeCloseTo(0.145694176)
    expect(full.localTotal).toBe(1.5)

    const withoutAccount = creditSummary(makeSnapshot({ account: undefined }))
    expect(withoutAccount.remaining).toBeCloseTo(26.319796506)
    expect(withoutAccount.remainingSource).toBe("key")
    expect(withoutAccount.total).toBe(30)
    expect(withoutAccount.spent).toBeCloseTo(3.680203494)

    const withoutKey = creditSummary(makeSnapshot({ key: undefined }))
    expect(withoutKey.remaining).toBeCloseTo(15.475720981)
    expect(withoutKey.today).toBeNull()
    expect(withoutKey.month).toBeNull()

    const nothing = creditSummary(makeSnapshot({ account: undefined, key: undefined }))
    expect(nothing.remaining).toBeNull()
    expect(nothing.remainingSource).toBeNull()
  })
})

describe("tool text reports", () => {
  test("buildBalanceText reports remaining, consumed, key cap and local tracking", () => {
    const text = buildBalanceText(makeSnapshot())
    expect(text).toContain("Crédit restant (en cours, compte)")
    expect(text).toContain("15,48 $")
    expect(text).toContain("Crédit consommé (compte)")
    expect(text).toContain("4,52 $")
    expect(text).toContain("Plafond de la clé")
    expect(text).toContain("26,32 $")
    expect(text).toContain("Dépenses de la clé")
    expect(text).toContain("Suivi local OpenCode")
    expect(text).toContain("3 requête(s)")
  })

  test("buildBalanceText explains fallbacks and missing keys", () => {
    const withoutAccount = buildBalanceText(
      makeSnapshot({
        account: undefined,
        errors: { credits: "Solde du compte indisponible avec cette clé." },
      }),
    )
    expect(withoutAccount).toContain("Crédit restant (en cours, plafond de la clé)")
    expect(withoutAccount).toContain("> Solde du compte indisponible")

    const noKey = buildBalanceText(
      makeSnapshot({
        account: undefined,
        key: undefined,
        source: { baseUrl: "https://openrouter.ai/api/v1", hasApiKey: false, hasManagementKey: false, keyOrigin: "none" },
      }),
    )
    expect(noKey).toContain("Aucune clé OpenRouter détectée")
  })

  test("buildUsageText renders local and account tables with a limit", () => {
    const snapshot = makeSnapshot({
      accountUsage: {
        period: "month",
        start: "2026-12-01T00:00:00Z",
        end: "2026-12-29T16:45:12Z",
        fetchedAt: Date.UTC(2026, 11, 29, 16, 45, 12),
        models: [
          { model: "openai/gpt-6.3-astra", requests: 40, tokens: 12000, costUsd: 2.5, creditsUsd: 2.5, byokUsd: 0 },
          { model: "deepseek/deepseek-v4.1-flash-1214", requests: 10, tokens: 3000, costUsd: 0.5, creditsUsd: 0.5, byokUsd: 0 },
        ],
        totals: { costUsd: 3, creditsUsd: 3, byokUsd: 0, tokens: 15000, requests: 50 },
        truncated: false,
      },
    })

    const both = buildUsageText(snapshot, { limit: 1 })
    expect(both).toContain("### OpenCode (suivi local)")
    expect(both).toContain("### Compte OpenRouter (mois en cours, UTC)")
    expect(both).toContain("`openai/gpt-6.3-astra`")
    expect(both).toContain("… et 1 autre(s) modèle(s) pour 0,30 $ au total.")
    expect(both).toContain("… et 1 autre(s) modèle(s) (liste tronquée par la limite de 1).")
    expect(both).toContain("| 80 % |")
    expect(both).toContain("| 83,3 % |")

    const localOnly = buildUsageText(snapshot, { source: "local", limit: 10 })
    expect(localOnly).toContain("### OpenCode (suivi local)")
    expect(localOnly).not.toContain("### Compte OpenRouter")

    const withoutAnalytics = buildUsageText(makeSnapshot({ errors: { analytics: "Clé de gestion requise." } }), {
      source: "account",
    })
    expect(withoutAnalytics).toContain("Clé de gestion requise.")

    const defaultHint = buildUsageText(makeSnapshot(), { source: "account" })
    expect(defaultHint).toContain("managementKey")
  })

  test("buildPromosText lists the best promo deals by discount then popularity", () => {
    const promo = (id: string, discountPercent: number, requests: number, prompt: number, completion: number, context = 131072) => ({
      id,
      name: id,
      discountPercent,
      promptPerMillionUsd: prompt,
      completionPerMillionUsd: completion,
      contextLength: context,
      requests,
    })
    const snapshot = makeSnapshot({
      promos: {
        fetchedAt: Date.UTC(2026, 11, 29, 16, 45, 12),
        totalDiscounted: 8,
        models: [
          promo("mistralai/mistral-5-flash", 50, 91_820_384, 0.084, 0.24, 262144),
          promo("tencent/hy4.1-flash", 50, 206_600_231, 0.035, 0.1405, 1048576),
          promo("upstage/solar-mini-4-5", 70, 258_391_331, 0.03, 0.12),
          promo("qwen/qwen4-35b-a3b", 50, 153_931_219, 0.02, 0.15),
          promo("xiaomi/mimo-v2.6-flash", 50, 30_591_546, 0.07, 0.14),
          promo("tencent/hy4", 50, 3_260_373, 0.417, 1.2505),
          promo("scaledown/toolcall-fast", 20, 13_609, 0.04, 0),
          promo("~moonshotai/kimi-pro-latest", 10, 223_924, 1.53, 7.2),
        ],
      },
    })

    const text = buildPromosText(snapshot)
    expect(text).toContain("## Modèles OpenRouter en promotion")
    expect(text).toContain("8 modèle(s) en promotion · remise la plus forte d'abord")
    expect(text).toContain("| `upstage/solar-mini-4-5` | -70 % | 0,030 $ | 0,12 $ |")
    expect(text).toContain("| `tencent/hy4.1-flash` | -50 % | 0,035 $ | 0,14 $ |")
    // Default limit is 5, and rows are ordered by discount then popularity.
    const order = ["upstage/solar-mini-4-5", "tencent/hy4.1-flash", "qwen/qwen4-35b-a3b", "mistralai/mistral-5-flash", "xiaomi/mimo-v2.6-flash"]
    const positions = order.map((id) => text.indexOf(`\`${id}\``))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(text).not.toContain("tencent/hy4`")
    expect(text).toContain("… et 3 autre(s) modèle(s) en promotion (limite : 5).")

    const byPopularity = buildPromosText(snapshot, { sort: "popularity", limit: 1 })
    expect(byPopularity).toContain("les plus utilisés d'abord")
    expect(byPopularity.indexOf("`upstage/solar-mini-4-5`")).toBeGreaterThan(byPopularity.indexOf("| Modèle |"))
    expect(byPopularity).not.toContain("`tencent/hy4.1-flash`")
    expect(byPopularity).toContain("… et 7 autre(s) modèle(s) en promotion (limite : 1).")
  })

  test("buildPromosText reports missing or empty promotions", () => {
    expect(buildPromosText(makeSnapshot({ errors: { promos: "Accès refusé par OpenRouter." } }))).toContain(
      "Accès refusé par OpenRouter.",
    )
    expect(buildPromosText(makeSnapshot())).toContain("indisponible")
    expect(
      buildPromosText(makeSnapshot({ promos: { fetchedAt: 1, totalDiscounted: 0, models: [] } })),
    ).toContain("Aucun modèle en promotion")
  })
})

describe("orchestrator text reports", () => {
  const route = (overrides: Partial<OrchestratorRoute> & { task: OrchestratorRoute["task"] }): OrchestratorRoute => ({
    label: overrides.task,
    providerID: "openrouter",
    modelID: "vendor/model",
    inputPerMillionUsd: 0.03,
    outputPerMillionUsd: 0.12,
    estimatedCostUsd: 0.0002,
    listCostUsd: 0.0006,
    discountPercent: 70,
    promo: true,
    forced: false,
    estimatedInputTokens: 1800,
    estimatedOutputTokens: 250,
    contextLength: 128_000,
    reason: "promo la moins chère (-70 %)",
    ...overrides,
  })

  test("buildOrchestratorText renders status, routing table, forced note and last decision", () => {
    const snapshot = makeSnapshot({
      orchestrator: {
        enabled: true,
        mode: "promo",
        providerID: "openrouter",
        updatedAt: 1,
        applyTo: ["primary", "compaction", "title", "generate"],
        configuredRoutes: { code: "openai/gpt-6.3-astra" },
        routes: [
          route({ task: "quick", label: "Rapide", modelID: "upstage/solar-mini-4-5", discountPercent: 70 }),
          route({
            task: "code",
            label: "Code",
            modelID: "openai/gpt-6.3-astra",
            inputPerMillionUsd: 2.5,
            outputPerMillionUsd: 10,
            estimatedCostUsd: 0.03,
            listCostUsd: 0.03,
            discountPercent: 0,
            promo: false,
            forced: true,
            reason: "route forcée (code)",
          }),
          route({
            task: "vision",
            label: "Vision",
            modelID: "vendor/vision-model",
            discountPercent: 12.5,
            inputPerMillionUsd: 0.1,
            outputPerMillionUsd: 0.2,
          }),
        ],
        lastDecision: {
          at: Date.UTC(2026, 11, 30, 10, 45, 0),
          sessionID: "ses_1",
          kind: "primary",
          task: "code",
          providerID: "openrouter",
          fromModelID: "openai/gpt-6.3-astra",
          toModelID: "vendor/output-cheap",
          modelName: "Vendor Output Cheap",
          changed: true,
          promo: true,
          discountPercent: 40,
          estimatedCostUsd: 0.0012,
          listCostUsd: 0.002,
          reason: "promo la moins chère (-40 %)",
          source: "prompt",
        },
      },
    })
    const text = buildOrchestratorText(snapshot)
    expect(text).toContain("## Orchestrateur de modèles OpenRouter")
    expect(text).toContain("Activé · mode promo (la moins chère en promotion)")
    expect(text).toContain("3 tâche(s) routée(s)")
    expect(text).toContain("Modèle choisi : `vendor/output-cheap` — Vendor Output Cheap · tâche Code · promo -40 %")
    expect(text).toContain("Routes forcées : code → `openai/gpt-6.3-astra`")
    expect(text).toContain("| Rapide | `upstage/solar-mini-4-5` | -70 % | 0,030 $ | 0,12 $ | 0,0002 $ |")
    expect(text).toContain("| Code (forcée) | `openai/gpt-6.3-astra` | — | 2,50 $ | 10,00 $ | 0,030 $ |")
    expect(text).toContain("| Vision | `vendor/vision-model` | -12,5 % |")
    expect(text).toContain(
      "Dernière décision : Code (primary) · `openai/gpt-6.3-astra` → `vendor/output-cheap` (Vendor Output Cheap)",
    )
    expect(text).toContain("promo -40 %")

    const limited = buildOrchestratorText(snapshot, { limit: 1 })
    expect(limited).toContain("`upstage/solar-mini-4-5`")
    expect(limited).not.toContain("`vendor/vision-model`")
  })

  test("buildOrchestratorText explains disabled, empty, missing and error states", () => {
    expect(buildOrchestratorText(makeSnapshot())).toContain("Orchestrateur indisponible")

    const disabled = makeSnapshot({
      orchestrator: {
        enabled: false,
        mode: "eco",
        providerID: "openrouter",
        updatedAt: 1,
        applyTo: ["primary"],
        configuredRoutes: {},
        routes: [],
      },
    })
    const disabledText = buildOrchestratorText(disabled)
    expect(disabledText).toContain("Désactivé · mode éco (la moins chère, promo appliquée)")
    expect(disabledText).toContain("Aucun modèle éligible")

    const errored = makeSnapshot({
      orchestrator: {
        enabled: true,
        mode: "promo",
        providerID: "openrouter",
        updatedAt: 1,
        applyTo: ["primary"],
        configuredRoutes: {},
        routes: [],
        error: "Liste des modèles OpenCode indisponible.",
      },
    })
    expect(buildOrchestratorText(errored)).toContain("> Liste des modèles OpenCode indisponible.")
  })

  test("buildRouteRecommendationText reports the chosen model, pricing, alternatives and apply status", () => {
    const models: OrchestratorModelInfo[] = [
      normalizeModelInfo({
        providerID: "openrouter",
        modelID: "vendor/input-cheap",
        name: "Input Cheap",
        enabled: true,
        status: "active",
        type: "chat",
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        limit: { context: 128_000, output: 16_000 },
        cost: [{ input: 0.02, output: 2 }],
      })!,
      normalizeModelInfo({
        providerID: "openrouter",
        modelID: "vendor/output-cheap",
        name: "Output Cheap",
        enabled: true,
        status: "active",
        type: "chat",
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        limit: { context: 128_000, output: 16_000 },
        cost: [{ input: 0.3, output: 0.2 }],
      })!,
    ]
    const promos = [
      { id: "vendor/input-cheap", name: "Input Cheap", discountPercent: 50, promptPerMillionUsd: 0.01, completionPerMillionUsd: 1, contextLength: 128_000, requests: 500 },
      { id: "vendor/output-cheap", name: "Output Cheap", discountPercent: 40, promptPerMillionUsd: 0.18, completionPerMillionUsd: 0.12, contextLength: 128_000, requests: 100 },
    ]
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Corrige ce bug TypeScript dans la fonction",
      models,
      promos,
      mode: "promo",
      now: Date.UTC(2026, 11, 30, 12, 0, 0),
    })
    const text = buildRouteRecommendationText(result, { applied: true, providerID: "openrouter" })
    expect(text).toContain("## Orchestrateur OpenRouter — Code")
    expect(text).toContain("Tâche `code`")
    expect(text).toContain("mode promo")
    expect(text).toContain("2 modèle(s) éligible(s), 2 en promo")
    expect(text).toContain("**Modèle choisi** : `vendor/output-cheap` (promo -40 %)")
    expect(text).toContain("**Prix effectif** : 0,18 $ / M en entrée · 0,12 $ / M en sortie")
    expect(text).toContain("**Justification** : promo la moins chère (-40 %)")
    expect(text).toContain("**Appliqué à la session** : oui")
    expect(text).toContain("### Alternatives")
    expect(text).toContain("| `vendor/input-cheap` | -50 % |")

    const failedApply = buildRouteRecommendationText(result, { applyError: "session introuvable" })
    expect(failedApply).not.toContain("Appliqué à la session")
    expect(failedApply).toContain("**Application à la session impossible** : session introuvable")

    const noModel = routeModel({
      providerID: "openrouter",
      kind: "primary",
      task: "vision",
      models: models.map((candidate) => ({ ...candidate, inputModalities: ["text"], cost: [{ input: 1, output: 1 }] })),
      promos: [],
      mode: "promo",
    })
    const noModelText = buildRouteRecommendationText(noModel)
    expect(noModelText).toContain("Aucun modèle éligible")
    expect(noModelText).toContain("entrée image")
  })
})
