import { Rpc } from "@opencode/plugin/rpc"

const snapshotSchema = {
  type: "object",
  properties: {
    // The full Snapshot is validated by the shared TypeScript types in types.ts.
    snapshot: { type: "object", additionalProperties: true },
  },
  required: ["snapshot"],
  additionalProperties: false,
} as const

/**
 * RPC contract between the server part (data + OpenRouter calls) and the TUI part.
 * Import it from "opencode-openrouter-credits/rpc" to call the plugin from another client.
 */
export const OpenRouterCreditsRpc = Rpc.define({
  id: "openrouter-credits",
  methods: {
    snapshot: {
      input: {
        type: "object",
        properties: {
          refresh: { type: "boolean" },
        },
        additionalProperties: false,
      },
      output: snapshotSchema,
    },
    configureOrchestrator: {
      input: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          mode: { type: "string", enum: ["promo", "eco"] },
        },
        additionalProperties: false,
      },
      output: snapshotSchema,
    },
  },
  events: {
    updated: {
      schema: snapshotSchema,
    },
  },
})
