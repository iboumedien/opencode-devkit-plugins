import { describe, expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import type { Context } from "@opencode/plugin/tui/context"
import TuiPlugin from "../src/tui.tsx"
import { buildBalanceText, buildUsageText } from "../src/format.ts"
import type { Snapshot } from "../src/types.ts"

const color = (hex: string) => RGBA.fromHex(hex)

const theme = {
  text: {
    base: color("#e6e6e6"),
    muted: color("#9aa0a6"),
    faint: color("#6b7280"),
    feedback: {
      success: { base: color("#5bd75b"), muted: color("#3f9e3f") },
      warning: { base: color("#f5c451"), muted: color("#b58a2a") },
      error: { base: color("#ff6b6b"), muted: color("#c94a4a") },
      info: { base: color("#6cb6ff"), muted: color("#4a86c9") },
    },
  },
  hue: { accent: { 300: color("#c4b5fd"), 400: color("#a78bfa") } },
  border: { base: color("#3f3f46") },
  background: { raised: { base: color("#18181b") } },
}

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  const now = Date.UTC(2026, 11, 29, 16, 45, 12)
  return {
    version: 1,
    fetchedAt: now,
    fetchedOkAt: now,
    source: { baseUrl: "https://openrouter.ai/api/v1", hasApiKey: true, hasManagementKey: false, keyOrigin: "provider" },
    account: { totalCredits: 20, totalUsage: 4.5, remaining: 15.5, fetchedAt: now },
    key: {
      label: "sk-or-v1-a29...fee",
      isManagementKey: false,
      isFreeTier: false,
      limit: 30,
      limitRemaining: 26.3,
      limitReset: null,
      usage: 3.7,
      usageDaily: 0.15,
      usageWeekly: 0.19,
      usageMonthly: 3.41,
    },
    local: {
      generatedAt: now,
      since: now - 86_400_000,
      totals: {
        costUsd: 0.01,
        requests: 2,
        inputTokens: 100,
        outputTokens: 20,
        reasoningTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 120,
        firstUsedAt: now - 86_400_000,
        lastUsedAt: now,
      },
      periods: {
        today: { costUsd: 0.01, requests: 2, totalTokens: 120 },
        month: { costUsd: 0.01, requests: 2, totalTokens: 120 },
      },
      models: [
        {
          key: "a",
          providerID: "openrouter",
          modelID: "deepseek/deepseek-v4.1-flash-1214",
          costUsd: 0.01,
          requests: 2,
          inputTokens: 100,
          outputTokens: 20,
          reasoningTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          totalTokens: 120,
          firstUsedAt: now - 86_400_000,
          lastUsedAt: now,
        },
      ],
      backfill: { status: "done", scannedSessions: 1, importedMessages: 2 },
    },
    errors: {},
    ...overrides,
  }
}

interface Harness {
  context: Context
  commands: Map<string, any>
  layers: Array<{ factory: () => any; layer: any }>
  slots: Map<string, Array<(input?: any) => unknown>>
  toasts: any[]
  alerts: any[]
  snapshotCalls: Array<{ refresh?: boolean }>
  configureCalls: Array<{ enabled?: boolean; mode?: string }>
  panelOpenCalls: Array<{ name: string; options?: unknown }>
  panelCloseCalls: number
  setPanel(name: string | undefined): void
  emit(snapshot: Snapshot): void
  getEventHandler(): ((event: any) => void) | undefined
}

