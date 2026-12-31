import { describe, expect, test } from "bun:test"
import {
  chosenOrchestratorModel,
  classifyTask,
  hasImageAttachment,
  normalizeModelInfo,
  parseOrchestratorMode,
  parseOrchestratorOptions,
  routeModel,
  type OrchestratorModelInfo,
} from "../src/orchestrator.ts"
import type { OrchestratorSnapshot, PromoModel, Snapshot } from "../src/types.ts"

function model(overrides: Partial<OrchestratorModelInfo> & { modelID: string }): OrchestratorModelInfo {
  return {
    providerID: "openrouter",
    name: overrides.modelID,
    enabled: true,
    status: "active",
    type: "chat",
    contextLength: 128_000,
    maxOutputTokens: 16_000,
    tools: true,
    inputModalities: ["text", "image"],
    cost: [{ input: 1, output: 2 }],
    ...overrides,
  }
}

function promo(
  id: string,
  discountPercent: number,
  promptPerMillionUsd: number,
  completionPerMillionUsd: number,
  requests = 1_000,
): PromoModel {
  return {
    id,
    name: id,
    discountPercent,
    promptPerMillionUsd,
    completionPerMillionUsd,
    contextLength: 128_000,
    requests,
  }
}

const NOW = Date.UTC(2026, 11, 30, 12, 0, 0)

describe("task classification", () => {
  test("detects code, translation, summarization, writing and reasoning tasks in French and English", () => {
    expect(classifyTask("Corrige ce bug TypeScript dans la fonction de paiement").task).toBe("code")
    expect(classifyTask("```ts\nconst total = items.reduce((sum, item) => sum + item.price, 0)\n```").task).toBe("code")
    expect(classifyTask("Traduis ce paragraphe en anglais").task).toBe("translation")
    expect(classifyTask("Please translate this text to French").task).toBe("translation")
    expect(classifyTask("Résume ce document en trois points clés").task).toBe("summarization")
    expect(classifyTask("TL;DR this long article").task).toBe("summarization")
    expect(classifyTask("Rédige un email professionnel pour annoncer la sortie du produit").task).toBe("writing")
    expect(classifyTask("Write an email to the team about the launch").task).toBe("writing")
    expect(classifyTask("Analyse l'architecture et compare les risques de cette migration").task).toBe("reasoning")
    expect(classifyTask("Explique pourquoi cette approche est plus rapide").task).toBe("reasoning")
  })

  test("falls back to quick for short generic prompts and code wins over writing when both tie", () => {
    const greeting = classifyTask("Bonjour, peux-tu m'aider ?")
    expect(greeting.task).toBe("quick")
    expect(greeting.confidence).toBe(0)
    expect(classifyTask("write a function that sorts an array").task).toBe("code")
    expect(classifyTask("").task).toBe("quick")
  })

  test("classifies image prompts as vision and reports confidence and keywords", () => {
    const vision = classifyTask("Décris ce graphique", { hasImages: true })
    expect(vision).toMatchObject({ task: "vision", hasImages: true, confidence: 1, source: "heuristic" })
    expect(vision.reason).toContain("image")

    const code = classifyTask("Corrige ce bug TypeScript")
    expect(code.matched).toEqual(expect.arrayContaining(["corrige", "bug", "typescript"]))
    expect(code.confidence).toBeGreaterThan(0)
    expect(code.source).toBe("heuristic")
  })

  test("hasImageAttachment spots images by URI, name or description but ignores other files", () => {
    expect(hasImageAttachment([{ uri: "data:image/png;base64,AAAA", name: "capture.png" }])).toBe(true)
    expect(hasImageAttachment([{ uri: "file:///tmp/photo.JPG" }])).toBe(true)
    expect(hasImageAttachment([{ uri: "file:///tmp/report.pdf", name: "report.pdf" }])).toBe(false)
    expect(hasImageAttachment([{ uri: "file:///tmp/blob", description: "Screenshot of the dashboard" }])).toBe(true)
    expect(hasImageAttachment(undefined)).toBe(false)
  })
})

