/**
 * Standalone visual harness: renders the TUI views with the OpenTUI test renderer.
 * Run with: bun --preload @opentui/solid/preload test/ui-preview.tsx [panel|panel-narrow|sidebar|footer] [width] [height]
 */
import { testRender } from "@opentui/solid"
import { RGBA } from "@opentui/core"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { ContextFooterStatus, ContextSidebar, DashboardPanel, PANEL_NAME } from "../src/views.tsx"
import type { TuiViewState } from "../src/types.ts"
import { makeInstructions, makeSession, makeStats, makeUsage, LOCATION, SESSION_ID } from "./fixtures.ts"

const c = (hex: string) => RGBA.fromHex(hex)

const fakeContext = {
  options: {},
  location: LOCATION,
  data: {
    session: {
      get: (id: string) => (id === SESSION_ID ? makeSession() : undefined),
      status: () => "idle",
    },
  },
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

const state: TuiViewState = {
  sessionID: SESSION_ID,
  usage: makeUsage(),
  instructions: makeInstructions(),
  stats: makeStats(),
  loading: false,
  refreshing: false,
  error: null,
  statsError: null,
  fetchedAt: Date.UTC(2026, 11, 30, 10, 0, 0),
  sortMode: "steps",
  showDetails: false,
}

function panelFor(width: number): PanelInput {
  return { name: PANEL_NAME, sessionID: SESSION_ID, width, presentation: "panel", focused: true, focus() {}, close() {}, toggleFullscreen() {} } as PanelInput
}

const mode = process.argv[2] ?? "panel"

if (mode === "panel" || mode === "panel-narrow" || mode === "panel-details") {
  const width = Number(process.argv[3] ?? (mode === "panel-narrow" ? 64 : 112))
  const height = Number(process.argv[4] ?? (mode === "panel-narrow" ? 50 : 58))
  const shown: TuiViewState = mode === "panel-details" ? { ...state, showDetails: true, sortMode: "tokens" } : state
  const setup = await testRender(
    () => <DashboardPanel ctx={fakeContext} state={shown} panel={panelFor(width)} />,
    { width, height },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "sidebar") {
  const setup = await testRender(
    () => <ContextSidebar ctx={fakeContext} state={state} sessionID={SESSION_ID} />,
    { width: Number(process.argv[3] ?? 42), height: Number(process.argv[4] ?? 24) },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "footer") {
  const setup = await testRender(
    () => <ContextFooterStatus ctx={fakeContext} state={state} sessionID={SESSION_ID} />,
    { width: 70, height: 3 },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
}
