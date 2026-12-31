import type { LocalModelUsage, LocalUsageSnapshot, PeriodTotals, TokenBreakdown, UsageTotals } from "./types.ts"

export interface StepRecord {
  id: string
  providerID: string
  modelID: string
  costUsd: number
  tokens: TokenBreakdown
  at: number
  source: "live" | "backfill"
  sessionID?: string
}

export function emptyTokens(): TokenBreakdown {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

export function totalTokens(tokens: TokenBreakdown): number {
  // Reasoning is already billed inside output tokens; cache reads/writes are additional input tokens.
  return tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite
}

export function emptyTotals(): UsageTotals {
  return {
    costUsd: 0,
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    firstUsedAt: null,
    lastUsedAt: null,
  }
}

function emptyPeriod(): PeriodTotals {
  return { costUsd: 0, requests: 0, totalTokens: 0 }
}

export function startOfUtcDay(now: number): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0)
}

export function startOfUtcMonth(now: number): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0)
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

/** Accepts both OpenCode's nested token shape ({ input, output, reasoning, cache: { read, write } }) and flat variants. */
export function tokensFromUnknown(raw: unknown): TokenBreakdown | undefined {
  const record = asRecord(raw)
  if (!record) return undefined
  const cache = asRecord(record.cache)
  const hasTokenField =
    "input" in record ||
    "output" in record ||
    "reasoning" in record ||
    "cache" in record ||
    "cacheRead" in record ||
    "cacheWrite" in record ||
    "prompt_tokens" in record ||
    "completion_tokens" in record
  if (!hasTokenField) return undefined

  const cacheRead = finiteNumber(cache?.read) ?? finiteNumber(record.cacheRead) ?? finiteNumber(record.cache_read) ?? 0
  const cacheWrite = finiteNumber(cache?.write) ?? finiteNumber(record.cacheWrite) ?? finiteNumber(record.cache_write) ?? 0
  return {
    input: finiteNumber(record.input) ?? finiteNumber(record.prompt_tokens) ?? 0,
    output: finiteNumber(record.output) ?? finiteNumber(record.completion_tokens) ?? 0,
    reasoning: finiteNumber(record.reasoning) ?? 0,
    cacheRead: Math.max(0, cacheRead),
    cacheWrite: Math.max(0, cacheWrite),
  }
}

export interface StepRecordInput {
  id: string
  providerID: string
  modelID: string
  costUsd: number
  tokens: TokenBreakdown
  at?: number
  source: "live" | "backfill"
  sessionID?: string
}

export function createStepRecord(input: StepRecordInput): StepRecord | undefined {
  const id = input.id?.trim()
  const providerID = input.providerID?.trim()
  const modelID = input.modelID?.trim()
  if (!id || !providerID || !modelID) return undefined
  const costUsd = Number.isFinite(input.costUsd) ? Math.max(0, input.costUsd) : 0
  const tokens: TokenBreakdown = {
    input: Math.max(0, input.tokens.input || 0),
    output: Math.max(0, input.tokens.output || 0),
    reasoning: Math.max(0, input.tokens.reasoning || 0),
    cacheRead: Math.max(0, input.tokens.cacheRead || 0),
    cacheWrite: Math.max(0, input.tokens.cacheWrite || 0),
  }
  const at = Number.isFinite(input.at) && (input.at as number) > 0 ? (input.at as number) : Date.now()
  const record: StepRecord = {
    id,
    providerID,
    modelID,
    costUsd,
    tokens,
    at,
    source: input.source,
  }
  if (input.sessionID) record.sessionID = input.sessionID
  return record
}

/** Validate a record read from plugin storage. */
export function parseStepRecord(value: unknown): StepRecord | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const tokens = tokensFromUnknown(record.tokens)
  if (!tokens) return undefined
  return createStepRecord({
    id: typeof record.id === "string" ? record.id : "",
    providerID: typeof record.providerID === "string" ? record.providerID : "",
    modelID: typeof record.modelID === "string" ? record.modelID : "",
    costUsd: finiteNumber(record.costUsd) ?? 0,
    tokens,
    at: finiteNumber(record.at),
    source: record.source === "backfill" ? "backfill" : "live",
    sessionID: typeof record.sessionID === "string" ? record.sessionID : undefined,
  })
}

