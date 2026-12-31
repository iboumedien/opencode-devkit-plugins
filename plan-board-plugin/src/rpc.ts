import { Rpc } from "@opencode/plugin/rpc"

const snapshotSchema = {
  type: "object",
  properties: {
    // The full PlanSnapshot is validated by the shared TypeScript types in types.ts.
    snapshot: { type: "object", additionalProperties: true },
  },
  required: ["snapshot"],
  additionalProperties: false,
} as const

/**
 * RPC contract between the server part (plan storage + tools) and the TUI part.
 * Import it from "opencode-plan-board/rpc" to call the plugin from another client.
 */
export const DevPlanRpc = Rpc.define({
  id: "dev-plan",
  methods: {
    snapshot: {
      input: {
        type: "object",
        properties: {},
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
