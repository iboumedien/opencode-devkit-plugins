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
  { id: "t1", title: "Project foundation", status: "done", agents: ["build"], phase: "Phase 1", notes: "Typecheck green" },
  { id: "t2", title: "TUI panel", status: "in_progress", agents: ["build", "Itri"], phase: "Phase 1", priority: "high" },
  { id: "t3", title: "Deployment", status: "blocked", agents: ["Benna"], phase: "Phase 2", notes: "Waiting for the VPS" },
  { id: "t4", title: "Documentation", status: "todo", agents: ["build"], phase: "Phase 2", priority: "medium" },
  { id: "t5", title: "Old approach", status: "cancelled", agents: ["build"], phase: "Phase 2" },
  { id: "t6", title: "Tests", status: "done", agents: ["Itri"], phase: "Phase 2" },
]

const PLAN: DevelopmentPlan = {
  version: 1,
  title: "Client portal redesign",
  summary: "Modernize the client portal in three steps.",
  tasks: TASKS,
  createdAt: 1000,
  updatedAt: Date.UTC(2026, 11, 30, 9, 30, 0),
  updatedBy: "build",
}

const PROJECT = { id: "p1", name: "portal", directory: "C:/projects/portal" }
const SNAPSHOT = snapshotFromPlan(PLAN, PROJECT, Date.UTC(2026, 11, 30, 10, 0, 0))

describe("plan formatting helpers", () => {
  test("status labels and markers", () => {
    expect(statusLabel("todo")).toBe("To do")
    expect(statusLabel("in_progress")).toBe("In progress")
    expect(statusLabel("blocked")).toBe("Blocked")
    expect(statusLabel("done")).toBe("Done")
    expect(statusLabel("cancelled")).toBe("Cancelled")
    expect(statusMarker("done")).toBe("✓")
    expect(statusMarker("in_progress")).toBe("◐")
    expect(priorityLabel("high")).toBe("high")
    expect(priorityLabel(undefined)).toBeUndefined()
  })

  test("progressBar and formatPercent clamp values", () => {
    expect(progressBar(0.4, 10)).toBe("████░░░░░░")
    expect(progressBar(0, 5)).toBe("░░░░░")
    expect(progressBar(1, 5)).toBe("█████")
    expect(progressBar(2, 5)).toBe("█████")
    expect(progressBar(-1, 5)).toBe("░░░░░")
    expect(formatPercent(0.4)).toBe("40%")
    expect(formatPercent(0.404)).toBe("40%")
    expect(formatPercent(1)).toBe("100%")
    expect(formatPercent(Number.NaN)).toBe("0%")
  })

  test("truncate and agent helpers", () => {
    expect(truncate("abcdefghij", 6)).toBe("abcde…")
    expect(truncate("abc", 6)).toBe("abc")
    expect(agentBadges(["build", "Itri"])).toBe("@build @Itri")
    expect(agentBadges([])).toBe("unassigned")
    expect(agentBadges(["build", "Itri", "Benna"], 12)).toBe("@build @Itri…")
    expect(taskAgentsShort(["build", "Itri"], 20)).toBe("@build @Itri")
    expect(agentSummaryText({ name: "build", total: 3, active: 2, done: 1 })).toBe("3 task(s) · 2 active · 1 done")
    expect(agentSummaryText({ name: "Tafat", total: 1, active: 0, done: 0, cancelled: 1 })).toBe("1 task(s) · 1 cancelled")
    expect(agentSummaryText({ name: "Itri", total: 2, active: 0, done: 2, cancelled: 0 })).toBe("2 task(s) · 2 done")
  })

  test("relative time", () => {
    const now = 1_000_000
    expect(formatRelativeTime(now - 1000, now)).toBe("just now")
    expect(formatRelativeTime(now - 30_000, now)).toBe("30s ago")
    expect(formatRelativeTime(now - 120_000, now)).toBe("2 min ago")
    expect(formatRelativeTime(now - 7_200_000, now)).toBe("2h ago")
    expect(formatRelativeTime(null, now)).toBe("never")
  })
})

describe("buildPlanText", () => {
  test("renders the full plan, agents, statuses and notes", () => {
    const text = buildPlanText(SNAPSHOT)
    expect(text).toContain("## Development plan — Client portal redesign")
    expect(text).toContain("_Modernize the client portal in three steps._")
    expect(text).toContain("**Progress: 40% (2/5 done)**")
    expect(text).toContain("In progress 1 · To do 1 · Blocked 1")
    expect(text).toContain("Cancelled 1")
    expect(text).toContain("### Phase 1 — 1/2 done")
    expect(text).toContain("### Phase 2 — 1/3 done")
    expect(text).toContain("- [x] **Project foundation** — `@build`")
    expect(text).toContain("  Typecheck green")
    expect(text).toContain("- [~] **TUI panel** — `@build` `@Itri` (priority high)")
    expect(text).toContain("- [!] **Deployment** — `@Benna`")
    expect(text).toContain("- [ ] **Documentation** — `@build` (priority medium)")
    expect(text).toContain("- [-] **Old approach**")
    expect(text).toContain("**Involved agents:** @build, @Itri, @Benna")
    expect(text).toContain("by @build")
    expect(text).toContain("project portal")
  })

  test("can hide done/cancelled tasks and cap long phases", () => {
    const hidden = buildPlanText(SNAPSHOT, { showDone: false })
    expect(hidden).not.toContain("Project foundation")
    expect(hidden).not.toContain("Old approach")
    expect(hidden).not.toContain("Tests")
    expect(hidden).toContain("TUI panel")
    expect(hidden).toContain("_3 done/cancelled task(s) hidden._")
    expect(hidden).toContain("### Phase 2 — 1/3 done")
    expect(hidden).toContain("Deployment")
    expect(hidden).toContain("Documentation")

    const limited = buildPlanText(SNAPSHOT, { maxPerPhase: 1 })
    expect(limited).toContain("Project foundation")
    expect(limited).not.toContain("TUI panel")
    expect(limited).toContain("… and 1 more task(s)")
    expect(limited).toContain("… and 3 more task(s)")
  })

  test("empty plans return the onboarding hint", () => {
    const empty = buildPlanText(snapshotFromPlan(null, PROJECT))
    expect(empty).toContain("## Development plan")
    expect(empty).toContain(EMPTY_PLAN_HINT)
    expect(empty).toContain("plan_update")
  })
})

describe("buildPlanUpdateSummary", () => {
  test("summarises stats and agents", () => {
    const summary = buildPlanUpdateSummary(SNAPSHOT)
    expect(summary).toContain('Development plan "Client portal redesign" updated: 6 task(s)')
    expect(summary).toContain("2 done, 1 in progress, 1 to do, 1 blocked, 1 cancelled")
    expect(summary).toContain("agents: @build, @Itri, @Benna")
    expect(buildPlanUpdateSummary(snapshotFromPlan(null, PROJECT))).toBe("Development plan cleared.")
  })
})