describe("promo-aware routing", () => {
  // Two promo models with opposite price shapes, plus a cheaper non-promo model.
  const models = [
    model({ modelID: "vendor/input-cheap", cost: [{ input: 0.02, output: 2 }] }),
    model({ modelID: "vendor/output-cheap", cost: [{ input: 0.3, output: 0.2 }] }),
    model({ modelID: "vendor/nonpromo", cost: [{ input: 0.001, output: 0.001 }] }),
  ]
  const promos = [
    promo("vendor/input-cheap", 50, 0.01, 1.0, 500),
    promo("vendor/output-cheap", 40, 0.18, 0.12, 100),
  ]

  test("promo mode picks the cheapest eligible promo model, not the strongest discount", () => {
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "promo",
      now: NOW,
    })
    // input-cheap has a bigger discount (-50 %) and is also the cheapest for an input-heavy quick call.
    expect(result.task).toBe("quick")
    expect(result.selected?.modelID).toBe("vendor/input-cheap")
    expect(result.selected).toMatchObject({
      promo: true,
      discountPercent: 50,
      inputPerMillionUsd: 0.01,
      outputPerMillionUsd: 1.0,
      listInputPerMillionUsd: 0.02,
      listOutputPerMillionUsd: 2,
    })
    expect(result.selected!.estimatedCostUsd).toBeLessThan(result.selected!.listCostUsd)
    expect(result.eligibleCount).toBe(3)
    expect(result.promoEligibleCount).toBe(2)
    expect(result.selected!.reason).toContain("promo la moins chère")
    expect(result.alternatives.map((candidate) => candidate.modelID)).toContain("vendor/output-cheap")
    expect(result.alternatives.map((candidate) => candidate.modelID)).not.toContain("vendor/nonpromo")
  })

  test("switches model per task: output-heavy code picks the output-cheap model, input-heavy tasks pick input-cheap", () => {
    const code = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Corrige ce bug TypeScript dans la fonction de paiement",
      models,
      promos,
      mode: "promo",
      now: NOW,
    })
    const summary = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Résume ce long document",
      models,
      promos,
      mode: "promo",
      now: NOW,
    })
    expect(code.task).toBe("code")
    expect(code.selected?.modelID).toBe("vendor/output-cheap")
    expect(summary.task).toBe("summarization")
    expect(summary.selected?.modelID).toBe("vendor/input-cheap")
    expect(code.selected!.estimatedCostUsd).toBeGreaterThan(0)
    expect(code.route).toMatchObject({ task: "code", modelID: "vendor/output-cheap", promo: true })
  })

  test("eco mode picks the absolute cheapest model even when it is not on promotion", () => {
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "eco",
      now: NOW,
    })
    expect(result.selected?.modelID).toBe("vendor/nonpromo")
    expect(result.selected?.promo).toBe(false)
    expect(result.selected?.reason).toContain("mode éco")

    const promoFree = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos: [promo("vendor/nonpromo", 10, 0, 0, 10)],
      mode: "eco",
      now: NOW,
    })
    expect(promoFree.selected?.modelID).toBe("vendor/nonpromo")
    expect(promoFree.selected?.promo).toBe(true)
    expect(promoFree.selected?.estimatedCostUsd).toBe(0)
  })

  test("promo mode falls back to the cheapest overall model when no promo is eligible", () => {
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Corrige ce bug TypeScript",
      models,
      promos: [],
      mode: "promo",
      now: NOW,
    })
    expect(result.selected?.modelID).toBe("vendor/nonpromo")
    expect(result.selected?.reason).toContain("aucune promo éligible")
    expect(result.promoEligibleCount).toBe(0)
  })

  test("honours model-level experimental promotions and ignores them once expired", () => {
    const promoted = model({
      modelID: "vendor/meta-promo",
      cost: [{ input: 1, output: 2 }],
      promotion: { factor: 0.5, until: "2027-01-01" },
    })
    const active = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [promoted],
      promos: [],
      mode: "promo",
      now: Date.UTC(2026, 11, 30, 12, 0, 0),
    })
    expect(active.selected).toMatchObject({
      modelID: "vendor/meta-promo",
      promo: true,
      discountPercent: 50,
      inputPerMillionUsd: 0.5,
      outputPerMillionUsd: 1,
    })

    const expired = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [promoted],
      promos: [],
      mode: "promo",
      now: Date.UTC(2027, 0, 2, 12, 0, 0),
    })
    expect(expired.selected).toMatchObject({
      modelID: "vendor/meta-promo",
      promo: false,
      discountPercent: 0,
      inputPerMillionUsd: 1,
      outputPerMillionUsd: 2,
    })
  })

  test("matches promo aliases (~) and dated model slugs", () => {
    const alias = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [model({ modelID: "vendor/alias-latest" })],
      promos: [promo("~vendor/alias-latest", 30, 0.1, 0.2)],
      mode: "promo",
      now: NOW,
    })
    expect(alias.selected).toMatchObject({ promo: true, discountPercent: 30, inputPerMillionUsd: 0.1 })

    const dated = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [model({ modelID: "vendor/dated-model-20261217" })],
      promos: [promo("vendor/dated-model", 20, 0.05, 0.1)],
      mode: "promo",
      now: NOW,
    })
    expect(dated.selected).toMatchObject({ promo: true, discountPercent: 20, inputPerMillionUsd: 0.05 })
  })

  test("a promo can never push the effective price above the list price", () => {
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [model({ modelID: "vendor/weird-promo", cost: [{ input: 0.01, output: 0.02 }] })],
      promos: [promo("vendor/weird-promo", 50, 0.5, 1)],
      mode: "promo",
      now: NOW,
    })
    expect(result.selected).toMatchObject({
      promo: true,
      inputPerMillionUsd: 0.01,
      outputPerMillionUsd: 0.02,
      listInputPerMillionUsd: 0.01,
    })
  })
})

