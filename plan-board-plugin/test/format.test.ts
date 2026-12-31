import { describe, expect, test } from "bun:test"
import {
  EMPTY_PLAN_HINT,
  agentBadges,
  agentSummaryText,
  buildPlanText,
  buildPlanUpdateSummary,
  formatPercent,
  formatRelativeTime,
  priorityLabel,
  progressBar,
  statusLabel,
  statusMarker,
  taskAgentsShort,
  truncate,
} from "../src/format.ts"
import { snapshotFromPlan } from "../src/plan.ts"
import type { DevelopmentPlan, PlanTask } from "../src/types.ts"

const TASKS: PlanTask[] = [
  { id: "t1", title: "Socle du projet", status: "done", agents: ["build"], phase: "Phase 1", notes: "Typecheck vert" },
  { id: "t2", title: "Panneau TUI", status: "in_progress", agents: ["build", "Itri"], phase: "Phase 1", priority: "high" },
  { id: "t3", title: "Déploiement", status: "blocked", agents: ["Benna"], phase: "Phase 2", notes: "En attente du VPS" },
  { id: "t4", title: "Documentation", status: "todo", agents: ["build"], phase: "Phase 2", priority: "medium" },
  { id: "t5", title: "Ancienne piste", status: "cancelled", agents: ["build"], phase: "Phase 2" },
  { id: "t6", title: "Tests", status: "done", agents: ["Itri"], phase: "Phase 2" },
]

const PLAN: DevelopmentPlan = {
  version: 1,
  title: "Refonte du portail",
  summary: "Moderniser le portail client en trois étapes.",
  tasks: TASKS,
  createdAt: 1000,
  updatedAt: Date.UTC(2026, 11, 30, 9, 30, 0),
  updatedBy: "build",
}

const PROJECT = { id: "p1", name: "portail", directory: "C:/projets/portail" }
const SNAPSHOT = snapshotFromPlan(PLAN, PROJECT, Date.UTC(2026, 11, 30, 10, 0, 0))

describe("plan formatting helpers", () => {
  test("status labels and markers", () => {
    expect(statusLabel("todo")).toBe("À faire")
    expect(statusLabel("in_progress")).toBe("En cours")
    expect(statusLabel("blocked")).toBe("Bloqué")
    expect(statusLabel("done")).toBe("Terminé")
    expect(statusLabel("cancelled")).toBe("Annulé")
    expect(statusMarker("done")).toBe("✓")
    expect(statusMarker("in_progress")).toBe("◐")
    expect(priorityLabel("high")).toBe("haute")
    expect(priorityLabel(undefined)).toBeUndefined()
  })

  test("progressBar and formatPercent clamp values", () => {
    expect(progressBar(0.4, 10)).toBe("████░░░░░░")
    expect(progressBar(0, 5)).toBe("░░░░░")
    expect(progressBar(1, 5)).toBe("█████")
    expect(progressBar(2, 5)).toBe("█████")
    expect(progressBar(-1, 5)).toBe("░░░░░")
    expect(formatPercent(0.4)).toBe("40 %")
    expect(formatPercent(0.404)).toBe("40 %")
    expect(formatPercent(1)).toBe("100 %")
    expect(formatPercent(Number.NaN)).toBe("0 %")
  })

  test("truncate and agent helpers", () => {
    expect(truncate("abcdefghij", 6)).toBe("abcde…")
    expect(truncate("abc", 6)).toBe("abc")
    expect(agentBadges(["build", "Itri"])).toBe("@build @Itri")
    expect(agentBadges([])).toBe("non assigné")
    expect(agentBadges(["build", "Itri", "Benna"], 12)).toBe("@build @Itri…")
    expect(taskAgentsShort(["build", "Itri"], 20)).toBe("@build @Itri")
    expect(agentSummaryText({ name: "build", total: 3, active: 2, done: 1 })).toBe("3 tâche(s) · 2 active(s) · 1 terminée(s)")
    expect(agentSummaryText({ name: "Tafat", total: 1, active: 0, done: 0, cancelled: 1 })).toBe("1 tâche(s) · 1 annulée(s)")
    expect(agentSummaryText({ name: "Itri", total: 2, active: 0, done: 2, cancelled: 0 })).toBe("2 tâche(s) · 2 terminée(s)")
  })

  test("relative time", () => {
    const now = 1_000_000
    expect(formatRelativeTime(now - 1000, now)).toBe("à l'instant")
    expect(formatRelativeTime(now - 30_000, now)).toBe("il y a 30 s")
    expect(formatRelativeTime(now - 120_000, now)).toBe("il y a 2 min")
    expect(formatRelativeTime(now - 7_200_000, now)).toBe("il y a 2 h")
    expect(formatRelativeTime(null, now)).toBe("jamais")
  })
})