function createHarness(responses: Snapshot[], options: Record<string, unknown> = {}): Harness {
  let responseIndex = 0
  let eventHandler: ((event: any) => void) | undefined
  let panelCurrent: { name: string; sessionID: string } | undefined
  const commands = new Map<string, any>()
  const layers: Array<{ factory: () => any; layer: any }> = []
  const slots = new Map<string, Array<(input?: any) => unknown>>()
  const toasts: any[] = []
  const alerts: any[] = []
  const snapshotCalls: Array<{ refresh?: boolean }> = []
  const configureCalls: Array<{ enabled?: boolean; mode?: string }> = []
  const panelOpenCalls: Array<{ name: string; options?: unknown }> = []
  let panelCloseCalls = 0
  let configuredSnapshot: Snapshot | undefined

  const client = {
    rpc(definition: any) {
      expect(definition.id).toBe("openrouter-credits")
      return {
        snapshot: async (input: { refresh?: boolean }) => {
          snapshotCalls.push(input)
          const snapshot = responses[Math.min(responseIndex++, responses.length - 1)]
          if (!snapshot) throw new Error("RPC failed")
          configuredSnapshot = structuredClone(snapshot)
          return { snapshot }
        },
        configureOrchestrator: async (input: { enabled?: boolean; mode?: string }) => {
          configureCalls.push(input)
          const snapshot = structuredClone(configuredSnapshot ?? makeSnapshot())
          const orchestrator = snapshot.orchestrator ?? {
            enabled: true,
            mode: "promo",
            providerID: "openrouter",
            updatedAt: Date.now(),
            applyTo: ["primary", "compaction", "title", "generate"],
            configuredRoutes: {},
            routes: [],
          }
          if (typeof input.enabled === "boolean") orchestrator.enabled = input.enabled
          if (input.mode === "promo" || input.mode === "eco") orchestrator.mode = input.mode
          snapshot.orchestrator = orchestrator
          configuredSnapshot = structuredClone(snapshot)
          return { snapshot }
        },
        events: {
          on(name: string, handler: (event: any) => void) {
            expect(name).toBe("updated")
            eventHandler = handler
            return () => {
              eventHandler = undefined
            }
          },
        },
      }
    },
  }

  const context = {
    options,
    app: { version: "2.7.0", channel: "test" },
    location: { directory: "C:/tmp" },
    theme,
    client,
    data: {},
    attention: {},
    markdown: {},
    storage: {},
    keymap: {
      layer(factory: () => any) {
        const layer = factory()
        layers.push({ factory, layer })
        for (const command of layer.commands ?? []) {
          if (command.id) commands.set(command.id, command)
        }
      },
    },
    ui: {
      toast: { show(toast: any) { toasts.push(toast) } },
      dialog: {
        alert: async (options: any) => { alerts.push(options) },
        show() {}, clear() {}, set() {}, confirm: async () => false, prompt: async () => undefined, select: async () => undefined,
      },
      slot(claim: any) {
        const path = claim.append ?? claim.prepend ?? claim.replace ?? claim.before ?? claim.after
        const list = slots.get(path) ?? []
        list.push(claim.render)
        slots.set(path, list)
        return () => {}
      },
      panel: {
        open(name: string, options?: unknown) { panelOpenCalls.push({ name, options }); return true },
        close() { panelCloseCalls += 1 },
        current: () => panelCurrent,
      },
      format: { path: (value: string) => value },
      router: {}, tabs: {}, model: {},
    },
    renderer: {},
  } as unknown as Context

  return {
    context,
    commands,
    layers,
    slots,
    toasts,
    alerts,
    snapshotCalls,
    configureCalls,
    panelOpenCalls,
    get panelCloseCalls() {
      return panelCloseCalls
    },
    setPanel(name) {
      panelCurrent = name ? { name, sessionID: "ses_test" } : undefined
    },
    emit(snapshot) {
      eventHandler?.({ data: { snapshot } })
    },
    getEventHandler: () => eventHandler,
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("TUI plugin wiring", () => {
  test("registers slots, commands, panel keymap and loads the snapshot", async () => {
    const harness = createHarness([makeSnapshot()])
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    expect([...harness.slots.keys()].sort()).toEqual(["home.footer.status", "session.panel", "sidebar.content"])
    expect([...harness.commands.keys()]).toEqual([
      "openrouter.dashboard",
      "openrouter.refresh",
      "openrouter.orchestrator.toggle",
      "openrouter.orchestrator.mode",
    ])
    expect(harness.snapshotCalls[0]).toEqual({ refresh: false })
    expect(harness.commands.get("openrouter.dashboard").slash).toMatchObject({ name: "openrouter", aliases: ["credits", "solde"] })

    // Opening the dashboard in a session asks the host to open the session panel.
    harness.commands.get("openrouter.dashboard").run()
    expect(harness.panelOpenCalls[0]).toEqual({ name: "openrouter.dashboard", options: { presentation: "panel" } })

    // The refresh command forces a remote refresh and confirms it with a toast.
    await harness.commands.get("openrouter.refresh").run()
    expect(harness.snapshotCalls.at(-1)).toEqual({ refresh: true })
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("15,50 $")

    // r is only bound while our panel is the active one.
    const refreshLayer = () => harness.layers.find((entry) => entry.layer.priority === 20)!
    expect(refreshLayer().layer.enabled).toBe(false)
    harness.setPanel("openrouter.dashboard")
    expect(refreshLayer().factory().enabled).toBe(true)
    expect(refreshLayer().factory().commands[0]).toMatchObject({ id: "openrouter.dashboard.refresh", bind: "r" })
    expect(refreshLayer().factory().commands[1]).toMatchObject({ id: "openrouter.dashboard.fullscreen", bind: "f" })
    expect(refreshLayer().factory().commands[2]).toMatchObject({ id: "openrouter.dashboard.close", bind: "escape" })

    // Escape closes our panel through the plugin UI API.
    refreshLayer().factory().commands[2].run()
    expect(harness.panelCloseCalls).toBe(1)

    await cleanup?.()
    expect(harness.getEventHandler()).toBeUndefined()
  })

  test("orchestrator palette commands toggle enabled and switch mode through RPC", async () => {
    const harness = createHarness([makeSnapshot()])
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    harness.commands.get("openrouter.orchestrator.toggle").run()
    await flush()
    expect(harness.configureCalls[0]).toEqual({ enabled: false })
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("Orchestrateur désactivé")

    harness.commands.get("openrouter.orchestrator.toggle").run()
    await flush()
    expect(harness.configureCalls[1]).toEqual({ enabled: true })
    expect(harness.toasts.at(-1).message).toContain("Orchestrateur activé")
    expect(harness.toasts.at(-1).message).toContain("mode promo")

    harness.commands.get("openrouter.orchestrator.mode").run()
    await flush()
    expect(harness.configureCalls[2]).toEqual({ mode: "eco" })
    expect(harness.toasts.at(-1).message).toContain("mode éco")

    await cleanup?.()
  })

  test("orchestrator command reports RPC errors without throwing", async () => {
    const failing = createHarness([makeSnapshot()])
    ;(failing.context as any).client.rpc = () => ({
      snapshot: async () => ({ snapshot: makeSnapshot() }),
      configureOrchestrator: async () => {
        throw new Error("boom")
      },
      events: { on: () => () => {} },
    })
    const cleanupFailing = await TuiPlugin.setup(failing.context)
    await flush()
    failing.commands.get("openrouter.orchestrator.toggle").run()
    await flush()
    expect(failing.toasts.at(-1)).toMatchObject({ variant: "error" })
    expect(failing.toasts.at(-1).message).toContain("boom")
    await cleanupFailing?.()
  })

  test("applies pushed snapshots and warns once when the balance is low", async () => {
    const first = makeSnapshot()
    const low = makeSnapshot({
      account: { totalCredits: 20, totalUsage: 17.5, remaining: 2.5, fetchedAt: Date.UTC(2026, 11, 29, 17, 0, 0) },
      fetchedAt: Date.UTC(2026, 11, 29, 17, 0, 0),
      fetchedOkAt: Date.UTC(2026, 11, 29, 17, 0, 0),
    })
    const low2 = makeSnapshot({
      account: { totalCredits: 20, totalUsage: 18, remaining: 2, fetchedAt: Date.UTC(2026, 11, 29, 17, 1, 0) },
      fetchedAt: Date.UTC(2026, 11, 29, 17, 1, 0),
      fetchedOkAt: Date.UTC(2026, 11, 29, 17, 1, 0),
    })
    const harness = createHarness([first], { lowBalanceThreshold: 5 })
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()
    expect(harness.toasts).toHaveLength(0)

    harness.emit(low)
    harness.emit(low2)
    const warnings = harness.toasts.filter((toast) => toast.variant === "warning")
    expect(warnings).toHaveLength(1)
    expect(warnings[0].message).toContain("Crédit OpenRouter faible : 2,50 $ restant.")

    await cleanup?.()
  })

  test("falls back to a dialog on the home screen and reports server errors", async () => {
    const harness = createHarness([makeSnapshot()])
    // Panel cannot open outside a session.
    ;(harness.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()
    harness.commands.get("openrouter.dashboard").run()
    await flush()
    expect(harness.alerts).toHaveLength(1)
    expect(harness.alerts[0]).toMatchObject({ title: "OpenRouter" })
    expect(harness.alerts[0].message).toContain("Crédit OpenRouter")
    await cleanup?.()

    // No snapshot from the server: commands still work and the dialog explains the problem.
    const failing = createHarness([])
    ;(failing.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanupFailing = await TuiPlugin.setup(failing.context)
    await flush()
    failing.commands.get("openrouter.dashboard").run()
    await flush()
    expect(failing.alerts[0].message).toContain("indisponible")
    await failing.commands.get("openrouter.refresh").run()
    expect(failing.toasts.at(-1)).toMatchObject({ variant: "error" })
    await cleanupFailing?.()
  })

  test("fallback dialog text matches the shared tool reports", () => {
    const snapshot = makeSnapshot()
    const message = `${buildBalanceText(snapshot)}\n\n${buildUsageText(snapshot, { source: "local", limit: 5 })}`
    expect(message).toContain("Crédit restant")
    expect(message).toContain("deepseek/deepseek-v4.1-flash-1214")
  })
})
