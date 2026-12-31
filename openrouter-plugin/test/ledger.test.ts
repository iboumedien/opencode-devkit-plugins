import { describe, expect, test } from "bun:test"
import {
  aggregateRecords,
  createStepRecord,
  extractAssistantRecords,
  parseStepRecord,
  startOfUtcDay,
  startOfUtcMonth,
  tokensFromUnknown,
  totalTokens,
  type StepRecord,
} from "../src/ledger.ts"

function record(overrides: Partial<StepRecord> & { id: string; modelID?: string }): StepRecord {
  const base = createStepRecord({
    id: overrides.id,
    providerID: overrides.providerID ?? "openrouter",
    modelID: overrides.modelID ?? "deepseek/deepseek-v4.1-flash-1214",
    costUsd: overrides.costUsd ?? 0.01,
    tokens: overrides.tokens ?? { input: 100, output: 20, reasoning: 5, cacheRead: 10, cacheWrite: 0 },
    at: overrides.at ?? Date.UTC(2026, 11, 29, 12, 0, 0),
    source: overrides.source ?? "live",
    sessionID: overrides.sessionID,
  })
  if (!base) throw new Error("invalid test record")
  return { ...base, ...overrides, tokens: overrides.tokens ?? base.tokens }
}

describe("ledger", () => {
  test("tokensFromUnknown accepts nested and flat OpenCode token shapes", () => {
    expect(tokensFromUnknown({ input: 10, output: 4, reasoning: 2, cache: { read: 7, write: 1 } })).toEqual({
      input: 10,
      output: 4,
      reasoning: 2,
      cacheRead: 7,
      cacheWrite: 1,
    })
    expect(tokensFromUnknown({ input: "10", output: 3, cacheRead: 2, cacheWrite: 1 } as unknown)).toEqual({
      input: 10,
      output: 3,
      reasoning: 0,
      cacheRead: 2,
      cacheWrite: 1,
    })
    expect(tokensFromUnknown({ prompt_tokens: 5, completion_tokens: 6 })).toMatchObject({ input: 5, output: 6 })
    expect(tokensFromUnknown(undefined)).toBeUndefined()
    expect(tokensFromUnknown({ foo: "bar" })).toBeUndefined()
  })

  test("totalTokens counts input, output and cache tokens without double-counting reasoning", () => {
    expect(totalTokens({ input: 100, output: 20, reasoning: 15, cacheRead: 30, cacheWrite: 2 })).toBe(152)
  })

  test("aggregateRecords groups by model, periods and totals", () => {
    const now = Date.UTC(2026, 11, 29, 15, 0, 0)
    const today = Date.UTC(2026, 11, 29, 9, 0, 0)
    const earlierThisMonth = Date.UTC(2026, 11, 10, 9, 0, 0)
    const lastMonth = Date.UTC(2026, 10, 20, 9, 0, 0)

    const records: StepRecord[] = [
      record({ id: "a", costUsd: 0.5, at: today }),
      record({ id: "b", modelID: "openai/gpt-6.3-astra", costUsd: 1.25, at: earlierThisMonth, tokens: { input: 1000, output: 200, reasoning: 0, cacheRead: 0, cacheWrite: 0 } }),
      record({ id: "c", modelID: "openai/gpt-6.3-astra", costUsd: 0.75, at: lastMonth }),
      record({ id: "d", providerID: "nvidia", modelID: "other", costUsd: 9, at: today }),
    ]

    const result = aggregateRecords(records, now)
    expect(result.totals.requests).toBe(4)
    expect(result.totals.costUsd).toBeCloseTo(11.5)
    expect(result.totals.totalTokens).toBe(1590)
    expect(result.periods.today).toEqual({ costUsd: 9.5, requests: 2, totalTokens: 260 })
    expect(result.periods.month.costUsd).toBeCloseTo(10.75)
    expect(result.periods.month.requests).toBe(3)
    expect(result.periods.month.totalTokens).toBe(1460)
    expect(result.models.map((model) => model.modelID)).toEqual(["other", "openai/gpt-6.3-astra", "deepseek/deepseek-v4.1-flash-1214"])
    expect(result.since).toBe(lastMonth)
    expect(result.totals.lastUsedAt).toBe(today)
  })

  test("aggregateRecords ignores empty failed records", () => {
    const empty = record({ id: "empty", costUsd: 0, tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 } })
    const result = aggregateRecords([empty], Date.UTC(2026, 11, 29))
    expect(result.totals.requests).toBe(0)
    expect(result.models).toEqual([])
  })

  test("extractAssistantRecords filters provider, incomplete and empty messages", () => {
    const messages = [
      { id: "u1", type: "user", text: "hello" },
      {
        id: "m1",
        type: "assistant",
        model: { providerID: "openrouter", id: "deepseek/deepseek-v4.1-flash-1214" },
        cost: 0.0012,
        tokens: { input: 100, output: 10, reasoning: 2, cache: { read: 5, write: 0 } },
        time: { created: 1000, completed: 2000 },
      },
      {
        id: "m2",
        type: "assistant",
        model: { providerID: "nvidia", id: "nvidia/other" },
        cost: 5,
        tokens: { input: 10, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1000, completed: 2000 },
      },
      {
        id: "m3",
        type: "assistant",
        model: { providerID: "openrouter", id: "openai/gpt-6.3-astra" },
        // in progress: no cost yet
        tokens: { input: 10, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 3000 },
      },
      {
        id: "m4",
        type: "assistant",
        model: { providerID: "openrouter", id: "z-ai/glm-5.3-flash:free" },
        cost: 0,
        tokens: { input: 50, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 4000, completed: 4500 },
      },
    ]
    const records = extractAssistantRecords(messages, ["openrouter"], "backfill", "ses_1")
    expect(records.map((r) => r.id)).toEqual(["m1", "m4"])
    expect(records[0]).toMatchObject({
      providerID: "openrouter",
      modelID: "deepseek/deepseek-v4.1-flash-1214",
      costUsd: 0.0012,
      at: 2000,
      source: "backfill",
      sessionID: "ses_1",
    })
    expect(records[1].costUsd).toBe(0)
    expect(records[1].tokens.input).toBe(50)
  })

  test("parseStepRecord round-trips stored records and rejects garbage", () => {
    const original = record({ id: "stored", costUsd: 0.03 })
    expect(parseStepRecord(JSON.parse(JSON.stringify(original)))).toEqual(original)
    expect(parseStepRecord({ id: "broken" })).toBeUndefined()
    expect(parseStepRecord(null)).toBeUndefined()
  })

  test("UTC day and month boundaries", () => {
    const ts = Date.UTC(2026, 11, 29, 23, 59, 59)
    expect(startOfUtcDay(ts)).toBe(Date.UTC(2026, 11, 29))
    expect(startOfUtcMonth(ts)).toBe(Date.UTC(2026, 11, 1))
  })
})
