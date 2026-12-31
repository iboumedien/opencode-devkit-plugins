import { describe, expect, test } from "bun:test"
import ServerPlugin from "../src/index.ts"

const PROMO_PAYLOAD = {
  data: {
    models: [
      {
        slug: "vendor/input-cheap",
        name: "Input Cheap",
        permaslug: "vendor/input-cheap",
        context_length: 128_000,
        endpoint: {
          pricing: { prompt: 0.01 / 1_000_000, completion: 1 / 1_000_000, discount: 0.5 },
        },
      },
      {
        slug: "vendor/output-cheap",
        name: "Output Cheap",
        permaslug: "vendor/output-cheap",
        context_length: 128_000,
        endpoint: {
          pricing: { prompt: 0.18 / 1_000_000, completion: 0.12 / 1_000_000, discount: 0.4 },
        },
      },
    ],
    analytics: {
      "vendor/input-cheap": { count: 500 },
      "vendor/output-cheap": { count: 100 },
    },
  },
}

function rawModel(modelID: string, input: number, output: number) {
  return {
    id: modelID,
    modelID,
    providerID: "openrouter",
    name: modelID,
    enabled: true,
    status: "active",
    type: "chat",
    capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
    limit: { context: 128_000, output: 16_000 },
    cost: [{ input, output }],
    variants: [],
    time: { released: 0 },
  }
}

const MODELS = [
  rawModel("vendor/input-cheap", 0.02, 2),
  rawModel("vendor/output-cheap", 0.3, 0.2),
  rawModel("vendor/nonpromo", 0.001, 0.001),
]

interface Harness {
  ctx: Record<string, any>
  rpc: Record<string, (input?: any) => Promise<any>>
  tools: Map<string, any>
  hooks: Record<string, (input: any) => any>
  switched: any[]
  emitCount: () => number
}

function createHarness(
  options: Record<string, unknown> = { promos: true, backfill: false, analytics: false },
  config: { history?: unknown[] } = {},
): Harness {
  const rpc: Record<string, (input?: any) => Promise<any>> = {}
  const tools = new Map<string, any>()
  const hooks: Record<string, (input: any) => any> = {}
  const switched: any[] = []
  let emits = 0

  const ctx: Record<string, any> = {
    options,
    provider: { list: async () => [] },
    model: { list: async () => ({ data: MODELS }) },
    rpc: {
      register: async (_definition: unknown, handlers: Record<string, (input?: any) => Promise<any>>) => {
        Object.assign(rpc, handlers)
        return {
          dispose: async () => {},
          events: {
            emit: async () => {
              emits += 1
            },
          },
        }
      },
    },
    tool: {
      transform: async (callback: (editor: any) => void) => {
        callback({
          add: (tool: any) => tools.set(tool.name, tool),
          list: () => [...tools.values()],
          get: (id: string) => tools.get(id),
        })
        return { dispose: async () => {} }
      },
    },
    session: {
      hook: async (name: string, handler: (input: any) => any) => {
        hooks[name] = handler
        return { dispose: async () => {} }
      },
      context: async () => config.history ?? [],
      switchModel: async (input: any) => {
        switched.push(input)
      },
    },
    event: {
      subscribe: (subscribeOptions: { signal?: AbortSignal }) => ({
        async *[Symbol.asyncIterator]() {
          await new Promise<void>((resolve) => {
            if (subscribeOptions?.signal?.aborted) return resolve()
            subscribeOptions?.signal?.addEventListener("abort", () => resolve(), { once: true })
          })
        },
      }),
    },
    storage: {
      scan: async () => ({ entries: [], next: undefined }),
      get: async () => undefined,
      set: async () => {},
    },
  }

  return { ctx, rpc, tools, hooks, switched, emitCount: () => emits }
}

const toolContext = (sessionID = "ses_tool") => ({
  sessionID,
  signal: new AbortController().signal,
})

async function withPromoFetch<T>(run: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(PROMO_PAYLOAD), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = originalFetch
  }
}

