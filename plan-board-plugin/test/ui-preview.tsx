/**
 * Standalone visual harness: renders the TUI views with the OpenTUI test renderer.
 * Run with: bun --preload @opentui/solid/preload test/ui-preview.tsx [panel|sidebar|footer|empty] [width] [height]
 */
import { testRender } from "@opentui/solid"
import { RGBA } from "@opentui/core"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { DashboardPanel, PANEL_NAME, PlanFooter, PlanSidebar, type TuiViewState } from "../src/views.tsx"
import { snapshotFromPlan } from "../src/plan.ts"
import type { DevelopmentPlan } from "../src/types.ts"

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

const now = Date.UTC(2026, 11, 30, 9, 30, 0)
const project = { id: "p1", name: "portail-client", directory: "C:/projets/portail-client" }

const plan: DevelopmentPlan = {
  version: 1,
  title: "Refonte du portail client",
  summary: "Moderniser le portail en trois étapes : socle, panneau d'administration, déploiement.",
  tasks: [
    { id: "t1", title: "Initialiser le socle Next.js, TypeScript strict et Vitest", status: "done", agents: ["build"], phase: "Phase 1 — Socle", notes: "Typecheck et tests verts" },
    { id: "t2", title: "Modéliser les tâches et leurs statuts", status: "done", agents: ["build"], phase: "Phase 1 — Socle" },
    { id: "t3", title: "Créer le panneau OpenTUI (progression, phases, agents)", status: "in_progress", agents: ["build", "Itri"], phase: "Phase 2 — Interface", priority: "high" },
    { id: "t4", title: "Ajouter la carte barre latérale et le pied de page", status: "in_progress", agents: ["Itri"], phase: "Phase 2 — Interface" },
    { id: "t5", title: "Documenter l'outil plan_update pour les agents", status: "todo", agents: ["Benna"], phase: "Phase 2 — Interface", priority: "medium" },
    { id: "t6", title: "Déployer le tableau de bord sur le VPS", status: "blocked", agents: ["Benna", "Amessas"], phase: "Phase 3 — Mise en production", notes: "En attente de l'accès au VPS" },
    { id: "t7", title: "Ancienne maquette Figma", status: "cancelled", agents: ["build"], phase: "Phase 3 — Mise en production" },
  ],
  createdAt: now - 3 * 86_400_000,
  updatedAt: now,
  updatedBy: "build",
}

const snapshot = snapshotFromPlan(plan, project, now)
const state: TuiViewState = { snapshot, loading: false, refreshing: false, error: null, showDone: true }
const emptyState: TuiViewState = { snapshot: snapshotFromPlan(null, project, now), loading: false, refreshing: false, error: null, showDone: true }

function panelFor(width: number): PanelInput {
  return { name: PANEL_NAME, sessionID: "ses_test", width, presentation: "panel", focused: true, focus() {}, close() {}, toggleFullscreen() {} } as PanelInput
}

const mode = process.argv[2] ?? "panel"

if (mode === "panel" || mode === "empty") {
  const width = Number(process.argv[3] ?? 100)
  const height = Number(process.argv[4] ?? 34)
  const shown = mode === "empty" ? emptyState : state
  const setup = await testRender(
    () => <DashboardPanel ctx={fakeContext} state={shown} panel={panelFor(width)} />,
    { width, height },
  )
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "sidebar" || mode === "sidebar-empty") {
  const width = Number(process.argv[3] ?? 42)
  const height = Number(process.argv[4] ?? 24)
  const shown = mode === "sidebar-empty" ? emptyState : state
  const setup = await testRender(() => <PlanSidebar ctx={fakeContext} state={shown} />, { width, height })
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
} else if (mode === "footer" || mode === "footer-empty") {
  const shown = mode === "footer-empty" ? emptyState : state
  const setup = await testRender(() => <PlanFooter ctx={fakeContext} state={shown} />, { width: 30, height: 3 })
  await setup.renderOnce()
  console.log(setup.captureCharFrame())
  await setup.dispose()
}
