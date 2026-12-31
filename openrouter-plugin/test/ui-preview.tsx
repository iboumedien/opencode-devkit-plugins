/**
 * Standalone visual harness: renders the TUI views with the OpenTUI test renderer.
 * Run with: bun --preload @opentui/solid/preload test/ui-preview.tsx
 */
import { testRender } from "@opentui/solid"
import { RGBA } from "@opentui/core"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { DashboardPanel, FooterStatus, PANEL_NAME, SidebarView, type TuiViewState } from "../src/views.tsx"
import type { Snapshot } from "../src/types.ts"

const c = (hex: string) => RGBA.fromHex(hex)

const fakeContext = {
  options: {},
  theme: {
    text: {
      base: c("#e6e6e6"),
      muted: c("#9aa0a6"),
      faint: c("#6b7280"),
      feedback: {
        success: { base: c("#5bd75b"), muted: c("#3f9e3f") },
        warning: { base: c("#f5c451"), muted: c("#b58a2a") },
        error: { base: c("#ff6b6b"), muted: c("#c94a4a") },
        info: { base: c("#6cb6ff"), muted: c("#4a86c9") },
      },
    },
    hue: {
      accent: { 100: c("#ede9fe"), 200: c("#ddd6fe"), 300: c("#c4b5fd"), 400: c("#a78bfa"), 500: c("#8b5cf6"), 600: c("#7c3aed"), 700: c("#6d28d9"), 800: c("#5b21b6"), 900: c("#4c1d95") },
    },
    border: { base: c("#3f3f46") },
    background: { raised: { base: c("#18181b") } },
  },
} as unknown as Context

const now = Date.UTC(2026, 11, 29, 16, 45, 12)

