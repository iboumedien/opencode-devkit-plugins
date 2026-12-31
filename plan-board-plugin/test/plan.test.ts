import { describe, expect, test } from "bun:test"
import {
  DEFAULT_PLAN_TITLE,
  activeTasks,
  computeStats,
  createSerialQueue,
  groupByPhase,
  normalizeAgents,
  normalizePlanInput,
  normalizePriority,
  normalizeStatus,
  normalizeTask,
  parseStoredPlan,
  snapshotFromPlan,
  summarizeAgents,
} from "../src/plan.ts"
import type { DevelopmentPlan, PlanTask, ProjectRef } from "../src/types.ts"

function task(overrides: Partial<PlanTask> & { title: string }): PlanTask {
  return {
    id: overrides.id ?? overrides.title.toLowerCase().replace(/\s+/g, "-"),
    status: "todo",
    agents: ["build"],
    ...overrides,
  }
}

describe("plan normalisation", () => {
  test("normalizeStatus accepts English and French aliases", () => {
    expect(normalizeStatus("pending")).toBe("todo")
    expect(normalizeStatus("À faire")).toBe("todo")
    expect(normalizeStatus("in-progress")).toBe("in_progress")
    expect(normalizeStatus("en cours")).toBe("in_progress")
    expect(normalizeStatus("Bloqué")).toBe("blocked")
    expect(normalizeStatus("completed")).toBe("done")
    expect(normalizeStatus("Terminé")).toBe("done")
    expect(normalizeStatus("annulé")).toBe("cancelled")
    expect(normalizeStatus("???")).toBe("todo")
    expect(normalizeStatus(undefined, "in_progress")).toBe("in_progress")
  })

  test("normalizePriority handles aliases", () => {
    expect(normalizePriority("haute")).toBe("high")
    expect(normalizePriority("P1")).toBe("high")
    expect(normalizePriority("medium")).toBe("medium")
    expect(normalizePriority("basse")).toBe("low")
    expect(normalizePriority("whatever")).toBeUndefined()
  })

  test("normalizeAgents supports lists, comma strings, @ prefixes and the calling-agent fallback", () => {
    expect(normalizeAgents(["build", "Itri"], undefined, "build")).toEqual(["build", "Itri"])
    expect(normalizeAgents("@build, @Benna, build", undefined, "x")).toEqual(["build", "Benna"])
    expect(normalizeAgents(undefined, "Tafat", "build")).toEqual(["Tafat"])
    expect(normalizeAgents(undefined, undefined, "build")).toEqual(["build"])
    expect(normalizeAgents([], "", "build")).toEqual(["build"])
    expect(normalizeAgents("  ,  ", undefined, undefined)).toEqual([])
  })

  test("normalizeTask accepts content as title alias and fills defaults", () => {
    const normalized = normalizeTask(
      { content: "Écrire les tests", status: "en cours", agent: "Benna", description: "Couvrir les cas limites", phase: "Qualité", priority: "haute" },
      0,
      { defaultAgent: "build" },
    )
    expect(normalized).toEqual({
      id: "task-1",
      title: "Écrire les tests",
      status: "in_progress",
      agents: ["Benna"],
      notes: "Couvrir les cas limites",
      phase: "Qualité",
      priority: "high",
    })
    expect(normalizeTask({ title: "   " }, 1)).toBeUndefined()
    expect(normalizeTask("not an object", 1)).toBeUndefined()
  })

  test("normalizePlanInput preserves identity on replace and validates tasks", () => {
    const existing: DevelopmentPlan = {
      version: 1,
      title: "Plan existant",
      summary: "Résumé existant",
      tasks: [task({ title: "Ancienne tâche", status: "done" })],
      createdAt: 1000,
      updatedAt: 2000,
    }
    const project: ProjectRef = { id: "proj_1", name: "demo", directory: "C:/demo" }

    const replaced = normalizePlanInput(
      { tasks: [{ title: "Nouvelle tâche" }, { title: "Seconde", agents: ["build", "Itri"], status: "in_progress" }] },
      { defaultAgent: "build", existing, project, now: 5000 },
    )
    expect(replaced.ok).toBe(true)
    if (!replaced.ok) return
    expect(replaced.plan.title).toBe("Plan existant")
    expect(replaced.plan.summary).toBe("Résumé existant")
    expect(replaced.plan.createdAt).toBe(1000)
    expect(replaced.plan.updatedAt).toBe(5000)
    expect(replaced.plan.tasks[0]).toMatchObject({ id: "task-1", title: "Nouvelle tâche", status: "todo", agents: ["build"] })
    expect(replaced.plan.tasks[1]).toMatchObject({ title: "Seconde", status: "in_progress", agents: ["build", "Itri"] })
    expect(replaced.plan.projectID).toBe("proj_1")
    expect(replaced.plan.projectDirectory).toBe("C:/demo")

    const emptySummary = normalizePlanInput(
      { title: "Nouveau titre", summary: "", tasks: [{ title: "A", agents: ["Benna"] }] },
      { existing, now: 6000 },
    )
    expect(emptySummary.ok).toBe(true)
    if (emptySummary.ok) {
      expect(emptySummary.plan.title).toBe("Nouveau titre")
      expect(emptySummary.plan.summary).toBeUndefined()
    }

    const invalid = normalizePlanInput({ tasks: [{ title: "OK" }, { status: "done" }] }, { now: 7000 })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.errors).toHaveLength(1)
      expect(invalid.error).toContain("Tâche 2")
    }

    expect(normalizePlanInput({ tasks: "nope" }, {}).ok).toBe(false)
    expect(normalizePlanInput(null, {}).ok).toBe(false)
  })

  test("normalizePlanInput deduplicates task ids and defaults title", () => {
    const result = normalizePlanInput(
      { tasks: [{ id: "x", title: "Un" }, { id: "x", title: "Deux" }, { id: "x", title: "Trois" }] },
      { now: 100 },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.title).toBe(DEFAULT_PLAN_TITLE)
    expect(result.plan.tasks.map((t) => t.id)).toEqual(["x", "x-2", "x-3"])
    expect(result.plan.tasks.every((t) => t.agents.length === 0)).toBe(true)
  })

  test("task ids stay unique even when suffixed ids are already taken", () => {
    const result = normalizePlanInput(
      {
        tasks: [
          { id: "x", title: "Un" },
          { id: "x", title: "Deux" },
          { id: "x-2", title: "Trois" },
          { id: "x", title: "Quatre" },
        ],
      },
      { now: 100 },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.plan.tasks.map((t) => t.id)).toEqual(["x", "x-2", "x-2-2", "x-3"])

    const parsed = parseStoredPlan({
      title: "Stocké",
      tasks: [
        { id: "a", title: "Un" },
        { id: "a", title: "Deux" },
        { id: "a-2", title: "Trois" },
      ],
    })
    expect(parsed?.tasks.map((t) => t.id)).toEqual(["a", "a-2", "a-2-2"])
  })

  test("createSerialQueue runs tasks one at a time in call order and survives a failure", async () => {
    const enqueue = createSerialQueue()
    const events: string[] = []
    let releaseFirst: (() => void) | undefined
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const first = enqueue(async () => {
      events.push("first:start")
      await firstGate
      events.push("first:end")
      return 1
    })
    const failing = enqueue(async () => {
      events.push("failing")
      throw new Error("boom")
    })
    const third = enqueue(async () => {
      events.push("third")
      return 3
    })

    await Promise.resolve()
    expect(events).toEqual(["first:start"])
    releaseFirst?.()
    expect(await first).toBe(1)
    await expect(failing).rejects.toThrow("boom")
    expect(await third).toBe(3)
    expect(events).toEqual(["first:start", "first:end", "failing", "third"])
  })
})