describe("eligibility by task and request kind", () => {
  const models = [
    model({ modelID: "vendor/no-tools", tools: false, inputModalities: ["text"], cost: [{ input: 0.00001, output: 0.00001 }] }),
    model({ modelID: "vendor/vision", inputModalities: ["text", "image"], cost: [{ input: 0.1, output: 0.1 }] }),
    model({ modelID: "vendor/text-only", inputModalities: ["text"], cost: [{ input: 0.01, output: 0.01 }] }),
    model({ modelID: "vendor/small-context", contextLength: 8_000, inputModalities: ["text"], cost: [{ input: 0.0002, output: 0.0002 }] }),
    model({ modelID: "vendor/small-output", maxOutputTokens: 500, inputModalities: ["text"], cost: [{ input: 0.0001, output: 0.0001 }] }),
    model({ modelID: "vendor/deprecated", status: "deprecated", inputModalities: ["text"], cost: [{ input: 0.000001, output: 0.000001 }] }),
    model({ providerID: "other", modelID: "vendor/free-elsewhere", inputModalities: ["text"], cost: [{ input: 0, output: 0 }] }),
    model({ modelID: "vendor/disabled", enabled: false, inputModalities: ["text"], cost: [{ input: 0, output: 0 }] }),
  ]

  test("primary requests require tool support and enforce context/output limits per task", () => {
    const code = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Corrige ce bug TypeScript dans la fonction",
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    // no-tools, small-context and small-output are all ineligible for code.
    expect(code.selected?.modelID).toBe("vendor/text-only")
    expect(code.eligibleCount).toBe(2) // text-only + vision
    expect(code.estimatedOutputTokens).toBeGreaterThan(1_500)

    const quick = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    // Quick only needs 8k context / 250 output tokens: small-output is eligible and cheap.
    expect(quick.selected?.modelID).toBe("vendor/small-output")
    expect(quick.eligibleCount).toBe(4) // no-tools is still excluded (tools required), + text-only, vision, small-context(8k), small-output
  })

  test("auxiliary title requests do not require tools and use a tiny output budget", () => {
    const title = routeModel({
      providerID: "openrouter",
      kind: "title",
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(title.task).toBe("quick")
    expect(title.requiredTools).toBe(false)
    expect(title.estimatedOutputTokens).toBe(24)
    expect(title.selected?.modelID).toBe("vendor/no-tools")
  })

  test("image requests require image input; compaction uses the summarization profile", () => {
    const image = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Décris ce graphique",
      hasImages: true,
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(image.task).toBe("vision")
    expect(image.requiredVision).toBe(true)
    expect(image.selected?.modelID).toBe("vendor/vision")

    const imageWithCodeTask = routeModel({
      providerID: "openrouter",
      kind: "primary",
      task: "code",
      hasImages: true,
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(imageWithCodeTask.task).toBe("code")
    expect(imageWithCodeTask.requiredVision).toBe(true)
    expect(imageWithCodeTask.selected?.modelID).toBe("vendor/vision")

    const compaction = routeModel({
      providerID: "openrouter",
      kind: "compaction",
      models,
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(compaction.task).toBe("summarization")
    expect(compaction.requiredTools).toBe(false)
    expect(compaction.estimatedInputTokens).toBe(24_000)
    expect(compaction.selected?.modelID).toBe("vendor/no-tools")
  })

  test("reports an explicit error with requirements when no model is eligible", () => {
    const result = routeModel({
      providerID: "openrouter",
      kind: "primary",
      task: "vision",
      models: [model({ modelID: "vendor/text-only", inputModalities: ["text"] })],
      promos: [],
      mode: "promo",
      now: NOW,
    })
    expect(result.selected).toBeUndefined()
    expect(result.error).toContain("Aucun modèle éligible")
    expect(result.error).toContain("entrée image")
    expect(result.alternatives).toEqual([])

    const providerless = routeModel({
      providerID: "missing",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos: [],
      mode: "promo",
      now: NOW,
    })
    expect(providerless.error).toContain("Aucun modèle éligible")
  })
})

describe("forced routes", () => {
  const models = [
    model({ modelID: "vendor/promo", cost: [{ input: 1, output: 4 }] }),
    model({ modelID: "vendor/nonpromo", cost: [{ input: 0.5, output: 2 }] }),
    model({ modelID: "vendor/no-tools", tools: false, cost: [{ input: 0.01, output: 0.02 }] }),
  ]
  const promos = [promo("vendor/promo", 80, 0.2, 0.8)]

  test("a configured route wins over promo selection and is flagged as forced", () => {
    const direct = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "promo",
      routes: { quick: "vendor/nonpromo" },
      now: NOW,
    })
    expect(direct.selected).toMatchObject({ modelID: "vendor/nonpromo", forced: true, promo: false })
    expect(direct.selected?.reason).toContain("route forcée")
    expect(direct.route).toMatchObject({ task: "quick", forced: true, modelID: "vendor/nonpromo" })

    const prefixed = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "promo",
      routes: { quick: "openrouter/vendor/nonpromo" },
      now: NOW,
    })
    expect(prefixed.selected?.modelID).toBe("vendor/nonpromo")
  })

  test("missing or ineligible forced routes fall back to automatic routing with a note", () => {
    const missing = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "promo",
      routes: { quick: "vendor/unknown" },
      now: NOW,
    })
    expect(missing.selected?.modelID).toBe("vendor/promo")
    expect(missing.forcedFallback).toBe(true)
    expect(missing.selected?.reason).toContain("introuvable")

    const ineligible = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models,
      promos,
      mode: "promo",
      routes: { quick: "vendor/no-tools" },
      now: NOW,
    })
    expect(ineligible.selected?.modelID).toBe("vendor/promo")
    expect(ineligible.forcedFallback).toBe(true)
    expect(ineligible.selected?.reason).toContain("outils non supportés")
  })
})