export function isTrackedProvider(providerID: string, trackedProviders: Iterable<string>): boolean {
  const id = providerID.trim().toLowerCase()
  if (!id) return false
  for (const tracked of trackedProviders) {
    if (tracked.trim().toLowerCase() === id) return true
  }
  return false
}

function addToTotals(totals: UsageTotals, record: StepRecord, total: number): void {
  totals.costUsd += record.costUsd
  totals.requests += 1
  totals.inputTokens += record.tokens.input
  totals.outputTokens += record.tokens.output
  totals.reasoningTokens += record.tokens.reasoning
  totals.cacheReadTokens += record.tokens.cacheRead
  totals.cacheWriteTokens += record.tokens.cacheWrite
  totals.totalTokens += total
  totals.firstUsedAt = totals.firstUsedAt === null ? record.at : Math.min(totals.firstUsedAt, record.at)
  totals.lastUsedAt = totals.lastUsedAt === null ? record.at : Math.max(totals.lastUsedAt, record.at)
}

function addToPeriod(period: PeriodTotals, record: StepRecord, total: number): void {
  period.costUsd += record.costUsd
  period.requests += 1
  period.totalTokens += total
}

export function aggregateRecords(records: Iterable<StepRecord>, now = Date.now()): Omit<LocalUsageSnapshot, "generatedAt" | "backfill"> {
  const totals = emptyTotals()
  const today = emptyPeriod()
  const month = emptyPeriod()
  const byModel = new Map<string, LocalModelUsage>()
  const dayStart = startOfUtcDay(now)
  const monthStart = startOfUtcMonth(now)

  for (const record of records) {
    const total = totalTokens(record.tokens)
    if (record.costUsd <= 0 && total <= 0) continue
    addToTotals(totals, record, total)
    if (record.at >= dayStart) addToPeriod(today, record, total)
    if (record.at >= monthStart) addToPeriod(month, record, total)

    const key = `${record.providerID}\u0000${record.modelID}`
    let model = byModel.get(key)
    if (!model) {
      model = { key, providerID: record.providerID, modelID: record.modelID, ...emptyTotals() }
      byModel.set(key, model)
    }
    addToTotals(model, record, total)
  }

  const models = [...byModel.values()].sort((a, b) => {
    if (b.costUsd !== a.costUsd) return b.costUsd - a.costUsd
    if (b.requests !== a.requests) return b.requests - a.requests
    if ((b.lastUsedAt ?? 0) !== (a.lastUsedAt ?? 0)) return (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)
    return a.modelID.localeCompare(b.modelID)
  })

  return {
    since: totals.firstUsedAt,
    totals,
    periods: { today, month },
    models: models.slice(0, 200),
  }
}

/**
 * Extract billable assistant messages from a session context. Used for the one-time history import.
 * Messages without a cost yet (in progress) and messages from other providers are ignored.
 */
export function extractAssistantRecords(
  messages: unknown,
  trackedProviders: Iterable<string>,
  source: "backfill",
  sessionID?: string,
): StepRecord[] {
  if (!Array.isArray(messages)) return []
  const tracked = [...trackedProviders]
  const records: StepRecord[] = []
  for (const item of messages) {
    const message = asRecord(item)
    if (!message || message.type !== "assistant") continue
    const model = asRecord(message.model)
    if (!model) continue
    const providerID = typeof model.providerID === "string" ? model.providerID : ""
    const modelID = typeof model.id === "string" ? model.id : ""
    if (!providerID || !modelID || !isTrackedProvider(providerID, tracked)) continue
    if (typeof message.id !== "string" || !message.id) continue
    // cost is undefined until the step is finalised; skip the message currently being streamed.
    const cost = finiteNumber(message.cost)
    if (cost === undefined) continue
    const tokens = tokensFromUnknown(message.tokens)
    if (!tokens) continue
    if (cost <= 0 && totalTokens(tokens) <= 0) continue
    const time = asRecord(message.time)
    const at = finiteNumber(time?.completed) ?? finiteNumber(time?.created)
    const record = createStepRecord({
      id: message.id,
      providerID,
      modelID,
      costUsd: cost,
      tokens,
      at,
      source,
      sessionID,
    })
    if (record) records.push(record)
  }
  return records
}
