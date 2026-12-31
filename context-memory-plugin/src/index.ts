import { Plugin } from "@opencode/plugin"

/**
 * Server part of the Context & Memory plugin.
 *
 * The plugin is read-only: the TUI part reads the context usage, persistent
 * instruction entries and per-model usage counters directly from the OpenCode
 * client, so the server side only declares the plugin id and keeps the package
 * loadable through opencode.json(c) `plugins`.
 */
export default Plugin.define({
  id: "context-memory.board",
  setup() {
    return async () => {}
  },
})