describe("chosen orchestrator model display helper", () => {
  const route = (task: "quick" | "code", modelID: string, modelName: string) => ({
    task,
    label: task === "quick" ? "Rapide" : "Code",
    providerID: "openrouter",
    modelID,
    modelName,
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.2,
    estimatedCostUsd: 0.001,
    listCostUsd: 0.002,
    discountPercent: 50,
    promo: true,
    forced: false,
    estimatedInputTokens: 1000,
    estimatedOutputTokens: 500,
    contextLength: 128_000,
    reason: "promo la moins chère (-50 %)",
  })
  const snapshotWith = (orchestrator?: Partial<OrchestratorSnapshot>): Snapshot =>
    ({ version: 1, orchestrator: orchestrator as OrchestratorSnapshot | undefined }) as Snapshot

  test("uses the last routing decision target (with human-readable name) when available", () => {
    const chosen = chosenOrchestratorModel(
      snapshotWith({
        enabled: true,
        mode: "promo",
        providerID: "openrouter",
        updatedAt: 1,
        applyTo: ["primary"],
        configuredRoutes: {},
        routes: [route("quick", "vendor/quick", "Vendor Quick")],
        lastDecision: {
          at: 10,
          kind: "primary",
          task: "code",
          providerID: "openrouter",
          fromModelID: "vendor/old",
          toModelID: "vendor/code",
          modelName: "Vendor Code",
          changed: true,
          promo: true,
          discountPercent: 50,
          estimatedCostUsd: 0.001,
          listCostUsd: 0.002,
          reason: "promo la moins chère (-50 %)",
          source: "prompt",
        },
      }),
    )
    expect(chosen).toMatchObject({
      modelID: "vendor/code",
      modelName: "Vendor Code",
      task: "code",
      kind: "primary",
      source: "decision",
      changed: true,
      promo: true,
      discountPercent: 50,
    })
  })

  test("falls back to the quick route as a preview before any request and returns undefined without routes", () => {
    const preview = chosenOrchestratorModel(
      snapshotWith({
        enabled: true,
        mode: "promo",
        providerID: "openrouter",
        updatedAt: 1,
        applyTo: ["primary"],
        configuredRoutes: {},
        routes: [route("code", "vendor/code", "Vendor Code"), route("quick", "vendor/quick", "Vendor Quick")],
      }),
    )
    expect(preview).toMatchObject({
      modelID: "vendor/quick",
      modelName: "Vendor Quick",
      task: "quick",
      source: "preview",
    })
    expect(chosenOrchestratorModel(snapshotWith())).toBeUndefined()
    expect(
      chosenOrchestratorModel(
        snapshotWith({
          enabled: true,
          mode: "promo",
          providerID: "openrouter",
          updatedAt: 1,
          applyTo: ["primary"],
          configuredRoutes: {},
          routes: [],
        }),
      ),
    ).toBeUndefined()
  })
})

