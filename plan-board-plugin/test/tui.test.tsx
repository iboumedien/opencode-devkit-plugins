import { describe, expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import type { Context } from "@opencode/plugin/tui/context"
import TuiPlugin from "../src/tui.tsx"
import { snapshotFromPlan } from "../src/plan.ts"
import type { DevelopmentPlan, PlanSnapshot } from "../src/types.ts"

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

const NOW = Date.UTC(2026, 11, 30, 10, 0, 0)
const LOCATION = { directory: "C:/tmp/demo" }
const PROJECT = { id: "p1", name: "demo", directory: "C:/tmp/demo" }

function makePlan(title = "Plan de test"): DevelopmentPlan {
  return {
    version: 1,
    title,
    summary: "Résumé du plan.",
    tasks: [
      { id: "t1", title: "Socle", status: "done", agents: ["build"], phase: "Phase 1" },
      { id: "t2", title: "Panneau TUI", status: "in_progress", agents: ["build", "Itri"], phase: "Phase 1", notes: "En cours" },
      { id: "t3", title: "Déploiement", status: "todo", agents: ["Benna"], phase: "Phase 2" },
    ],
    createdAt: NOW - 86_400_000,
    updatedAt: NOW,
    updatedBy: "build",
  }
}

function makeSnapshot(title?: string): PlanSnapshot {
  return snapshotFromPlan(makePlan(title), PROJECT, NOW)
}

interface Harness {
  context: Context
  commands: Map<string, any>
  layers: Array<{ factory: () => any; layer: any }>
  slots: Map<string, Array<(input?: any) => unknown>>
  toasts: any[]
  alerts: any[]
  snapshotCalls: Array<{ input: unknown; options: any }>
  panelOpenCalls: Array<{ name: string; options?: unknown }>
  panelCloseCalls: number
  setPanel(name: string | undefined): void
  emit(snapshot: PlanSnapshot, location?: { directory?: string; workspaceID?: string }): void
  getEventHandler(): ((event: any) => void) | undefined
}

function createHarness(
  responses: Array<PlanSnapshot | Error | Promise<PlanSnapshot>>,
  options: Record<string, unknown> = {},
): Harness {
  let responseIndex = 0
  let eventHandler: ((event: any) => void) | undefined
  let panelCurrent: { name: string; sessionID: string } | undefined
  const commands = new Map<string, any>()
  const layers: Array<{ factory: () => any; layer: any }> = []
  const slots = new Map<string, Array<(input?: any) => unknown>>()
  const toasts: any[] = []
  const alerts: any[] = []
  const snapshotCalls: Array<{ input: unknown; options: any }> = []
  const panelOpenCalls: Array<{ name: string; options?: unknown }> = []
  let panelCloseCalls = 0

  const client = {
    rpc(definition: any) {
      expect(definition.id).toBe("dev-plan")
      return {
        snapshot: async (input: unknown, requestOptions?: any) => {
          snapshotCalls.push({ input, options: requestOptions })
          const response = responses[Math.min(responseIndex++, responses.length - 1)]
          if (!response) throw new Error("RPC failed")
          if (response instanceof Error) throw response
          const snapshot = await response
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
    location: LOCATION,
    theme,
    client,
    data: {
      location: { default: () => LOCATION },
      on: () => () => {},
      listen: () => () => {},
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
    panelOpenCalls,
    get panelCloseCalls() {
      return panelCloseCalls
    },
    setPanel(name) {
      panelCurrent = name ? { name, sessionID: "ses_test" } : undefined
    },
    emit(snapshot, location = LOCATION) {
      eventHandler?.({ location, data: { snapshot } })
    },
    getEventHandler: () => eventHandler,
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe("Plan board TUI wiring", () => {
  test("registers slots, commands and panel keymap, and loads the snapshot for the current location", async () => {
    const harness = createHarness([makeSnapshot()])
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    expect([...harness.slots.keys()].sort()).toEqual(["home.footer.status", "session.panel", "sidebar.content"])
    expect([...harness.commands.keys()]).toEqual(["devplan.dashboard", "devplan.refresh"])
    expect(harness.commands.get("devplan.dashboard").slash).toMatchObject({ name: "plan", aliases: ["devplan", "planboard"] })
    expect(harness.snapshotCalls[0]).toEqual({ input: {}, options: { location: LOCATION } })

    harness.commands.get("devplan.dashboard").run()
    expect(harness.panelOpenCalls[0]).toEqual({ name: "devplan.dashboard", options: { presentation: "panel" } })

    await harness.commands.get("devplan.refresh").run()
    await flush()
    expect(harness.snapshotCalls.at(-1)).toEqual({ input: {}, options: { location: LOCATION } })
    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    expect(harness.toasts.at(-1).message).toContain("1/3 terminés")

    const panelLayer = () => harness.layers.find((entry) => entry.layer.priority === 20)!
    expect(panelLayer().layer.enabled).toBe(false)
    harness.setPanel("devplan.dashboard")
    const active = panelLayer().factory()
    expect(active.enabled).toBe(true)
    expect(active.commands.map((command: any) => command.bind)).toEqual(["r", "f", "c", "escape"])
    expect(active.commands.map((command: any) => command.id)).toEqual([
      "devplan.dashboard.refresh",
      "devplan.dashboard.fullscreen",
      "devplan.dashboard.toggle",
      "devplan.dashboard.close",
    ])

    // Escape closes our panel through the plugin UI API.
    active.commands[3].run()
    expect(harness.panelCloseCalls).toBe(1)

    await cleanup?.()
    expect(harness.getEventHandler()).toBeUndefined()
  })

  test("applies pushed snapshots only for the current location", async () => {
    const harness = createHarness([makeSnapshot("Titre initial")])
    ;(harness.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    // Another project's plan update must be ignored.
    harness.emit(makeSnapshot("Autre projet"), { directory: "C:/tmp/autre" })
    harness.commands.get("devplan.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1).message).toContain("Titre initial")
    expect(harness.alerts.at(-1).message).not.toContain("Autre projet")

    // Our project's update is applied and shown in the home fallback dialog.
    harness.emit(makeSnapshot("Titre mis à jour"))
    harness.commands.get("devplan.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1).message).toContain("Titre mis à jour")
    expect(harness.alerts.at(-1).message).toContain("@build")

    await cleanup?.()
  })

  test("ignores a stale initial response that resolves after a newer pushed update", async () => {
    const pending = deferred<PlanSnapshot>()
    const harness = createHarness([pending.promise])
    ;(harness.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    // An event arrives while the initial RPC snapshot is still in flight.
    harness.emit(makeSnapshot("Titre événement"))
    pending.resolve(makeSnapshot("Titre ancien"))
    await flush()

    harness.commands.get("devplan.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1).message).toContain("Titre événement")
    expect(harness.alerts.at(-1).message).not.toContain("Titre ancien")
    await cleanup?.()
  })

  test("a manual refresh finishing after a newer event does not overwrite it nor toast an error", async () => {
    const pending = deferred<PlanSnapshot>()
    const harness = createHarness([makeSnapshot("Titre initial"), pending.promise, pending.promise])
    ;(harness.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanup = await TuiPlugin.setup(harness.context)
    await flush()

    // Manual refresh starts, then an event pushes a newer plan before the RPC reply arrives.
    harness.commands.get("devplan.refresh").run()
    await flush()
    harness.emit(makeSnapshot("Titre événement"))
    pending.resolve(makeSnapshot("Titre ancien"))
    await flush()

    expect(harness.toasts.at(-1)).toMatchObject({ variant: "success" })
    harness.commands.get("devplan.dashboard").run()
    await flush()
    expect(harness.alerts.at(-1).message).toContain("Titre événement")
    expect(harness.alerts.at(-1).message).not.toContain("Titre ancien")

    // A refresh that fails after a newer event must not show an error toast.
    const failing = deferred<PlanSnapshot>()
    const failingHarness = createHarness([makeSnapshot("Titre initial"), failing.promise])
    const cleanupFailing = await TuiPlugin.setup(failingHarness.context)
    await flush()
    failingHarness.commands.get("devplan.refresh").run()
    await flush()
    failingHarness.emit(makeSnapshot("Titre événement"))
    failing.reject(new Error("timeout"))
    await flush()
    expect(failingHarness.toasts).toHaveLength(0)
    await cleanupFailing?.()
    await cleanup?.()
  })

  test("reports server errors and explains the empty state", async () => {
    const failing = createHarness([new Error("RPC down")])
    ;(failing.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanupFailing = await TuiPlugin.setup(failing.context)
    await flush()
    failing.commands.get("devplan.dashboard").run()
    await flush()
    expect(failing.alerts[0].message).toContain("indisponible")
    await failing.commands.get("devplan.refresh").run()
    await flush()
    expect(failing.toasts.at(-1)).toMatchObject({ variant: "error" })
    await cleanupFailing?.()

    const empty = createHarness([snapshotFromPlan(null, PROJECT, NOW)])
    ;(empty.context.ui.panel.open as unknown as (name: string, options?: unknown) => boolean) = () => false
    const cleanupEmpty = await TuiPlugin.setup(empty.context)
    await flush()
    empty.commands.get("devplan.dashboard").run()
    await flush()
    expect(empty.alerts[0].message).toContain("Aucun plan de développement")
    await empty.commands.get("devplan.refresh").run()
    await flush()
    expect(empty.toasts.at(-1)).toMatchObject({ variant: "success", message: "Aucun plan de développement pour ce projet." })
    await cleanupEmpty?.()
  })
})
