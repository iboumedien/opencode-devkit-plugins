import { createHash } from "node:crypto"
import { Plugin } from "@opencode/plugin"
import { DevPlanRpc } from "./rpc.ts"
import { buildPlanText, buildPlanUpdateSummary } from "./format.ts"
import {
  DEFAULT_PLAN_TITLE,
  createSerialQueue,
  normalizePlanInput,
  parseStoredPlan,
  projectNameFromDirectory,
  snapshotFromPlan,
} from "./plan.ts"
import type { DevelopmentPlan, PlanSnapshot, PlanUpdateInput, ProjectRef } from "./types.ts"

type ServerContext = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]

const LOG_PREFIX = "[dev-plan.board]"

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function projectRefFromLocation(ctx: ServerContext): ProjectRef {
  const directory = ctx.location.directory
  const id = ctx.location.project?.id
  return {
    ...(id ? { id } : {}),
    name: projectNameFromDirectory(directory),
    directory,
  }
}

function storageKeyFor(project: ProjectRef): string {
  if (project.id) return `plan/project/${project.id}`
  // Fallback when the location has no project id: hash the normalised directory so that
  // distinct paths (C:\work\app vs C:\work_app) never collide and Windows case variants match.
  const normalized = project.directory.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "")
  const canonical = /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith("//") ? normalized.toLowerCase() : normalized
  const digest = createHash("sha256").update(canonical).digest("hex").slice(0, 32)
  return `plan/dir/${digest}`
}

const TASK_STATUSES = ["todo", "in_progress", "blocked", "done", "cancelled"] as const