describe("model normalization and tiered pricing", () => {
  test("normalizeModelInfo reads OpenCode model records, prefixed ids, tiers and promotion metadata", () => {
    const normalized = normalizeModelInfo({
      id: "openrouter/vendor/chat-model",
      providerID: "openrouter",
      name: "Vendor Chat",
      enabled: true,
      status: "active",
      type: "chat",
      capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
      limit: { context: 262_144, output: 32_000 },
      cost: [
        { input: 1.5, output: 6 },
        { tier: { type: "context", size: 128_000 }, input: 3, output: 12 },
      ],
      experimental: { promotion: { factor: 0.6, until: "2027-02-01" } },
    })
    expect(normalized).toEqual({
      providerID: "openrouter",
      modelID: "vendor/chat-model",
      name: "Vendor Chat",
      enabled: true,
      status: "active",
      type: "chat",
      contextLength: 262_144,
      maxOutputTokens: 32_000,
      tools: true,
      inputModalities: ["text", "image"],
      cost: [
        { input: 1.5, output: 6 },
        { input: 3, output: 12, contextSize: 128_000 },
      ],
      promotion: { factor: 0.6, until: "2027-02-01" },
    })
    expect(normalizeModelInfo({ providerID: "openrouter" })).toBeUndefined()
    expect(normalizeModelInfo(null)).toBeUndefined()
  })

  test("uses the context tier matching the estimated input size", () => {
    const tiered = normalizeModelInfo({
      providerID: "openrouter",
      modelID: "vendor/tiered",
      name: "Tiered",
      enabled: true,
      status: "active",
      type: "chat",
      capabilities: { tools: true, input: ["text"], output: ["text"] },
      limit: { context: 262_144, output: 32_000 },
      cost: [
        { input: 1, output: 1 },
        { tier: { type: "context", size: 32_000 }, input: 2, output: 2 },
      ],
    })!
    const short = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "Bonjour",
      models: [tiered],
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(short.selected).toMatchObject({ inputPerMillionUsd: 1, outputPerMillionUsd: 1 })

    const long = routeModel({
      providerID: "openrouter",
      kind: "primary",
      prompt: "a".repeat(160_000), // ~40k tokens => tier >= 32k applies
      models: [tiered],
      promos: [],
      mode: "eco",
      now: NOW,
    })
    expect(long.selected).toMatchObject({ inputPerMillionUsd: 2, outputPerMillionUsd: 2 })
    expect(long.selected!.estimatedInputTokens).toBeGreaterThan(32_000)
  })
})