describe("server plugin orchestrator wiring", () => {
  test("routes OpenRouter requests per task using the cheapest promo model and keeps the session model intact", async () => {
    await withPromoFetch(async () => {
      const harness = createHarness({
        promos: true,
        backfill: false,
        analytics: false,
        providers: ["openrouter", "nvidia"],
      })
      const cleanup = await ServerPlugin.setup(harness.ctx as any)
      try {
        const initial = await harness.rpc.snapshot({ refresh: false })
        expect(initial.snapshot.orchestrator).toMatchObject({
          enabled: true,
          mode: "promo",
          providerID: "openrouter",
          applyTo: ["primary", "compaction", "title", "generate"],
        })
        const routeIDs = Object.fromEntries(
          initial.snapshot.orchestrator.routes.map((route: any) => [route.task, route.modelID]),
        )
        expect(routeIDs.quick).toBe("vendor/input-cheap")
        expect(routeIDs.code).toBe("vendor/output-cheap")
        expect(routeIDs.summarization).toBe("vendor/input-cheap")
        expect(Object.keys(routeIDs).sort()).toEqual([
          "code",
          "quick",
          "reasoning",
          "summarization",
          "translation",
          "vision",
          "writing",
        ])
        expect(harness.hooks.prompt).toBeFunction()
        expect(harness.hooks["experimental.model.resolve"]).toBeFunction()

        // Quick prompt -> cheapest input-heavy promo model.
        harness.hooks.prompt({
          sessionID: "ses_1",
          messageID: "msg_1",
          prompt: { text: "Bonjour, peux-tu m'aider ?", files: [] },
        })
        const quickInput = { id: "acme/expensive", providerID: "openrouter", variant: "high" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "primary",
          model: quickInput,
        })
        expect(quickInput.id).toBe("vendor/input-cheap")
        expect(quickInput.providerID).toBe("openrouter")
        expect((quickInput as { variant?: string }).variant).toBeUndefined()

        // Code prompt -> output-heavy task picks the other promo model.
        harness.hooks.prompt({
          sessionID: "ses_1",
          messageID: "msg_2",
          prompt: { text: "Corrige ce bug TypeScript dans la fonction de paiement", files: [] },
        })
        const codeInput = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "primary",
          model: codeInput,
        })
        expect(codeInput.id).toBe("vendor/output-cheap")

        // No new prompt: the next primary request of the same turn keeps the session task.
        const followUp = { id: "vendor/output-cheap", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "primary",
          model: followUp,
        })
        expect(followUp.id).toBe("vendor/output-cheap")
        const afterFollowUp = await harness.rpc.snapshot({ refresh: false })
        expect(afterFollowUp.snapshot.orchestrator.lastDecision).toMatchObject({
          kind: "primary",
          task: "code",
          source: "session",
          changed: false,
          fromModelID: "vendor/output-cheap",
          toModelID: "vendor/output-cheap",
          modelName: "Output Cheap",
        })
        expect(afterFollowUp.snapshot.orchestrator.lastDecision.reason).toContain("déjà sélectionné")

        // Auxiliary title request -> quick/title budget, no prompt consumed.
        const titleInput = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "title",
          model: titleInput,
        })
        expect(titleInput.id).toBe("vendor/input-cheap")
        const afterTitle = await harness.rpc.snapshot({ refresh: false })
        expect(afterTitle.snapshot.orchestrator.lastDecision).toMatchObject({
          kind: "title",
          task: "quick",
          source: "kind",
          changed: true,
        })

        // Other providers are never touched.
        const foreign = { id: "claude-sonnet", providerID: "anthropic" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "primary",
          model: foreign,
        })
        expect(foreign.id).toBe("claude-sonnet")

        // Even a provider explicitly added to `providers` for usage tracking is not rerouted.
        const trackedForeign = { id: "nvidia/llama", providerID: "nvidia" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_1",
          agent: "build",
          kind: "primary",
          model: trackedForeign,
        })
        expect(trackedForeign.id).toBe("nvidia/llama")
        expect(harness.emitCount()).toBeGreaterThan(0)
      } finally {
        await cleanup?.()
      }
    })
  })

  test("configureOrchestrator switches to eco mode, disables routing and re-enables promo mode", async () => {
    await withPromoFetch(async () => {
      const harness = createHarness()
      const cleanup = await ServerPlugin.setup(harness.ctx as any)
      try {
        await harness.rpc.snapshot({ refresh: false })

        const eco = await harness.rpc.configureOrchestrator({ mode: "eco" })
        expect(eco.snapshot.orchestrator.mode).toBe("eco")
        const quickRoute = eco.snapshot.orchestrator.routes.find((route: any) => route.task === "quick")
        expect(quickRoute.modelID).toBe("vendor/nonpromo")

        harness.hooks.prompt({ sessionID: "ses_eco", messageID: "m1", prompt: { text: "Bonjour" } })
        const ecoInput = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_eco",
          agent: "build",
          kind: "primary",
          model: ecoInput,
        })
        expect(ecoInput.id).toBe("vendor/nonpromo")

        const disabled = await harness.rpc.configureOrchestrator({ enabled: false })
        expect(disabled.snapshot.orchestrator.enabled).toBe(false)
        harness.hooks.prompt({ sessionID: "ses_eco", messageID: "m2", prompt: { text: "Corrige ce bug TypeScript" } })
        const untouched = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_eco",
          agent: "build",
          kind: "primary",
          model: untouched,
        })
        expect(untouched.id).toBe("acme/expensive")

        const enabled = await harness.rpc.configureOrchestrator({ enabled: true, mode: "promo" })
        expect(enabled.snapshot.orchestrator).toMatchObject({ enabled: true, mode: "promo" })
        // The prompt queued while disabled is still pending and now routes to the code promo model.
        const codeInput = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_eco",
          agent: "build",
          kind: "primary",
          model: codeInput,
        })
        expect(codeInput.id).toBe("vendor/output-cheap")
      } finally {
        await cleanup?.()
      }
    })
  })

  test("recovers the last user prompt from session history after a hot reload", async () => {
    await withPromoFetch(async () => {
      const harness = createHarness(undefined, {
        history: [
          { id: "u1", type: "user", text: "Traduis ce texte en anglais", time: { created: 1 } },
          { id: "a1", type: "assistant", time: { created: 2 } },
        ],
      })
      const cleanup = await ServerPlugin.setup(harness.ctx as any)
      try {
        await harness.rpc.snapshot({ refresh: false })
        const input = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_history",
          agent: "build",
          kind: "primary",
          model: input,
        })
        expect(input.id).toBe("vendor/output-cheap")
        const snapshot = await harness.rpc.snapshot({ refresh: false })
        expect(snapshot.snapshot.orchestrator.lastDecision).toMatchObject({
          task: "translation",
          source: "history",
          changed: true,
          toModelID: "vendor/output-cheap",
        })
      } finally {
        await cleanup?.()
      }
    })
  })

  test("orchestrator: false keeps the selected model untouched", async () => {
    await withPromoFetch(async () => {
      const harness = createHarness({ promos: true, backfill: false, analytics: false, orchestrator: false })
      const cleanup = await ServerPlugin.setup(harness.ctx as any)
      try {
        const initial = await harness.rpc.snapshot({ refresh: false })
        expect(initial.snapshot.orchestrator.enabled).toBe(false)
        harness.hooks.prompt({ sessionID: "ses_off", messageID: "m1", prompt: { text: "Corrige ce bug TypeScript" } })
        const input = { id: "acme/expensive", providerID: "openrouter" }
        await harness.hooks["experimental.model.resolve"]({
          sessionID: "ses_off",
          agent: "build",
          kind: "primary",
          model: input,
        })
        expect(input.id).toBe("acme/expensive")
      } finally {
        await cleanup?.()
      }
    })
  })

  test("openrouter_orchestrator tool reports routes, recommends by prompt and applies a task route to the session", async () => {
    await withPromoFetch(async () => {
      const harness = createHarness()
      const cleanup = await ServerPlugin.setup(harness.ctx as any)
      try {
        await harness.rpc.snapshot({ refresh: false })
        expect([...harness.tools.keys()].sort()).toEqual([
          "openrouter_balance",
          "openrouter_orchestrator",
          "openrouter_promos",
          "openrouter_usage",
        ])
        const tool = harness.tools.get("openrouter_orchestrator")

        const table = await tool.execute({}, toolContext())
        expect(table.content).toContain("## Orchestrateur de modèles OpenRouter")
        expect(table.content).toContain("`vendor/output-cheap`")
        expect(table.metadata.orchestrator.routes).toHaveLength(7)

        const recommendation = await tool.execute({ prompt: "Résume ce long document" }, toolContext())
        expect(recommendation.metadata).toMatchObject({
          task: "summarization",
          mode: "promo",
          applied: false,
        })
        expect(recommendation.metadata.selected.modelID).toBe("vendor/input-cheap")
        expect(recommendation.content).toContain("**Modèle choisi** : `vendor/input-cheap`")
        expect(harness.switched).toHaveLength(0)

        const ecoPreview = await tool.execute({ prompt: "Bonjour", mode: "eco" }, toolContext())
        expect(ecoPreview.metadata.selected.modelID).toBe("vendor/nonpromo")
        expect(ecoPreview.metadata.mode).toBe("eco")

        const applied = await tool.execute({ task: "code", apply: true }, toolContext("ses_tool"))
        expect(applied.metadata).toMatchObject({ task: "code", applied: true })
        expect(applied.metadata.selected.modelID).toBe("vendor/output-cheap")
        expect(applied.content).toContain("**Appliqué à la session** : oui")
        expect(harness.switched).toEqual([
          {
            sessionID: "ses_tool",
            model: { id: "vendor/output-cheap", providerID: "openrouter" },
          },
        ])
      } finally {
        await cleanup?.()
      }
    })
  })
})