export default Plugin.define({
  id: "dev-plan.board",
  async setup(ctx) {
    const project = projectRefFromLocation(ctx)
    const storageKey = storageKeyFor(project)
    type StoredJson = Parameters<ServerContext["storage"]["set"]>[1]

    let plan: DevelopmentPlan | null = null
    try {
      plan = parseStoredPlan(await ctx.storage.get(storageKey)) ?? null
    } catch (error) {
      console.warn(`${LOG_PREFIX} failed to load the plan: ${errorText(error)}`)
    }

    let rpcRegistration: Awaited<ReturnType<typeof ctx.rpc.register<typeof DevPlanRpc>>> | undefined
    // plan_update calls are applied and persisted strictly one after another.
    const enqueueUpdate = createSerialQueue()

    function currentSnapshot(): PlanSnapshot {
      // RPC schemas reject explicit undefined values; a JSON round-trip keeps only valid JSON.
      return JSON.parse(JSON.stringify(snapshotFromPlan(plan, project, Date.now()))) as PlanSnapshot
    }

    function emitUpdated(): void {
      if (!rpcRegistration) return
      void rpcRegistration.events.emit("updated", { snapshot: currentSnapshot() as unknown as Record<string, unknown> }).catch(() => {})
    }

    async function savePlan(next: DevelopmentPlan | null): Promise<boolean> {
      try {
        if (next) await ctx.storage.set(storageKey, next as unknown as StoredJson)
        else await ctx.storage.remove(storageKey)
        return true
      } catch (error) {
        console.warn(`${LOG_PREFIX} failed to save the plan: ${errorText(error)}`)
        return false
      }
    }

    rpcRegistration = await ctx.rpc.register(DevPlanRpc, {
      snapshot: async () => {
        return { snapshot: currentSnapshot() as unknown as Record<string, unknown> }
      },
    })

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "plan",
        description: "Development plan board: tasks, statuses and responsible agents.",
      })

      editor.add({
        name: "update",
        description:
          "Create or replace the development plan shown live in the OpenCode 'Development plan' panel (TUI sidebar + /plan). Send the FULL task list on every call; it replaces the previous plan (an empty list clears it). For each task give a title, a status (todo, in_progress, blocked, done, cancelled), optional notes, phase and priority, and the responsible agent(s) via `agents` (or `agent`). If no agent is given, the calling agent is used. Use it proactively for any multi-step development task, and update statuses as work progresses.",
        input: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "Plan title (defaults to the existing title or 'Development plan').",
            },
            summary: {
              type: "string",
              description: "Short objective or context shown under the title. Send an empty string to remove it.",
            },
            tasks: {
              type: "array",
              description: "Full ordered task list. An empty array clears the plan.",
              items: {
                type: "object",
                properties: {
                  id: { type: "string", description: "Optional stable identifier; generated when omitted." },
                  title: { type: "string", description: "Short task description." },
                  status: {
                    type: "string",
                    enum: TASK_STATUSES,
                    description: "todo = not started, in_progress = being worked on, blocked = waiting on something, done = finished, cancelled = dropped.",
                  },
                  agents: {
                    type: "array",
                    items: { type: "string" },
                    description: "Responsible agent(s), for example ['build'] or ['Benna', 'Itri'].",
                  },
                  agent: { type: "string", description: "Single responsible agent (shorthand for agents)." },
                  notes: { type: "string", description: "Optional details, blocker or next step." },
                  phase: { type: "string", description: "Optional group heading (e.g. 'Phase 1', 'Shipped', 'Backlog')." },
                  priority: { type: "string", enum: ["low", "medium", "high"], description: "Optional priority." },
                },
                required: ["title"],
                additionalProperties: false,
              },
            },
          },
          required: ["tasks"],
          additionalProperties: false,
        },
        options: { namespace: "plan", codemode: true },
        execute: async (raw, context) => {
          const input = (raw ?? {}) as PlanUpdateInput
          if (!Array.isArray(input.tasks)) {
            return {
              content: "Plan not updated: the `tasks` field must be an array.",
              metadata: { ok: false, error: "tasks must be an array" },
            }
          }
          const rawTasks: unknown[] = input.tasks
          const callerAgent = typeof context.agent === "string" && context.agent.trim() ? context.agent.trim() : undefined

          return await enqueueUpdate(async () => {
            if (rawTasks.length === 0) {
              plan = null
              const persisted = await savePlan(null)
              const snapshot = currentSnapshot()
              emitUpdated()
              return {
                content: persisted
                  ? "Development plan cleared."
                  : "Development plan cleared from memory, but storage could not be updated.",
                metadata: { ok: true, cleared: true, persisted, snapshot },
              }
            }

            const result = normalizePlanInput({ ...input, tasks: rawTasks }, {
              defaultAgent: callerAgent,
              existing: plan,
              project,
              now: Date.now(),
            })
            if (!result.ok) {
              return {
                content: `Plan not updated: ${result.error}`,
                metadata: { ok: false, errors: result.errors },
              }
            }

            if (callerAgent) result.plan.updatedBy = callerAgent
            const nextPlan = result.plan
            const persisted = await savePlan(nextPlan)
            plan = nextPlan
            const snapshot = currentSnapshot()
            emitUpdated()
            const warning = persisted
              ? ""
              : "\n\n⚠️ The plan could not be saved to plugin storage; it remains active until the next reload."
            return {
              content: `${buildPlanUpdateSummary(snapshot)}${warning}\n\n${buildPlanText(snapshot, { maxPerPhase: 8 })}`,
              metadata: {
                ok: true,
                persisted,
                title: nextPlan.title || DEFAULT_PLAN_TITLE,
                stats: snapshot.stats,
                agents: snapshot.agents,
                snapshot,
              },
            }
          })
        },
      })

      editor.add({
        name: "get",
        description:
          "Read the current development plan for this project: title, summary, tasks with their statuses and responsible agents, progress and agent workload. Use it before updating the plan so you don't drop existing tasks.",
        input: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
        options: { namespace: "plan", codemode: true },
        execute: async () => {
          const snapshot = currentSnapshot()
          return {
            content: buildPlanText(snapshot),
            metadata: {
              hasPlan: snapshot.hasPlan,
              plan: snapshot.plan,
              stats: snapshot.stats,
              agents: snapshot.agents,
              project: snapshot.project,
            },
          }
        },
      })
    })

    return async () => {
      // Let an in-flight update finish its storage write and event before unregistering the RPC.
      await enqueueUpdate(async () => undefined).catch(() => {})
      try {
        await rpcRegistration?.dispose()
      } catch {
        // The registration is also disposed by the plugin lifecycle.
      }
    }
  },
})
