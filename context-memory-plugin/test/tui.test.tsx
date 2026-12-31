import { describe, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { RGBA } from "@opentui/core"
import type { Context } from "@opencode/plugin/tui/context"
import TuiPlugin from "../src/tui.tsx"
import { makeInstructions, makeSession, makeStats, makeUsage, LOCATION, SESSION_ID } from "./fixtures.ts"

const OTHER_SESSION = "ses_other"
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

interface HarnessOptions {
  usageResponse?: unknown
  statsResponse?: unknown
  instructionsResponse?: unknown
  route?: { type: string; sessionID?: string }
}

interface Harness {
  context: Context
  commands: Map<string, any>
  layers: Array<{ factory: () => any; layer: any }>
  slots: Map<string, Array<(input?: any) => unknown>>
  toasts: any[]
  alerts: any[]
  usageCalls: Array<{ sessionID: string; topItems?: number; includeText?: boolean }>
  statsCalls: Array<{ tools?: string }>
  instructionCalls: Array<{ sessionID: string }>
  panelOpenCalls: Array<{ name: string; options?: unknown }>
  panelCloseCalls: number
  setUsageResponse(value: unknown): void
  setStatsResponse(value: unknown): void
  setInstructionsResponse(value: unknown): void
  setRoute(route: { type: string; sessionID?: string }): void
  setPanel(name: string | null, sessionID?: string): void
  setAllowPanelOpen(value: boolean): void
  emit(type: string, data: Record<string, unknown>, location?: unknown): void
  getListener(): ((event: any) => void) | undefined
}

function createHarness(options: HarnessOptions = {}): Harness {
  let usageResponse: unknown = options.usageResponse ?? makeUsage()
  let statsResponse: unknown = options.statsResponse ?? makeStats()
  let instructionsResponse: unknown = options.instructionsResponse ?? []
  let allowPanelOpen = true

  const [route, setRoute] = createSignal<any>(options.route ?? { type: "session", sessionID: SESSION_ID })
  const [panelCurrent, setPanelCurrent] = createSignal<any>(undefined)

  const commands = new Map<string, any>()
  const layers: Array<{ factory: () => any; layer: any }> = []
  const slots = new Map<string, Array<(input?: any) => unknown>>()
  const toasts: any[] = []
  const alerts: any[] = []
  const usageCalls: Array<{ sessionID: string; topItems?: number; includeText?: boolean }> = []
  const statsCalls: Array<{ tools?: string }> = []
  const instructionCalls: Array<{ sessionID: string }> = []
  const panelOpenCalls: Array<{ name: string; options?: unknown }> = []
  let panelCloseCalls = 0
  let listener: ((event: any) => void) | undefined

  function resolve(value: unknown) {
    const resolved = typeof value === "function" ? (value as () => unknown)() : value
    if (resolved instanceof Error) throw resolved
    return structuredClone(resolved)
  }

  const client = {
    experimental: {
      session: {
        contextUsage: async (input: { sessionID: string; topItems?: number; includeText?: boolean }) => {
          usageCalls.push(input)
          return resolve(usageResponse)
        },
        stats: async (input: { tools?: string }) => {
          statsCalls.push(input)
          return resolve(statsResponse)
        },
        instructions: {
          entry: {
            list: async (input: { sessionID: string }) => {
              instructionCalls.push(input)
              return resolve(instructionsResponse)
            },
          },
        },
      },
    },
  }

  const context = {
    options: {},
    app: { version: "2.7.0", channel: "test" },
    location: LOCATION,
    theme,
    client,
    data: {
      location: { default: () => LOCATION },
      session: {
        get: (id: string) => {
          if (id === SESSION_ID) return makeSession()
          if (id === OTHER_SESSION) return makeSession({ id: OTHER_SESSION, title: "Autre session" })
          return undefined
        },
        root: (id: string) => id,
        family: (id: string) => [id],
        status: () => "idle",
      },
      listen(handler: (event: any) => void) {
        listener = handler
        return () => {
          if (listener === handler) listener = undefined
        }
      },
    },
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
        alert: async (dialogOptions: any) => { alerts.push(dialogOptions) },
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
        open(name: string, options?: unknown) {
          panelOpenCalls.push({ name, options })
          if (!allowPanelOpen) return false
          const currentRoute = route()
          if (currentRoute.type !== "session") return false
          setPanelCurrent({ name, sessionID: currentRoute.sessionID })
          return true
        },
        close() {
          panelCloseCalls += 1
          setPanelCurrent(undefined)
        },
        current: () => panelCurrent(),
      },
      router: {
        current: () => route(),
        navigate() {},
        register() {
          return () => {}
        },
      },
      format: { path: (value: string) => value },
      tabs: {}, model: {},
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
    usageCalls,
    statsCalls,
    instructionCalls,
    panelOpenCalls,
    get panelCloseCalls() {
      return panelCloseCalls
    },
    setUsageResponse(value) { usageResponse = value },
    setStatsResponse(value) { statsResponse = value },
    setInstructionsResponse(value) { instructionsResponse = value },
    setRoute(next) { setRoute(next as any) },
    setPanel(name, sessionID = SESSION_ID) {
      setPanelCurrent(name ? { name, sessionID } : undefined)
    },
    setAllowPanelOpen(value) { allowPanelOpen = value },
    emit(type, data, location = LOCATION) {
      listener?.({ details: { type, data, location } })
    },
    getListener: () => listener,
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("Context & Memory TUI plugin", () => {
  test("registers slots, commands, panel keymap and loads context, memory and per-model counters", async () => {
    const harness = createHarness({ instructionsResponse: makeInstructions() })
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    expect([...harness.slots.keys()].sort()).toEqual(["prompt.footer.status", "session.panel", "sidebar.content"])
    expect([...harness.commands.keys()]).toEqual(["context-memory.dashboard", "context-memory.refresh"])
    expect(harness.commands.get("context-memory.dashboard").slash).toMatchObject({
      name: "contexte",
      aliases: ["context", "ctx", "memoire", "memory"],
    })

    expect(harness.usageCalls[0]).toEqual({ sessionID: SESSION_ID, topItems: 4, includeText: false })
    expect(harness.instructionCalls[0]).toEqual({ sessionID: SESSION_ID })
    expect(harness.statsCalls[0]).toEqual({ tools: "none" })

    // Opening the dashboard in a session asks the host to open the session panel.
    harness.commands.get("context-memory.dashboard").run()
    await flush()
    expect(harness.panelOpenCalls[0]).toEqual({
      name: "context-memory.dashboard",
      options: { presentation: "panel" },
    })

    // Panel shortcuts are only active while our panel is selected.
    const panelLayer = () => harness.layers.find((entry) => entry.layer.priority === 20)!
    expect(panelLayer().layer.enabled).toBe(false)
    const active = panelLayer().factory()
    expect(active.enabled).toBe(true)
    expect(active.commands.map((command: any) => command.bind)).toEqual(["r", "f", "s", "c", "escape"])
    expect(active.commands.map((command: any) => command.id)).toEqual([
      "context-memory.dashboard.refresh",
      "context-memory.dashboard.fullscreen",
      "context-memory.dashboard.sort",
      "context-memory.dashboard.details",
      "context-memory.dashboard.close",
    ])

    // s cycles the per-model sort mode, c toggles details, Escape closes the panel.
    active.commands[2].run()
    active.commands[3].run()
    active.commands[4].run()
    expect(harness.panelCloseCalls).toBe(1)

    // Manual refresh forces both the context usage and the per-model counters calls.
    const usageCallsBefore = harness.usageCalls.length
    const statsCallsBefore = harness.statsCalls.length
    harness.setUsageResponse(makeUsage({ estimatedTotal: 200_000 }))
    harness.commands.get("context-memory.refresh").run()
    await flush()
    expect(harness.usageCalls.length).toBeGreaterThan(usageCallsBefore)
    expect(harness.statsCalls.length).toBeGreaterThan(statsCallsBefore)
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("Contexte actualisé")

    // Leaving the session and opening /contexte falls back to the summary dialog with counters
    // sorted according to the previously cycled sort mode.
    harness.setRoute({ type: "home" })
    await flush()
    harness.commands.get("context-memory.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1)).toMatchObject({ title: "Contexte & mémoire" })
    expect(harness.alerts.at(-1).message).toContain("Compteurs par modèle (tri : tokens)")
    expect(harness.alerts.at(-1).message).toContain("`openai/gpt-6.3-astra` — 914 étape(s)")

    await cleanup?.()
    expect(harness.getListener()).toBeUndefined()
  })

  test("follows live usage events for the active session/project and switches sessions", async () => {
    const harness = createHarness()
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()
    const initialUsageCalls = harness.usageCalls.length

    // Another session's update is ignored.
    harness.emit("session.usage.updated", { sessionID: OTHER_SESSION })
    await wait(420)
    expect(harness.usageCalls.length).toBe(initialUsageCalls)

    // Another location's update is ignored.
    harness.emit("session.usage.updated", { sessionID: SESSION_ID }, { directory: "C:/tmp/autre" })
    await wait(420)
    expect(harness.usageCalls.length).toBe(initialUsageCalls)

    // Our session's update refreshes context and counters after a short debounce.
    harness.emit("session.step.ended", { sessionID: SESSION_ID })
    await wait(420)
    expect(harness.usageCalls.length).toBeGreaterThan(initialUsageCalls)
    expect(harness.usageCalls.at(-1)?.sessionID).toBe(SESSION_ID)

    // Switching to another session loads its own context/memory.
    harness.setRoute({ type: "session", sessionID: OTHER_SESSION })
    await flush()
    expect(harness.usageCalls.at(-1)?.sessionID).toBe(OTHER_SESSION)

    await cleanup?.()
  })

  test("reports context/counter errors and recovers on refresh", async () => {
    const harness = createHarness({
      usageResponse: new Error("API down"),
      statsResponse: new Error("stats down"),
    })
    harness.setAllowPanelOpen(false)
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    harness.commands.get("context-memory.dashboard").run()
    await flush()
    await flush()
    expect(harness.alerts.at(-1)?.title).toBe("Contexte & mémoire")
    expect(harness.alerts.at(-1)?.message).toContain("Contexte indisponible")
    expect(harness.alerts.at(-1)?.message).toContain("API down")

    harness.setUsageResponse(makeUsage())
    harness.setStatsResponse(makeStats())
    harness.commands.get("context-memory.refresh").run()
    await flush()
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("Contexte actualisé")

    await cleanup?.()
  })

  test("home screen shows global per-model counters and can refresh them", async () => {
    const harness = createHarness({
      route: { type: "home" },
      statsResponse: new Error("stats down"),
    })
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    harness.commands.get("context-memory.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1)?.message).toContain("Compteurs par modèle indisponibles : stats down")

    harness.setStatsResponse(makeStats())
    harness.commands.get("context-memory.refresh").run()
    await flush()
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("Compteurs par modèle actualisés (3 modèle(s))")

    harness.commands.get("context-memory.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1)?.message).toContain("Compteurs par modèle (tri : étapes)")
    expect(harness.alerts.at(-1)?.message).toContain("71 session(s)")

    await cleanup?.()
  })
})
