# opencode-devkit-plugins

A collection of **OpenCode V2** plugins for the terminal (TUI) and agents: OpenRouter credit & model routing, a living development plan board, and context/memory tracking with per-model counters.

Each plugin is a self-contained local package (a `@opencode/plugin` server part + a `@opencode/plugin/tui` TUI part) that you declare in the `plugins` array of `opencode.json(c)`.

| Plugin | Folder | Command | What it brings |
| --- | --- | --- | --- |
| **OpenRouter — credit & usage** | [`openrouter-plugin/`](openrouter-plugin/) | `/openrouter` | Remaining/spent credit, local and account usage per model, promotions, promo/eco model orchestrator |
| **Development plan** | [`plan-board-plugin/`](plan-board-plugin/) | `/plan` | Living per-project plan: phases, tasks, statuses, priorities, notes and responsible agents (`plan_update`, `plan_get`) |
| **Context & memory** | [`context-memory-plugin/`](context-memory-plugin/) | `/context` | Context gauge, compaction threshold, cache, memory/instructions footprint, breakdown by category and per-model counters |

## Screenshots

### OpenRouter — credit & usage (`/openrouter`)

![OpenRouter panel](screenshots/openrouter-dashboard.png)

### Development plan (`/plan`)

![Development plan panel](screenshots/plan-board-dashboard.png)

### Context & memory (`/context`)

![Context & memory panel](screenshots/context-memory-dashboard.png)

## Installation

Add the plugin folders to `plugins` in your `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/path/to/opencode-devkit-plugins/openrouter-plugin",
    "C:/path/to/opencode-devkit-plugins/plan-board-plugin",
    "C:/path/to/opencode-devkit-plugins/context-memory-plugin"
  ]
}
```

Configuration reloads live, without restarting OpenCode.

## Development

Each plugin has its own dependencies and scripts:

```bash
cd openrouter-plugin && bun install && bun test && bun run typecheck
cd plan-board-plugin && bun install && bun test && bun run typecheck
cd context-memory-plugin && bun install && bun test && bun run typecheck
```

TUI previews render with `test/ui-preview.tsx` in each plugin, for example:

```bash
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 112 58
```

## License

MIT — see `LICENSE` in each plugin.