describe("orchestrator options", () => {
  test("defaults to enabled promo mode applied to every request kind", () => {
    const defaults = parseOrchestratorOptions(undefined)
    expect(defaults).toEqual({
      enabled: true,
      mode: "promo",
      applyTo: ["primary", "compaction", "title", "generate"],
      routes: {},
    })
    expect(parseOrchestratorOptions(null)).toEqual(defaults)
    expect(parseOrchestratorOptions(true)).toEqual(defaults)
  })

  test("accepts booleans, mode strings and shorthand disable values", () => {
    expect(parseOrchestratorOptions(false)).toMatchObject({ enabled: false, mode: "promo" })
    expect(parseOrchestratorOptions("eco")).toMatchObject({ enabled: true, mode: "eco" })
    expect(parseOrchestratorOptions("promo")).toMatchObject({ enabled: true, mode: "promo" })
    expect(parseOrchestratorOptions("off")).toMatchObject({ enabled: false })
    expect(parseOrchestratorOptions("disabled")).toMatchObject({ enabled: false })
    expect(parseOrchestratorMode("économique")).toBe("eco")
    expect(parseOrchestratorMode("prix")).toBe("eco")
    expect(parseOrchestratorMode("promotions")).toBe("promo")
    expect(parseOrchestratorMode("wat")).toBeUndefined()
  })

  test("parses the object form with applyTo, routes and mode off", () => {
    expect(
      parseOrchestratorOptions({
        enabled: false,
        mode: "eco",
        applyTo: "primary, title",
        routes: { code: "openai/gpt-6.3-astra", quick: "  ", bogus: "nope" },
      }),
    ).toEqual({
      enabled: false,
      mode: "eco",
      applyTo: ["primary", "title"],
      routes: { code: "openai/gpt-6.3-astra" },
    })
    expect(parseOrchestratorOptions({ mode: "off" }).enabled).toBe(false)
    expect(parseOrchestratorOptions({ applyTo: [] }).applyTo).toEqual([])
    expect(parseOrchestratorOptions({ applyTo: ["bogus"] }).applyTo).toEqual([
      "primary",
      "compaction",
      "title",
      "generate",
    ])
    expect(parseOrchestratorOptions({ routes: { quick: "model", vision: "vision-model" } }).routes).toEqual({
      quick: "model",
      vision: "vision-model",
    })
  })
})
