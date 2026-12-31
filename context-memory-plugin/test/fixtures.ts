import type {
  InstructionEntryInfo,
  SessionContextUsageInfo,
  SessionInfo,
  SessionStatsInfo,
} from "@opencode/client"

export const NOW = Date.UTC(2026, 11, 30, 10, 0, 0)
export const LOCATION = { directory: "C:/tmp/demo" }
export const SESSION_ID = "ses_test"

export function makeUsage(overrides: Partial<SessionContextUsageInfo> = {}): SessionContextUsageInfo {
  return {
    sessionID: SESSION_ID,
    throughSeq: 550,
    compacted: false,
    compactionCount: 0,
    estimatedTotal: 135622,
    window: {
      measured: 135237,
      limit: 1048576,
      compactionTrigger: 891290,
      reserve: 157286,
      lastOutput: 126,
      lastReasoning: 202,
      model: { id: "deepseek/deepseek-v4.1-flash-1214", providerID: "openrouter", variant: "default" },
    },
    cache: {
      last: { input: 1221, cacheRead: 134016, cacheWrite: 0 },
      session: { input: 123799, cacheRead: 2377728, cacheWrite: 0 },
      misses: 0,
    },
    media: { count: 0, bytes: 0 },
    prompt: {
      source: "live",
      system: [
        { label: "Base harness prompt", source: "core/system", chars: 1808, tokens: 452 },
        { label: "skill-guidance", source: "core/skill-guidance", chars: 28549, tokens: 7137 },
      ],
      tools: [
        { label: "edit", source: "tool/edit", chars: 1601, tokens: 457 },
        { label: "shell", source: "tool/shell", chars: 1952, tokens: 558 },
      ],
    },
    buckets: [
      {
        id: "files",
        tokens: 80592,
        count: 54,
        items: [
          { id: "f1", label: "src/app.ts", tokens: 9661, chars: 42369 },
          { id: "f2", label: "src/views.tsx", tokens: 5779, chars: 20890 },
        ],
      },
      {
        id: "codemode",
        tokens: 22413,
        count: 6,
        items: [{ id: "c1", label: "execute (fetch)", tokens: 11595, chars: 40591 }],
      },
      { id: "shell", tokens: 11993, count: 18, items: [] },
      { id: "skills", tokens: 9224, count: 2, items: [] },
      { id: "cm_catalog", tokens: 6069, count: 2, items: [] },
      { id: "reasoning", tokens: 4282, count: 33, items: [] },
      { id: "baseline", tokens: 596, count: 5, items: [] },
      { id: "chat", tokens: 314, count: 3, items: [] },
      { id: "mcp", tokens: 139, count: 1, items: [] },
    ],
    steps: [
      {
        seq: 536,
        messageID: "msg_536",
        prompt: 135237,
        input: 1221,
        output: 126,
        reasoning: 202,
        cacheRead: 134016,
        cacheWrite: 0,
        delta: 1516,
        primary: "files",
        label: "src/views.tsx",
      },
    ],
    ...overrides,
  }
}

export function makeStats(overrides: Partial<SessionStatsInfo> = {}): SessionStatsInfo {
  return {
    range: { from: NOW - 30 * 86_400_000, to: NOW },
    sessions: 71,
    subagents: 8,
    prompts: 247,
    steps: 2830,
    tokens: {
      input: 23_373_714,
      output: 1_434_897,
      reasoning: 686_997,
      cache: { read: 384_135_817, write: 101_016 },
    },
    cost: 17.613364908,
    tools: { mode: "none" },
    activeDays: 22,
    streak: 3,
    activity: [],
    models: [
      {
        model: { id: "gpt-6.3-astra", providerID: "openai", variant: "default" },
        steps: 914,
        tokens: {
          input: 2_065_464,
          output: 494_999,
          reasoning: 32_123,
          cache: { read: 116_122_555, write: 0 },
        },
        cost: 0,
      },
      {
        model: { id: "deepseek/deepseek-v4.1-flash-1214", providerID: "openrouter", variant: "default" },
        steps: 730,
        tokens: {
          input: 3_668_752,
          output: 337_337,
          reasoning: 365_867,
          cache: { read: 163_037_184, write: 0 },
        },
        cost: 0.8079139256,
      },
      {
        model: { id: "qwen/qwen3.8-max", providerID: "orcarouter", variant: "medium" },
        steps: 125,
        tokens: {
          input: 1_048_346,
          output: 105_367,
          reasoning: 33_065,
          cache: { read: 18_993_152, write: 0 },
        },
        cost: 7.675572,
      },
      {
        model: { id: "idle/model", providerID: "openrouter", variant: "default" },
        steps: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        cost: 0,
      },
    ],
    ...overrides,
  }
}

export function makeInstructions(): InstructionEntryInfo[] {
  return [
    { key: "projet/conventions", value: "Toujours lancer bun test avant de livrer." },
    { key: "user/langue", value: { lang: "fr" } },
  ]
}

export function makeSession(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: SESSION_ID,
    projectID: "p1",
    agent: "build",
    model: { id: "deepseek/deepseek-v4.1-flash-1214", providerID: "openrouter", variant: "default" },
    cost: 0.015076698,
    tokens: {
      input: 120_175,
      output: 7_404,
      reasoning: 3_271,
      cache: { read: 1_852_032, write: 0 },
    },
    outcome: "succeeded",
    time: { created: NOW - 1_700_000, updated: NOW, busy: NOW - 100_000, idle: NOW - 90_000 },
    title: "Session de test",
    location: LOCATION,
    ...overrides,
  }
}
