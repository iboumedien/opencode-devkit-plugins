import { describe, expect, test } from "bun:test"
import {
  bucketLabel,
  buildContextSummaryText,
  buildModelCountersText,
  cacheTokens,
  compactionRatio,
  contextLimit,
  contextRatio,
  contextTone,
  contextUsedTokens,
  formatBytes,
  formatCost,
  formatPercent,
  formatTokens,
  instructionPreview,
  memoryBuckets,
  memoryRatio,
  memoryTokens,
  modelCountersLine,
  modelRefFullLabel,
  modelShare,
  nextSortMode,
  promptPartGroups,
  sortedBuckets,
  sortedModels,
  statsModels,
  topBucketItems,
  totalTokens,
} from "../src/format.ts"
import { makeInstructions, makeStats, makeUsage } from "./fixtures.ts"

describe("formatting helpers", () => {
  test("formats tokens compactly in French", () => {
    expect(formatTokens(0)).toBe("0")
    expect(formatTokens(999)).toBe("999")
    expect(formatTokens(7137)).toBe("7,1k")
    expect(formatTokens(135622)).toBe("136k")
    expect(formatTokens(1_048_576)).toBe("1M")
    expect(formatTokens(384_135_817)).toBe("384M")
  })

  test("formats percentages, costs and bytes", () => {
    expect(formatPercent(0)).toBe("0 %")
    expect(formatPercent(0.004)).toBe("<1 %")
    expect(formatPercent(0.1293)).toBe("13 %")
    expect(formatPercent(0.1293, 1)).toBe("12,9 %")
    expect(formatPercent(1.5)).toBe("100 %")
    expect(formatCost(0)).toBe("0 $")
    expect(formatCost(0.8079139)).toBe("0,81 $")
    expect(formatCost(0.0042)).toBe("0,0042 $")
    expect(formatBytes(0)).toBe("0 o")
    expect(formatBytes(2048)).toBe("2 Ko")
    expect(formatBytes(3 * 1024 * 1024)).toBe("3 Mo")
  })

  test("computes context gauge, compaction ratio and tone", () => {
    const usage = makeUsage()
    expect(contextUsedTokens(usage)).toBe(135622)
    expect(contextLimit(usage)).toBe(1048576)
    expect(contextRatio(usage)).toBeCloseTo(135622 / 1048576, 6)
    expect(compactionRatio(usage)).toBeCloseTo(135622 / 891290, 6)
    expect(contextTone(0.1)).toBe("ok")
    expect(contextTone(0.7)).toBe("warn")
    expect(contextTone(0.9)).toBe("danger")
  })

  test("splits memory footprint from the context buckets", () => {
    const usage = makeUsage()
    // codemode 22413 + skills 9224 + cm_catalog 6069 + baseline 596 + mcp 139
    expect(memoryTokens(usage)).toBe(38441)
    expect(memoryRatio(usage)).toBeCloseTo(38441 / 135622, 6)
    expect(memoryBuckets(usage).map((bucket) => bucket.id)).toEqual(["codemode", "skills", "cm_catalog", "baseline", "mcp"])
    expect(bucketLabel("agents_local")).toBe("AGENTS.md projet")
    expect(bucketLabel("inconnu")).toBe("inconnu")
  })

  test("falls back to prompt parts when buckets are absent", () => {
    const usage = makeUsage({
      buckets: [],
      estimatedTotal: 8604,
      prompt: {
        source: "estimated",
        system: [{ label: "sys", source: "core/system", chars: 100, tokens: 1000 }],
        tools: [{ label: "edit", source: "tool/edit", chars: 100, tokens: 7604 }],
      },
    })
    expect(memoryTokens(usage)).toBe(8604)
    expect(memoryBuckets(usage)).toEqual([])
  })

  test("sorts context buckets and their top items", () => {
    const usage = makeUsage()
    const buckets = sortedBuckets(usage)
    expect(buckets[0]?.id).toBe("files")
    expect(buckets.at(-1)?.id).toBe("mcp")
    expect(topBucketItems(buckets[0]!, 1).map((item) => item.label)).toEqual(["src/app.ts"])
  })

  test("groups prompt system parts and tools", () => {
    const groups = promptPartGroups(makeUsage())
    expect(groups.map((group) => [group.label, group.tokens, group.count])).toEqual([
      ["Prompt système", 7589, 2],
      ["Outils", 1015, 2],
    ])
    expect(groups[0]!.parts[0]!.label).toBe("skill-guidance")
  })
})

