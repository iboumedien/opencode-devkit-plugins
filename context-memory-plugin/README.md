# opencode-context-memory

OpenCode V2 plugin that shows **context status**, **memory / persistent instructions** and a **per-model counter** live in the TUI.

- **`/context` panel**: context gauge (used / limit, compaction threshold, reserve, cache, media), prompt memory footprint (system prompt, tools, skills, MCP, AGENTS.md), persistent instruction entries, detailed context breakdown by category (read files, Code Mode, shell, reasoning, conversation…) and per-model counters.
- **Sidebar**: compact card with the gauge, memory, cache, compaction status and top model.
- **Prompt footer**: `CTX 13% · MEM 38.4k`, colored according to context usage.
- **Per-model counters**: steps, tokens (input, output, reasoning, cache), cost and relative share, sortable by steps, tokens or cost.
- **Live updates**: refreshed on session events (`session.usage.updated`, `session.step.ended`, compaction, model change, instructions…) with a fallback refresh every 20 s.

## Panel preview

![Context & memory panel — context, memory, breakdown and per-model counters](../screenshots/context-memory-dashboard.png)

```text
  ◆ Context & memory · Customer portal redesign                            refreshed just now

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Context                                              source measured · 18 step(s)       │
  │ ████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ 13%                                                  │
  │ 136k / 1M tokens                                                                        │
  │ Auto-compaction at 891k (15% of threshold) · reserve 157k                               │
  │ Model: openrouter/deepseek/deepseek-v4.1-flash-1214                                     │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Memory & instructions                                        38.4k (28% of context)     │
  │ Code Mode              █████████░░░░░░░    22.4k          58%                           │
  │ Skills                 ████░░░░░░░░░░░░     9.2k          24%                           │
  │ Tool catalog           ███░░░░░░░░░░░░░     6.1k          16%                           │
  │ Base prompt            ░░░░░░░░░░░░░░░░      596           2%                           │
  │ MCP                    ░░░░░░░░░░░░░░░░      139          <1%                           │
  │ Persistent instructions: 2 entry(ies)                                                   │
  │ project/conventions Always run bun test before shipping.                                │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────────────────────────────────────────┐
  │ Per-model counters                                          sort: steps · 3 model(s)    │
  │ 71 session(s) · 2830 steps · 247 prompts · 410M tokens · $17.61                        │
  │ openai/gpt-6.3-astra                                       914 steps     119M      $0   │
  │ █████████░░░░░░░░░ input 2.1M · output 495k · reasoning 32.1k · cache 116M              │
  │ openrouter/deepseek/deepseek-v4.1-flash-1214               730 steps     167M   $0.81   │
  │ ███████░░░░░░░░░░░ input 3.7M · output 337k · reasoning 366k · cache 163M               │
  └──────────────────────────────────────────────────────────────────────────────────────────┘

  [r] refresh · [f] fullscreen · [s] model sort: steps · [c] show details · Esc close
```

## Installation

Local OpenCode V2 plugin (`2.7+`). Add its folder to `plugins` in `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/path/to/openrouter-plugin",
    "C:/path/to/plan-board-plugin",
    "C:/path/to/context-memory-plugin"
  ]
}
```

Configuration is reloaded hot, without restarting. The plugin is read-only: the server part only declares the plugin id, and the TUI part queries the OpenCode API directly through `context.client`.

## Usage

### TUI commands

- **`/context`** (aliases `/contexte`, `/ctx`, `/memory`, `/memoire`): opens the "Context & memory" panel in the current session. On the home screen, shows the context summary (if a session is active) and the per-model counters in a dialog.
- **Palette**: "Context & memory: open" and "Context & memory: refresh".

### Panel keys

- `r` refresh (context + instructions + model counters),
- `f` fullscreen,
- `s` cycle the per-model counters sort mode (`steps` → `tokens` → `cost`),
- `c` show / hide details (top items per category, system prompt and tools details, all instruction entries, all active models),
- `Esc` close the panel.

### What each part measures

- **Context**: `estimatedTotal` (or `measured`) against `window.limit`, automatic compaction threshold (`compactionTrigger`), reserve, last call (output / reasoning), session compaction state.
- **Cache & session**: input and cache tokens (read / written) for the last call and for the whole session, cache misses, media, session cost and cumulative tokens.
- **Memory & instructions**: footprint of the persistent prompt categories (`baseline`, `codemode`, `cm_catalog`, `mcp`, `skills`, `agents`, `agents_global`, `agents_local`, `notices`) plus session instruction entries provided through the API (`experimental.session.instructions.entry.list`). `AGENTS.md` files and configured instructions appear in those categories.
- **Context breakdown**: all `contextUsage.buckets` categories (read files, Code Mode, shell, reasoning, conversation, etc.) with their share of the context; `[c]` shows the largest items in each category.
- **Per-model counters**: `experimental.session.stats` aggregated across all sessions: step count, tokens (input, output, reasoning, cache read/write), cost and relative share of each active model.

## Development

```bash
bun install
bun test
bun run typecheck
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 112 58
```