describe("plan statistics", () => {
  const tasks: PlanTask[] = [
    task({ title: "Fini 1", status: "done", agents: ["build", "Itri"], phase: "Phase 1" }),
    task({ title: "En cours", status: "in_progress", agents: ["build"], phase: "Phase 1", priority: "high" }),
    task({ title: "Bloquée", status: "blocked", agents: ["Benna"], phase: "Phase 2" }),
    task({ title: "À faire", status: "todo", agents: ["build", "Benna"], phase: "Phase 2" }),
    task({ title: "Annulée", status: "cancelled", agents: ["Tafat"], phase: "Phase 2" }),
    task({ title: "Fini 2", status: "done", agents: ["Itri"], phase: "Phase 2" }),
  ]

  test("computeStats excludes cancelled tasks from the progress denominator", () => {
    expect(computeStats(tasks)).toEqual({
      total: 6,
      effectiveTotal: 5,
      done: 2,
      inProgress: 1,
      todo: 1,
      blocked: 1,
      cancelled: 1,
      active: 3,
      remaining: 3,
      progress: 0.4,
    })
    expect(computeStats([]).progress).toBe(0)
    expect(computeStats([task({ title: "Only cancelled", status: "cancelled" })]).progress).toBe(0)
  })

  test("summarizeAgents aggregates per-agent workload and sorts active agents first", () => {
    const agents = summarizeAgents(tasks)
    expect(agents.map((a) => a.name)).toEqual(["build", "Benna", "Itri", "Tafat"])
    expect(agents[0]).toEqual({ name: "build", total: 3, done: 1, active: 2, inProgress: 1, blocked: 0, todo: 1, cancelled: 0 })
    expect(agents[1]).toEqual({ name: "Benna", total: 2, done: 0, active: 2, inProgress: 0, blocked: 1, todo: 1, cancelled: 0 })
    expect(agents[2]).toEqual({ name: "Itri", total: 2, done: 2, active: 0, inProgress: 0, blocked: 0, todo: 0, cancelled: 0 })
    expect(agents[3]).toEqual({ name: "Tafat", total: 1, done: 0, active: 0, inProgress: 0, blocked: 0, todo: 0, cancelled: 1 })
    for (const agent of agents) expect(agent.total).toBe(agent.done + agent.active + agent.cancelled)
  })

  test("groupByPhase preserves first-seen phase order", () => {
    const groups = groupByPhase(tasks)
    expect(groups.map((g) => g.phase)).toEqual(["Phase 1", "Phase 2"])
    expect(groups[0].tasks.map((t) => t.title)).toEqual(["Fini 1", "En cours"])
    expect(groups[0].stats.done).toBe(1)
    expect(groups[1].tasks).toHaveLength(4)
  })

  test("activeTasks prioritises in_progress, blocked then todo, in original order", () => {
    expect(activeTasks(tasks, 2).map((t) => t.title)).toEqual(["En cours", "Bloquée"])
    expect(activeTasks(tasks, 5).map((t) => t.title)).toEqual(["En cours", "Bloquée", "À faire"])
    expect(activeTasks([task({ title: "Fini", status: "done" })])).toEqual([])
  })

  test("snapshotFromPlan returns stats, agents and an empty snapshot when there is no plan", () => {
    const project: ProjectRef = { id: "p", name: "demo", directory: "C:/demo" }
    const plan: DevelopmentPlan = {
      version: 1,
      title: "Mon plan",
      tasks,
      createdAt: 1,
      updatedAt: 2,
      updatedBy: "build",
    }
    const snapshot = snapshotFromPlan(plan, project, 50)
    expect(snapshot).toMatchObject({ version: 1, generatedAt: 50, hasPlan: true, plan, stats: { progress: 0.4 }, project })
    expect(snapshot.agents).toHaveLength(4)

    const empty = snapshotFromPlan(null, project, 60)
    expect(empty).toMatchObject({ hasPlan: false, plan: null, agents: [], stats: { total: 0, progress: 0 }, project })
  })

  test("parseStoredPlan validates stored JSON and drops invalid tasks", () => {
    const stored = {
      version: 1,
      title: "Stocké",
      summary: "Résumé",
      tasks: [{ title: "Tâche A", status: "done", agents: ["build"], notes: "ok" }, { title: "" }, null],
      createdAt: 10,
      updatedAt: 20,
      updatedBy: "build",
      projectID: "p",
    }
    const parsed = parseStoredPlan(stored)
    expect(parsed).toMatchObject({ title: "Stocké", summary: "Résumé", createdAt: 10, updatedAt: 20, updatedBy: "build", projectID: "p" })
    expect(parsed?.tasks).toHaveLength(1)
    expect(parsed?.tasks[0]).toMatchObject({ title: "Tâche A", status: "done", agents: ["build"], notes: "ok" })
    expect(parseStoredPlan({ title: "Vide", tasks: [] })).toBeUndefined()
    expect(parseStoredPlan("garbage")).toBeUndefined()
  })
})