describe("per-model counters", () => {
  test("computes totals and cache tokens", () => {
    const tokens = { input: 100, output: 20, reasoning: 5, cache: { read: 1000, write: 10 } }
    expect(totalTokens(tokens)).toBe(1135)
    expect(cacheTokens(tokens)).toBe(1010)
    expect(totalTokens(undefined)).toBe(0)
    expect(modelRefFullLabel({ id: "qwen/qwen3.8-max", providerID: "orcarouter", variant: "medium" })).toBe(
      "orcarouter/qwen/qwen3.8-max (medium)",
    )
  })

  test("filters idle models and sorts by steps, tokens or cost", () => {
    const stats = makeStats()
    expect(statsModels(stats).map((entry) => entry.model.id)).not.toContain("idle/model")
    expect(sortedModels(stats, "steps").map((entry) => entry.model.id)).toEqual([
      "gpt-6.3-astra",
      "deepseek/deepseek-v4.1-flash-1214",
      "qwen/qwen3.8-max",
    ])
    expect(sortedModels(stats, "tokens").map((entry) => entry.model.id)).toEqual([
      "deepseek/deepseek-v4.1-flash-1214",
      "gpt-6.3-astra",
      "qwen/qwen3.8-max",
    ])
    expect(sortedModels(stats, "cost").map((entry) => entry.model.id)).toEqual([
      "qwen/qwen3.8-max",
      "deepseek/deepseek-v4.1-flash-1214",
      "gpt-6.3-astra",
    ])
    expect(statsModels(stats, true)).toHaveLength(4)
    expect(nextSortMode("steps")).toBe("tokens")
    expect(nextSortMode("tokens")).toBe("cost")
    expect(nextSortMode("cost")).toBe("steps")
  })

  test("computes share and a readable counter line", () => {
    const models = sortedModels(makeStats(), "steps")
    expect(modelShare(models[0]!, models, "steps")).toBeCloseTo(914 / (914 + 730 + 125), 6)
    expect(modelCountersLine(models[0]!)).toContain("914 étape(s)")
    expect(modelCountersLine(models[0]!)).toContain("0 $")
  })
})

describe("text reports", () => {
  test("instruction preview truncates values", () => {
    expect(instructionPreview({ key: "a", value: { lang: "fr" } })).toBe('{"lang":"fr"}')
    expect(instructionPreview({ key: "b", value: "" })).toBe("(vide)")
    expect(instructionPreview({ key: "c", value: "x".repeat(100) }, 10)).toBe("xxxxxxxxx…")
  })

  test("builds the context summary with memory and instructions", () => {
    const text = buildContextSummaryText(makeUsage(), makeInstructions())
    expect(text).toContain("## Contexte & mémoire")
    expect(text).toContain("136k / 1M (13 %)")
    expect(text).toContain("Mémoire & instructions : **38,4k (28 %)** · 2 entrée(s)")
    expect(text).toContain("Fichiers lus — 80,6k (59 %)")
    expect(text).toContain("projet/conventions")
    expect(text).toContain("Toujours lancer bun test")
  })

  test("mentions compaction when the session is compacted", () => {
    const text = buildContextSummaryText(makeUsage({ compacted: true, compactionCount: 2 }), [])
    expect(text).toContain("session compactée 2×")
  })

  test("builds the per-model counters report", () => {
    const text = buildModelCountersText(makeStats(), "steps", 2)
    expect(text).toContain("## Compteurs par modèle (tri : étapes)")
    expect(text).toContain("71 session(s)")
    expect(text).toContain("`openai/gpt-6.3-astra` — 914 étape(s)")
    expect(text).toContain("… 1 autre(s) modèle(s)")
    expect(buildModelCountersText(makeStats(), "cost")).toContain("tri : coût")
    expect(buildModelCountersText(makeStats(), "cost").indexOf("qwen/qwen3.8-max")).toBeLessThan(
      buildModelCountersText(makeStats(), "cost").indexOf("gpt-6.3-astra"),
    )
    expect(buildModelCountersText(null)).toContain("Compteurs indisponibles.")
  })
})
