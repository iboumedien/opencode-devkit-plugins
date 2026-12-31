# opencode-plan-board

OpenCode V2 plugin that displays a **live development plan**: tasks, progress statuses and **responsible agent(s)**, in the TUI (`/plan` panel, sidebar, footer) and through tools for agents (`plan_update`, `plan_get`).

- **Server**: stores the plan per project, exposes the `plan_update` tool (create / replace) and `plan_get` (read), as well as a `dev-plan` RPC.
- **TUI**: "Development plan" panel with progress bar, phases, statuses, notes and agents; compact card in the sidebar; `PLAN x/y` in the home footer; `/plan` command.
- **Real time**: as soon as an agent calls `plan_update`, the panel and sidebar update via the `updated` RPC event, without manual refresh.

## Panel overview

![Development plan panel — phases, tasks, statuses and agents](../screenshots/plan-board-dashboard.png)

```text
  ◆ Development plan · client-portal                                       updated just now

  Client portal redesign
  Modernize the portal in three steps: foundation, admin panel, deployment.

  ┌────────────────────────────────────────────────────────────────────────────────────────────┐
  │ █████████░░░░░░░░░░░░░░░░░░░ 33%                                             2/6 done │
  │ In progress 2  To do 1  Blocked 1  Done 2  Cancelled 1                                     │
  └────────────────────────────────────────────────────────────────────────────────────────────┘

  Phase 1 — Foundation · 2/2 done
  ✓ Set up the Next.js foundation, strict TypeScript and Vitest                           @build
    Typecheck and tests green
  ✓ Model tasks and their statuses                                                        @build

  Phase 2 — Interface · 0/3 done
  ◐ Build the OpenTUI panel (progress, phases, agents)                             @build @Itri
    priority high
  ◐ Add the sidebar card and footer                                                        @Itri
  ○ Document the plan_update tool for agents                                              @Benna
    priority medium

  Phase 3 — Production · 0/1 done
  ✖ Deploy the dashboard to the VPS                                              @Benna @Amessas
    Waiting for VPS access
  – Old Figma mockup                                                                      @build

  Agents
  @Benna 2 task(s) · 2 active
  @Itri 2 task(s) · 2 active
  @build 4 task(s) · 1 active · 2 done
  @Amessas 1 task(s) · 1 active

  [r] refresh · [f] fullscreen · [c] hide done tasks · Esc close
```

Sidebar:

```text
──────────────────────────────────────────
 ◆ Development plan                  33%
 Client portal redesign
 █████░░░░░░░░░░░ 33%
 2/6 done · 2 in progress · 1 blocked

 ◐ Build the p...es, agents)  @build @Itri
 ◐ Add the side...nd footer         @Itri
 ✖ Deploy the d... the VPS       @Benna…

 /plan · r refresh
```

## Installation

The plugin is a local OpenCode V2 plugin (`2.7+`). Add its folder to `plugins` in `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/path/to/openrouter-plugin",
    "C:/path/to/plan-board-plugin"
  ]
}
```

Configuration is hot-reloaded, without a restart. Alternative: copy this folder into `.opencode/plugins/plan-board/` (or `~/.config/opencode/plugins/plan-board/`) for automatic discovery.

No option is required. The plan is stored in OpenCode's durable plugin storage, **per project** (`plan/project/<projectID>`, or `plan/dir/<folder>` if the project has no identifier). Two worktrees of the same project therefore share the same plan.

## Usage

### TUI commands

- **`/plan`** (aliases `/devplan`, `/planboard`): opens the "Development plan" panel in the current session. On the home screen, displays the summary in a dialog.
- **Palette**: "Development plan: open" and "Development plan: refresh".
- **Panel keys**:
  - `r` refresh,
  - `f` fullscreen,
  - `c` hide / show done and cancelled tasks,
  - `Esc` close the panel.
- **Sidebar**: plan title, progress bar, counters and the 3 top-priority active tasks (in progress, then blocked, then to do) with their agents.
- **Home footer**: `PLAN 2/6` (hidden when there is no plan).

### Tools for agents

The tools are exposed under the `plan` namespace (effective names `plan_update` and `plan_get`, also callable through Code Mode: `tools.plan.update` / `tools.plan.get`).

#### `plan_update`

Creates or **replaces** the project's full plan. The agent must send the complete task list on every call (like `todowrite`); an empty list clears the plan.

```jsonc
{
  "title": "Client portal redesign",
  "summary": "Modernize the portal in three steps.",
  "tasks": [
    {
      "id": "t1",
      "title": "Set up the Next.js foundation",
      "status": "done",
      "agents": ["build"],
      "phase": "Phase 1 — Foundation",
      "notes": "Typecheck and tests green"
    },
    {
      "title": "Build the OpenTUI panel",
      "status": "in_progress",
      "agents": ["build", "Itri"],
      "phase": "Phase 2 — Interface",
      "priority": "high"
    },
    {
      "title": "Deploy to the VPS",
      "status": "blocked",
      "agent": "Benna",
      "phase": "Phase 3 — Production",
      "notes": "Waiting for VPS access"
    }
  ]
}
```

Task fields:

| Field | Required | Description |
| --- | --- | --- |
| `title` | yes | Short task description (`content` accepted as an alias). |
| `status` | no | `todo` (default), `in_progress`, `blocked`, `done`, `cancelled`. French aliases (`à faire`, `en cours`, `bloqué`, `terminé`, `annulé`) and English aliases (`pending`, `completed`, …) are normalized. |
| `agents` | no | Array of responsible agents, for example `["build"]`, `["Benna", "Itri"]`. |
| `agent` | no | Shorthand for a single agent. |
| `phase` | no | Grouping displayed as a section (first-seen order preserved). |
| `notes` | no | Detail, blocker or next step (`description` accepted as an alias). |
| `priority` | no | `low`, `medium`, `high` (displayed for `medium` and `high`). |
| `id` | no | Stable identifier; generated (`task-1`, …) when omitted and made unique on duplicates (even against an already suffixed id such as `x-2`). |

Useful rules:

- If no task specifies an agent, **the calling agent is used automatically** (`context.agent`, for example `build` or `general`). A plan therefore always has at least one readable agent.
- `title` and `summary` are kept from the previous plan if not provided; `summary: ""` clears the summary.
- The plan is saved immediately and pushed to the TUI; `plan_update` returns a summary (progress, statuses, agents) followed by the plan in Markdown.
- On a validation error (missing title, `tasks` not an array…), the existing plan is not modified.

#### `plan_get`

Reads the project's current plan (Markdown + metadata: plan, statistics, agents, project). Use it before `plan_update` so you don't lose existing tasks.

### Expected agent behavior

The plugin invites agents to use `plan_update` proactively for any multi-step development task, and to update statuses as work progresses (`in_progress` when starting, `done` only after actual verification, `blocked` with a note if a blocker appears). Example request:

```text
Create the development plan for the shopping cart redesign with the steps, their status and the responsible agents.
Move the "Cart API" task to in progress, with build and Benna.
Mark the "Cart tests" task as done.
```

## Statuses and calculations

| Status | Label | Marker | Color |
| --- | --- | --- | --- |
| `todo` | To do | `○` | muted text |
| `in_progress` | In progress | `◐` | info (blue) |
| `blocked` | Blocked | `✖` | error (red) |
| `done` | Done | `✓` | success (green) |
| `cancelled` | Cancelled | `–` | very muted |

- **Progress** = `done / (total - cancelled)`: cancelled tasks count neither in the numerator nor in the denominator.
- **Active** = `todo + in_progress + blocked`.
- **Agents**: each task counts for each agent listed on it (deduplicated per task, case-insensitive). For each agent, the panel shows the number of tasks, active, done and cancelled (`total = active + done + cancelled`); sorting puts the most active agents first.
- **Phases**: grouped by the `phase` field, in the order the phases and tasks appear.

## RPC

The plugin exposes the `dev-plan` RPC:

- `snapshot`: input `{}`, output `{ "snapshot": { ... } }` (plan, stats, agents, project, `hasPlan`);
- `updated` event: `{ "snapshot": { ... } }` emitted on every plan update.

```ts
import { DevPlanRpc } from "./src/rpc.ts"

const rpc = client.rpc(DevPlanRpc)
const { snapshot } = await rpc.snapshot({}, { location: { directory: "/path/to/project" } })
const stop = rpc.events.on("updated", (event) => console.log(event.data.snapshot))
```

Over HTTP: `POST /api/rpc/dev-plan/snapshot` with `{ "input": {} }` and the usual location header (`x-opencode-directory`). The event is broadcast under `rpc.dev-plan.updated`.

The TUI filters events by location (workspace or folder) so it only applies updates for the current project.

## Limits and details

- **One plan per project**: `plan_update` replaces the current project's plan; there is no history of previous versions.
- **No synchronization with `todowrite`**: the plan board is independent from OpenCode's native `todowrite` list. An agent that only calls `todowrite` does not populate this panel; the plan board stays empty until the first `plan_update`.
- **Agents**: agent names are free-form (OpenCode agents such as `build`, `plan`, `general`, or custom names such as `Benna`, `Itri`, `Tafat`, `Amessas`). No existence validation is performed.
- **Size**: up to 300 tasks and 12 agents per task; titles 500 characters, notes 2000.
- **Storage**: OpenCode durable plugin storage (survives restarts and plugin reloads). If a write fails, the plan remains active in memory and the tool reports it.
- **Multi-project**: each project has its own plan; open `/plan` in a session for the relevant project.

## Development

```sh
npm install
npm run typecheck
bun test
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 100 36
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 58 32
bun --preload @opentui/solid/preload test/ui-preview.tsx sidebar 42 22
bun --preload @opentui/solid/preload test/ui-preview.tsx empty 72 18
```

Structure:

```text
src/
  index.ts       Server plugin: per-project storage, plan.update / plan.get tools, RPC
  tui.tsx        TUI plugin: commands, keymaps, slots, reactive state, location filtering
  views.tsx      OpenTUI components (panel, sidebar, footer)
  plan.ts        Normalization, statistics, agents, phases, storage parsing
  format.ts      English formatting, progress bar, Markdown reports
  rpc.ts         Shared RPC contract (dev-plan)
  types.ts       Plan and snapshot types
test/
  plan.test.ts, format.test.ts, tui.test.tsx
  ui-preview.tsx  OpenTUI rendering harness
```

## License

MIT