describe("buildPlanText", () => {
  test("renders the full plan, agents, statuses and notes", () => {
    const text = buildPlanText(SNAPSHOT)
    expect(text).toContain("## Plan de développement — Refonte du portail")
    expect(text).toContain("_Moderniser le portail client en trois étapes._")
    expect(text).toContain("**Progression : 40 % (2/5 terminés)**")
    expect(text).toContain("En cours 1 · À faire 1 · Bloqué 1")
    expect(text).toContain("Annulé 1")
    expect(text).toContain("### Phase 1 — 1/2 terminés")
    expect(text).toContain("### Phase 2 — 1/3 terminés")
    expect(text).toContain("- [x] **Socle du projet** — `@build`")
    expect(text).toContain("  Typecheck vert")
    expect(text).toContain("- [~] **Panneau TUI** — `@build` `@Itri` (priorité haute)")
    expect(text).toContain("- [!] **Déploiement** — `@Benna`")
    expect(text).toContain("- [ ] **Documentation** — `@build` (priorité moyenne)")
    expect(text).toContain("- [-] **Ancienne piste**")
    expect(text).toContain("**Agents impliqués :** @build, @Itri, @Benna")
    expect(text).toContain("par @build")
    expect(text).toContain("projet portail")
  })

  test("can hide done/cancelled tasks and cap long phases", () => {
    const hidden = buildPlanText(SNAPSHOT, { showDone: false })
    expect(hidden).not.toContain("Socle du projet")
    expect(hidden).not.toContain("Ancienne piste")
    expect(hidden).not.toContain("Tests")
    expect(hidden).toContain("Panneau TUI")
    expect(hidden).toContain("_3 tâche(s) terminée(s) ou annulée(s) masquée(s)._")
    expect(hidden).toContain("### Phase 2 — 1/3 terminés")
    expect(hidden).toContain("Déploiement")
    expect(hidden).toContain("Documentation")

    const limited = buildPlanText(SNAPSHOT, { maxPerPhase: 1 })
    expect(limited).toContain("Socle du projet")
    expect(limited).not.toContain("Panneau TUI")
    expect(limited).toContain("… et 1 autre(s) tâche(s)")
    expect(limited).toContain("… et 3 autre(s) tâche(s)")
  })

  test("empty plans return the onboarding hint", () => {
    const empty = buildPlanText(snapshotFromPlan(null, PROJECT))
    expect(empty).toContain("## Plan de développement")
    expect(empty).toContain(EMPTY_PLAN_HINT)
    expect(empty).toContain("plan_update")
  })
})

describe("buildPlanUpdateSummary", () => {
  test("summarises stats and agents", () => {
    const summary = buildPlanUpdateSummary(SNAPSHOT)
    expect(summary).toContain("Plan « Refonte du portail » mis à jour : 6 tâche(s)")
    expect(summary).toContain("2 terminée(s), 1 en cours, 1 à faire, 1 bloquée(s), 1 annulée(s)")
    expect(summary).toContain("agents : @build, @Itri, @Benna")
    expect(buildPlanUpdateSummary(snapshotFromPlan(null, PROJECT))).toBe("Plan de développement effacé.")
  })
})