const snapshot: Snapshot = {
  version: 1,
  fetchedAt: now,
  fetchedOkAt: now,
  source: { baseUrl: "https://openrouter.ai/api/v1", hasApiKey: true, hasManagementKey: true, keyOrigin: "provider" },
  account: { totalCredits: 20, totalUsage: 4.524279019, remaining: 15.475720981, fetchedAt: now },
  key: {
    label: "sk-or-v1-a29...fee",
    isManagementKey: true,
    isFreeTier: false,
    limit: 30,
    limitRemaining: 26.319796506,
    limitReset: "monthly",
    usage: 3.680203494,
    usageDaily: 0.145694176,
    usageWeekly: 0.193153533,
    usageMonthly: 3.407457697,
    effectiveBudget: { limitUsd: 30, spendUsd: 3.680203494, remainingUsd: 26.319796506, resetInterval: "monthly" },
    freeModelDailyRequests: { used: 3, limit: 1000, remaining: 997 },
  },
  accountUsage: {
    period: "month",
    start: "2026-12-01T00:00:00Z",
    end: "2026-12-29T16:45:12Z",
    fetchedAt: now,
    models: [
      { model: "openai/gpt-6.3-astra", requests: 40, tokens: 12000, costUsd: 2.5, creditsUsd: 2.5, byokUsd: 0 },
      { model: "deepseek/deepseek-v4.1-flash-1214", requests: 10, tokens: 3000, costUsd: 0.5, creditsUsd: 0.5, byokUsd: 0 },
      { model: "z-ai/glm-5.3-flash:free", requests: 4, tokens: 420, costUsd: 0, creditsUsd: 0, byokUsd: 0 },
    ],
    totals: { costUsd: 3, creditsUsd: 3, byokUsd: 0, tokens: 15420, requests: 54 },
    truncated: false,
  },
  promos: {
    fetchedAt: now,
    totalDiscounted: 37,
    models: [
      { id: "upstage/solar-mini-4-5", name: "Upstage: Solar Mini 4.5", discountPercent: 70, promptPerMillionUsd: 0.03, completionPerMillionUsd: 0.12, contextLength: 131072, requests: 258391331 },
      { id: "~deepseek/deepseek-flash-latest", name: "DeepSeek: Flash Latest", discountPercent: 70, promptPerMillionUsd: 0.045, completionPerMillionUsd: 0.18, contextLength: 1048576, requests: 37291279 },
      { id: "~deepseek/deepseek-v4-flash-latest", name: "DeepSeek: V4 Flash Latest", discountPercent: 70, promptPerMillionUsd: 0.132, completionPerMillionUsd: 0.396, contextLength: 1048576, requests: 10176966 },
      { id: "upstage/solar-pro-4-contributor", name: "Upstage: Solar Pro 4 Contributor", discountPercent: 70, promptPerMillionUsd: 0.09, completionPerMillionUsd: 0.36, contextLength: 131072, requests: 14932 },
      { id: "tencent/hy4.1-flash", name: "Tencent: Hy4.1 flash", discountPercent: 50, promptPerMillionUsd: 0.035, completionPerMillionUsd: 0.1405, contextLength: 1048576, requests: 206600231 },
      { id: "mistralai/mistral-5-flash", name: "Mistral: Mistral 5 Flash", discountPercent: 50, promptPerMillionUsd: 0.084, completionPerMillionUsd: 0.24, contextLength: 262144, requests: 91820384 },
    ],
  },
  orchestrator: {
    enabled: true,
    mode: "promo",
    providerID: "openrouter",
    updatedAt: now,
    applyTo: ["primary", "compaction", "title", "generate"],
    configuredRoutes: {},
    routes: [
      { task: "quick", label: "Rapide", providerID: "openrouter", modelID: "upstage/solar-mini-4-5", inputPerMillionUsd: 0.03, outputPerMillionUsd: 0.12, estimatedCostUsd: 0.000083, listCostUsd: 0.000275, discountPercent: 70, promo: true, forced: false, estimatedInputTokens: 1802, estimatedOutputTokens: 251, contextLength: 131072, reason: "promo la moins chère (-70 %)" },
      { task: "code", label: "Code", providerID: "openrouter", modelID: "~deepseek/deepseek-flash-latest", inputPerMillionUsd: 0.045, outputPerMillionUsd: 0.18, estimatedCostUsd: 0.00059, listCostUsd: 0.00197, discountPercent: 70, promo: true, forced: false, estimatedInputTokens: 6011, estimatedOutputTokens: 1502, contextLength: 1048576, reason: "promo la moins chère (-70 %)" },
      { task: "reasoning", label: "Raisonnement", providerID: "openrouter", modelID: "upstage/solar-pro-4-contributor", inputPerMillionUsd: 0.09, outputPerMillionUsd: 0.36, estimatedCostUsd: 0.00117, listCostUsd: 0.0039, discountPercent: 70, promo: true, forced: false, estimatedInputTokens: 5006, estimatedOutputTokens: 2002, contextLength: 131072, reason: "promo la moins chère (-70 %)" },
      { task: "writing", label: "Rédaction", providerID: "openrouter", modelID: "tencent/hy4.1-flash", inputPerMillionUsd: 0.035, outputPerMillionUsd: 0.1405, estimatedCostUsd: 0.00022, listCostUsd: 0.00044, discountPercent: 50, promo: true, forced: false, estimatedInputTokens: 1503, estimatedOutputTokens: 1202, contextLength: 1048576, reason: "promo la moins chère (-50 %)" },
      { task: "translation", label: "Traduction", providerID: "openrouter", modelID: "tencent/hy4.1-flash", inputPerMillionUsd: 0.035, outputPerMillionUsd: 0.1405, estimatedCostUsd: 0.00018, listCostUsd: 0.00036, discountPercent: 50, promo: true, forced: false, estimatedInputTokens: 1003, estimatedOutputTokens: 1002, contextLength: 1048576, reason: "promo la moins chère (-50 %)" },
      { task: "summarization", label: "Résumé", providerID: "openrouter", modelID: "~deepseek/deepseek-v4-flash-latest", inputPerMillionUsd: 0.132, outputPerMillionUsd: 0.396, estimatedCostUsd: 0.00125, listCostUsd: 0.00416, discountPercent: 70, promo: true, forced: false, estimatedInputTokens: 7006, estimatedOutputTokens: 801, contextLength: 1048576, reason: "promo la moins chère (-70 %)" },
      { task: "vision", label: "Vision", providerID: "openrouter", modelID: "mistralai/mistral-5-flash", inputPerMillionUsd: 0.084, outputPerMillionUsd: 0.24, estimatedCostUsd: 0.00044, listCostUsd: 0.00088, discountPercent: 50, promo: true, forced: false, estimatedInputTokens: 3002, estimatedOutputTokens: 801, contextLength: 262144, reason: "promo la moins chère (-50 %)" },
    ],
    lastDecision: {
      at: now - 42_000,
      sessionID: "ses_test",
      kind: "primary",
      task: "code",
      providerID: "openrouter",
      fromModelID: "openai/gpt-6.3-astra",
      toModelID: "~deepseek/deepseek-flash-latest",
      modelName: "DeepSeek: Flash Latest",
      changed: true,
      promo: true,
      discountPercent: 70,
      estimatedCostUsd: 0.00059,
      listCostUsd: 0.00197,
      reason: "promo la moins chère (-70 %)",
      source: "prompt",
    },
  },
  local: {
    generatedAt: now,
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
      lastUsedAt: now,
    },
    periods: {
      today: { costUsd: 0.5, requests: 1, totalTokens: 1200 },
      month: { costUsd: 1.5, requests: 3, totalTokens: 2400 },
    },
    models: [
      { key: "a", providerID: "openrouter", modelID: "openai/gpt-6.3-astra", costUsd: 1.2, requests: 2, inputTokens: 1800, outputTokens: 200, reasoningTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 2000, firstUsedAt: Date.UTC(2026, 11, 1), lastUsedAt: now },
      { key: "b", providerID: "openrouter", modelID: "deepseek/deepseek-v4.1-flash-1214", costUsd: 0.3, requests: 1, inputTokens: 200, outputTokens: 200, reasoningTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 400, firstUsedAt: Date.UTC(2026, 11, 20), lastUsedAt: now },
    ],
    backfill: { status: "done", scannedSessions: 12, importedMessages: 48 },
  },
  errors: {},
}

const state: TuiViewState = { snapshot, loading: false, refreshing: false, error: null }

function panelFor(width: number, height: number): PanelInput {
  return { name: PANEL_NAME, sessionID: "ses_test", width, height: width, presentation: "panel", focused: true, focus() {}, close() {}, toggleFullscreen() {} } as PanelInput
}

const mode = process.argv[2] ?? "panel"

if (mode === "panel") {
  const width = Number(process.argv[3] ?? 100)
  const height = Number(process.argv[4] ?? 34)
  const setup = await testRender(
    () => <DashboardPanel ctx={fakeContext} state={state} threshold={5} refresh={() => {}} panel={panelFor(width, height)} />,
    { width, height },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "sidebar") {
  const width = Number(process.argv[3] ?? 42)
  const height = Number(process.argv[4] ?? 22)
  const setup = await testRender(
    () => <SidebarView ctx={fakeContext} state={state} threshold={5} refresh={() => {}} />,
    { width, height },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "footer") {
  const setup = await testRender(() => <FooterStatus ctx={fakeContext} state={state} threshold={5} />, { width: 30, height: 3 })
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
}
