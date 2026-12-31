# opencode-openrouter-credits

OpenCode V2 plugin to track **remaining OpenRouter credit**, **current / consumed credit** and **per-model usage** directly in the terminal and through agent tools — with a **model orchestrator** that automatically switches to the cheapest model per task, preferring models currently on promotion.

- **Server**: queries the OpenRouter API (`/key`, `/credits`, `/analytics/query`), listens to OpenCode events and keeps a local per-message usage ledger.
- **Orchestrator**: classifies each request (quick, code, reasoning, writing, translation, summarization, vision) and replaces the OpenRouter model at request time with the cheapest eligible one. `promo` mode (default): the cheapest promotional model, falling back to the cheapest non-promo model. `eco` mode: the cheapest across all models, with promo prices applied.
- **TUI**: sidebar card, home footer status, full `/openrouter` panel and palette commands (including enabling/disabling the orchestrator and toggling promo/eco mode).
- **Agent tools**: `openrouter_balance`, `openrouter_usage`, `openrouter_promos` and `openrouter_orchestrator`.
- **Promotions**: list of the top 5 promotional models (discount, discounted price per million tokens, popularity), in the panel and through the agent tool.
- **RPC**: `openrouter-credits` contract (`snapshot`, `configureOrchestrator`, `updated` event) for other clients or plugins.

## Panel preview

![OpenRouter panel — credit, orchestrator, promotions and per-model usage](../screenshots/openrouter-dashboard.png)

```text
  ◆ OpenRouter credit & usage                                refreshed just now

  CURRENT CREDIT

  ┌───────────────────────────┐ ┌───────────────────────────┐ ┌───────────────────────────┐
  │ REMAINING CREDIT          │ │ CONSUMED CREDIT           │ │ THIS MONTH (KEY)          │
  │ 15.48 $                   │ │ 4.52 $                    │ │ 3.41 $                    │
  │ OpenRouter account        │ │ of 20.00 $ purchased      │ │ today 0.15 $ · wk 0.19 $  │
  └───────────────────────────┘ └───────────────────────────┘ └───────────────────────────┘

   Account: 20.00 $ purchased · 4.52 $ consumed
   Key sk-or-v1-a29...fee: cap 26.32 $ / 30.00 $ (resets monthly) · today 0.15 $ · ...

  Model orchestrator                                         enabled · mode promo
  Automatically switches each request to the cheapest eligible model on promotion.
  Provider: openrouter

  │ MODEL CHOSEN BY THE ORCHESTRATOR · CODE
  │ ~deepseek/deepseek-flash-latest — DeepSeek: Flash Latest
  │ promo -70% · estimated cost 0.0006 $ / request

  Task          Model                              Discount Input / M Output / M Cost / req.
  Quick         upstage/solar-mini-4-5            -70%     0.030 $   0.12 $     0.000083 $
  Code          ~deepseek/deepseek-flash-latest   -70%     0.045 $   0.18 $     0.0006 $
  Reasoning     upstage/solar-pro-4-contributor   -70%     0.090 $   0.36 $     0.0012 $
  Writing       tencent/hy4.1-flash                -50%     0.035 $   0.14 $     0.0002 $
  Translation   tencent/hy4.1-flash                -50%     0.035 $   0.14 $     0.0002 $
  Summarization ~deepseek/deepseek-v4-flash-latest -70%    0.13 $    0.40 $     0.0013 $
  Vision        mistralai/mistral-5-flash          -50%     0.084 $   0.24 $     0.0004 $

  Last decision: Code · openai/gpt-6.3-astra → deepseek-flash-latest · 5:44:30 PM

  Models on promotion
  37 model(s) on promotion · top 5 by discount · prices in USD per million tokens

  Model                                    Discount  Input / M  Output / M  Requests
  upstage/solar-mini-4-5                     -70%     0.030 $    0.12 $      258.4M
  ~deepseek/deepseek-flash-latest            -70%     0.045 $    0.18 $      37.3M
  tencent/hy4.1-flash                        -50%     0.035 $    0.14 $      206.6M

  Models · OpenCode (local)
  1.50 $ · 3 request(s) · 2.4K tokens · today 0.50 $ · this month 1.50 $ · since Dec 01, 2026

  Model                                  Requests   Tokens      Cost    Share
  openai/gpt-6.3-astra                          2     2K       1.20 $    80%
  deepseek/deepseek-v4.1-flash-1214             1     400      0.30 $    20%

  Models · OpenRouter account (current month, UTC)
  ...

  [r] refresh · [f] fullscreen · Esc close
```

Sidebar:

```text
──────────────────────────────────────────
 ◆ OpenRouter                 just now
 Remaining credit                 15.48 $
 Consumed credit                   4.52 $
 This month                        3.41 $

 MODEL CHOSEN · CODE
 deepseek-flash-latest              -70%

 MODELS · OPENCODE
 openai/gpt-6.3-astra             1.20 $
 deepseek-v4.1-flash-1…           0.30 $

 /openrouter · r refresh
```

## Installation

The plugin is a local OpenCode V2 plugin (OpenCode `2.7+`). Add its folder to `plugins` in `opencode.json(c)` (global or project):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "C:/path/to/openrouter-plugin"
  ]
}
```

Or as an object with options:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "C:/path/to/openrouter-plugin",
      "options": {
        "refreshInterval": 60,
        "backfillSessions": 50,
        "lowBalanceThreshold": 5
      }
    }
  ]
}
```

> The `plugins` arrays from different config files are merged: if you already have plugins, just add this entry without removing the others. Configuration is hot-reloaded, no restart is required.

Alternatively: copy this folder to `.opencode/plugins/openrouter-credits/` (or `~/.config/opencode/plugins/openrouter-credits/`) so OpenCode discovers it automatically.

### API key: zero configuration

By default, the plugin automatically picks up the key from the OpenCode provider whose id is `openrouter` (or whose base URL points to `openrouter.ai`), such as:

```jsonc
{
  "provider": {
    "openrouter": {
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "https://openrouter.ai/api/v1",
        "apiKey": "sk-or-v1-..."
      }
    }
  }
}
```

Inference key lookup order: `options.apiKey` → `OPENROUTER_API_KEY` environment variable → OpenCode provider.

For the **account balance** and **account-side per-model usage**, a management key is required on OpenRouter:

```sh
export OPENROUTER_MANAGEMENT_KEY="sk-or-v1-..."
```

or in options: `"managementKey": "sk-or-v1-..."`.

Without a management key, the plugin still tries `/credits` with the inference key (this works on personal accounts and some admin keys) and displays the key cap as a fallback. Account per-model analytics, however, requires a management key.

## Options

| Option | Type | Default | Purpose |
| --- | --- | --- | --- |
| `apiKey` | `string` | auto | OpenRouter inference key. Takes precedence over the environment and provider. |
| `managementKey` | `string` | `OPENROUTER_MANAGEMENT_KEY` | Management key for `/credits` and `/analytics/query`. |
| `baseUrl` | `string` | provider URL or `https://openrouter.ai/api/v1` | OpenRouter API root. |
| `refreshInterval` | `number` (seconds) | `60` | Remote refresh interval. Minimum `15`. |
| `providers` | `string[]` or `"a,b"` | `["openrouter"]` | OpenCode providers whose local usage is tracked. The detected OpenRouter provider is added automatically. |
| `backfill` | `boolean` | `true` | One-time import of recent OpenCode session history. |
| `backfillSessions` | `number` | `50` | Maximum number of recent sessions scanned during the import (0 to 500). |
| `analytics` | `boolean` | `true` | Query `/analytics/query` when a management key is available. |
| `promos` | `boolean` | `true` | Load the list of promotional models from the public OpenRouter catalog (no key needed). |
| `orchestrator` | `boolean` \| `"promo"` \| `"eco"` \| object | `{ enabled: true, mode: "promo", applyTo: ["primary", "compaction", "title", "generate"], routes: {} }` | Model orchestrator: automatically switches each request to the cheapest model (see the dedicated section). `false` disables all routing. |
| `lowBalanceThreshold` | `number` (USD) | `5` | TUI "low credit" warning threshold. `0` disables the warning. |

## Usage

### In the TUI

- **`/openrouter`** (aliases `/credits`, `/solde`): opens the "OpenRouter: credit & usage" panel in the current session. On the home screen (no session), shows the same summary in a dialog.
- **Command palette**: "OpenRouter: credit & usage", "OpenRouter: refresh credit", "OpenRouter: orchestrator enable / disable" and "OpenRouter: orchestrator promo / eco mode".
- **Panel keys**: `r` refresh, `f` fullscreen, `Esc` close (handled by the plugin via `ui.panel.close()`).
- **Model orchestrator**: the panel and sidebar show the **model chosen by the orchestrator** (id and readable name, task, discount, estimated cost), with a `(default route)` note before the first request. The panel also shows the state (enabled/disabled, `promo` or `eco` mode, provider), the per-task routing table (model, discount, effective input/output price, estimated cost per request, `★` for a forced route) and the last routing decision.
- **Models on promotion**: the panel shows the top 5 promotional models (discount, input and output price per million tokens, recent requests). Sorted by descending discount, ties broken by popularity; promotional models change slowly, so everything is refreshed at most every 5 minutes.
- **Sidebar**: remaining credit, consumed credit, monthly spend and top 3 models.
- **Home footer**: `OR 15.48 $`.
- **Warning**: single toast when remaining credit drops below `lowBalanceThreshold` (re-armed after a top-up).

### Agent tools

The agent can call:

- **`openrouter_balance`** (`{ "refresh"?: boolean }`): remaining credit, consumed credit, key cap, daily/weekly/monthly spend, local tracking.
- **`openrouter_usage`** (`{ "refresh"?: boolean, "source"?: "local" | "account" | "both", "limit"?: 1..100 }`): per-model usage.
- **`openrouter_promos`** (`{ "refresh"?: boolean, "sort"?: "discount" | "popularity", "limit"?: 1..50 }`): promotional models, 5 by default. `sort: "discount"` (default) ranks by largest discount then popularity; `sort: "popularity"` ranks the most-used promotional models first.
- **`openrouter_orchestrator`** (`{ "refresh"?: boolean, "prompt"?: string, "task"?: "quick" | "code" | "reasoning" | "writing" | "translation" | "summarization" | "vision", "mode"?: "promo" | "eco", "apply"?: boolean }`): without `prompt` or `task`, shows the full routing table. With `prompt` or `task`, classifies the task and recommends the cheapest model with effective price, estimated cost and alternatives; `mode` previews the other mode without changing it. `apply: true` additionally switches the current session's selected model to that route (without `prompt`/`task`, applies the `quick` route).

Example requests:

```text
How much OpenRouter credit do I have left?
Which OpenRouter model cost me the most this month?
Refresh my OpenRouter balance and break down usage per model.
What are the 5 best OpenRouter model deals right now?
Which cheapest model should I use to summarize this document?
Show the orchestrator routing table and explain why code goes to that model.
Switch the orchestrator to eco mode and disable it.
```

### RPC / HTTP

The plugin exposes the `openrouter-credits` RPC:

- method `snapshot`: input `{ "refresh": false }`, output `{ "snapshot": { ... } }` (the snapshot contains the `orchestrator` state: mode, routes, last decision);
- method `configureOrchestrator`: input `{ "enabled"?: boolean, "mode"?: "promo" | "eco" }`, output `{ "snapshot": { ... } }`; changes the orchestrator live for the lifetime of the plugin;
- event `updated`: `{ "snapshot": { ... } }`.

```ts
import { OpenRouterCreditsRpc } from "./src/rpc.ts"

const rpc = client.rpc(OpenRouterCreditsRpc)
const { snapshot } = await rpc.snapshot({ refresh: true })
await rpc.configureOrchestrator({ enabled: true, mode: "promo" })
const stop = rpc.events.on("updated", (event) => console.log(event.data.snapshot.orchestrator))
```

Over HTTP: `POST /api/rpc/openrouter-credits/snapshot` with `{ "input": { "refresh": true } }`, or `POST /api/rpc/openrouter-credits/configureOrchestrator` with `{ "input": { "mode": "eco" } }`.

## Model orchestrator (automatic per-task switching)

The orchestrator is **enabled by default** for requests served by the OpenRouter provider (`openrouter`, or the id of the detected provider pointing to OpenRouter). It does not change the session's selected model: on each request it classifies the task and replaces the model used **for that request only** through OpenCode's `experimental.model.resolve` hook. If the session uses another provider (Anthropic, OpenAI, etc.), it leaves it untouched, even if that provider is added to the `providers` option for usage tracking. `"orchestrator": false` in the options disables all routing.

### How it chooses

1. **Task**: the prompt text is classified by French/English keywords (and by the presence of an attached image). Auxiliary requests are handled directly: `title` → `quick` task with a tiny output (24 tokens), `compaction` → `summarization` task with ~24k input tokens, `generate` → the session's task or `quick`.
2. **Eligibility**: only active chat models from the **same provider** as the request are candidates. A primary request requires a model that supports **tools** (otherwise the agent cannot work); an attached image requires **image** input; context and max output must cover the task's budget.
3. **Effective price**: the model's OpenRouter rate is replaced by the catalog's **promotional price** when the model is on promotion (matched by slug, `~…` alias, version date suffix), or by `experimental.promotion` (factor + end date) otherwise. A promo price is never higher than the list price.
4. **Choice**:
   - **`promo` mode (default)**: among eligible models **on promotion**, picks the one with the **lowest estimated cost** (not necessarily the biggest discount: a -40% model can be cheaper than a -70% model). If no eligible promo exists, picks the cheapest non-promo model.
   - **`eco` mode**: picks the cheapest model among all eligible ones, with promo applied. A free model then wins, and a promo is never ignored.
   - A **forced route** (`routes[task]`) takes precedence over both modes; if the forced model is missing or ineligible (tools, image, context), the orchestrator falls back to automatic selection and says so in the reason.

Estimated cost is computed as `input price × typical input tokens + output price × typical output tokens` (USD per million tokens). The actual prompt tokens (≈ 4 characters = 1 token) are added to the base budget and scale the output depending on the task.

| Task | Triggers (examples) | Typical input / output | Constraints (primary request) |
| --- | --- | --- | --- |
| `quick` (`Quick`) | short question without a strong keyword, greeting | 1,800 / 250 | tools, context ≥ 8k |
| `code` | fix/write code, bug, TypeScript, function, code block (triple backtick) | 6,000 / 1,500 | tools, context ≥ 32k |
| `reasoning` | analyze, compare, architecture, why, plan, audit | 5,000 / 2,000 | tools, context ≥ 32k |
| `writing` | write, email, article, documentation, README | 1,500 / 1,200 | tools, context ≥ 8k |
| `translation` | translate, into English, `translate`, localization | 1,000 / 1,000 | tools, context ≥ 8k |
| `summarization` | summarize, summary, `TL;DR`, condense | 7,000 / 800 | tools, context ≥ 32k |
| `vision` | image attached to the prompt | 3,000 / 800 | image input + tools |

In practice, two promo models with opposite price profiles (cheap input / expensive output versus the reverse) are chosen differently depending on the task: output-heavy tasks (`code`, `reasoning`, `translation`) switch to the cheap-output model, input-heavy tasks (`quick`, `summarization`) to the cheap-input model.

### Configuration

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "C:/path/to/openrouter-plugin",
      "options": {
        "refreshInterval": 60,
        "orchestrator": {
          "enabled": true,
          "mode": "promo",
          "applyTo": ["primary", "compaction", "title", "generate"],
          "routes": {
            "reasoning": "openai/gpt-6.3-astra",
            "code": "openrouter/anthropic/claude-sonnet"
          }
        }
      }
    }
  ]
}
```

- `enabled`: `false` keeps the model selected by the user (the routing table is still shown as a preview in the panel).
- `mode`: `"promo"` (default) or `"eco"`.
- `applyTo`: request kinds that are rerouted among `"primary"` (agent loop), `"compaction"`, `"title"`, `"generate"`.
- `routes`: forces a model per task (`provider/modelID`, `providerID/modelID` or `modelID`). Tasks not listed remain automatic.
- Accepted shorthands: `"orchestrator": false`, `"orchestrator": true`, `"orchestrator": "eco"` or `"orchestrator": "promo"`.

The palette commands "OpenRouter: orchestrator enable / disable" and "OpenRouter: orchestrator promo / eco mode" change the state live (until the next plugin reload); for a permanent setting, use the options above. The `openrouter_orchestrator` tool with `apply: true` changes the session's selected model (visible in the model picker); automatic per-request switching still applies to the request kinds listed in `applyTo`.

### Orchestrator limitations

- **Cost, not quality**: the choice favors price. A small promo model may therefore be picked for code or reasoning; use `routes` to force a model on sensitive tasks.
- **Heuristic classification**: based on keywords, not semantic understanding. An ambiguous prompt may be classified as `quick`; the `openrouter_orchestrator` tool lets you check the route for a prompt or a task.
- **Estimation**: displayed costs are projections for a typical request (assumed input/output tokens), useful for comparing models, not for predicting the exact bill.
- **Free models**: they have no catalog discount and are therefore not in the promo pool; in `promo` mode they are only kept as a fallback when no eligible promo exists, in `eco` mode they win.
- **Scope**: only models exposed by OpenCode for the OpenRouter provider are candidates (including models hidden from the picker if they are listed). The `experimental.model.resolve` hook is experimental (OpenCode 2.7+): if the host no longer provides it, the error is shown in the panel and the rest of the plugin (credit, usage, promotions) keeps working.

## Where does the data come from?

| Data | Source | Detail |
| --- | --- | --- |
| Account remaining / consumed / total credit | `GET /api/v1/credits` | `remaining = total_credits - total_usage`. The inference key is used if no management key is provided. |
| Key cap and spend | `GET /api/v1/key` | `limit`, `limit_remaining`, `usage`, `usage_daily`, `usage_weekly`, `usage_monthly`, effective budget. |
| Account-side per-model usage | `POST /api/v1/analytics/query` | Current UTC calendar month, grouped by `model` (`total_usage`, `credits_usage`, `byok_usage`, `tokens_total`, `request_count`). Requires a management key. |
| Per-model usage in OpenCode | `session.step.started` / `session.step.ended` / `session.step.failed` events | Each assistant message is recorded once (key = message id) with its model, cost and tokens. |
| Models on promotion | `GET /api/frontend/v1/public/catalog/models/find?discount=true` | Public OpenRouter website catalog (the `/models?discount=true` page), called without a key on the origin of `baseUrl`. Provides the discount (`discount`), discounted prices, context size and recent requests (`analytics`). A model appearing on several promotional endpoints is merged (best discount, then lowest input price). Also used as the effective price by the orchestrator. |
| Available models and list prices | `ctx.model.list()` | OpenCode models of the OpenRouter provider: id, name, context, max output, tool support, input modalities and price grid (`cost`, possibly per context tier). |
| Request task | `prompt` and `experimental.model.resolve` session hooks | The `prompt` hook remembers the last text and attached images per session; `experimental.model.resolve` classifies the task, picks the model and replaces `model` for the request. After a hot reload, the last user message is re-read via `ctx.session.context`. |
| Local history | `ctx.session.list` + `ctx.session.context` | One-time import of recent sessions at first start, deduplicated with live tracking. |

The local ledger is stored in OpenCode plugin storage under `step/<id>` and `backfill`. It survives restarts and only records tracked providers (`openrouter` by default).

## Limitations and details

- **Currency**: amounts are in USD, like the OpenRouter API.
- **Management key**: without one, account per-model usage is unavailable (OpenRouter returns `403`). Local OpenCode tracking still works and covers OpenRouter models used from OpenCode.
- **Periods**: "today" and "this month" use UTC boundaries, like OpenRouter's `usage_monthly`.
- **Initial import**: limited to the `backfillSessions` most recent sessions (50 by default). Subsequent calls are tracked live and persisted.
- **BYOK**: account `total_usage` includes BYOK spend; `credits_usage` isolates the part paid in OpenRouter credits (shown in the `openrouter_usage` report).
- **Keys**: they are never included in snapshots, RPC events, tool outputs or logs. Only the masked label returned by OpenRouter (`sk-or-v1-a29...fee`) can appear.
- **Local tokens**: `totalTokens = input + output + cacheRead + cacheWrite` (reasoning tokens are already included in `output`).
- **Promotions**: the public promo catalog is an undocumented OpenRouter website endpoint (the one behind `/models?discount=true`); it may change without notice, in which case the section shows the error and the rest of the plugin keeps working. `promos: false` disables the call and the orchestrator then falls back to list prices / `experimental.promotion`. One-off time-window discounts from `/api/v1/models` (`pricing.overrides`) are not included. For the promos list, "best" = largest discount, ties broken by request count; for the orchestrator, "best" = lowest estimated cost. Displayed prices are catalog prices, in USD per million tokens (input / output).
- **Orchestrator**: the `experimental.model.resolve` and `prompt` hooks are experimental (OpenCode 2.7+); the orchestrator only applies to the OpenRouter provider and to models present in `ctx.model.list()`. It never replaces the session's selected model (except with `apply: true` in the `openrouter_orchestrator` tool). See the "Orchestrator limitations" section.

## Development

```sh
npm install
npm run typecheck
bun test
bun --preload @opentui/solid/preload test/ui-preview.tsx panel 100 44
bun --preload @opentui/solid/preload test/ui-preview.tsx sidebar 42 22
```

Structure:

```text
src/
  index.ts         Server plugin: RPC, tools, orchestration hooks, events, refresh, import
  tui.tsx          TUI plugin: commands, keymaps, slots, reactive state
  views.tsx        OpenTUI components (panel, sidebar, footer)
  orchestrator.ts  Task classification, effective promo prices and cost-based routing
  openrouter.ts    OpenRouter HTTP client and response normalization
  ledger.ts        Local aggregation, message extraction, tokens
  format.ts        Formatting helpers (USD, tokens, tool texts)
  rpc.ts           Shared RPC contract
  types.ts         Snapshot types and options
test/
  index.test.ts, ledger.test.ts, openrouter.test.ts, orchestrator.test.ts, format.test.ts, tui.test.tsx
  ui-preview.tsx   OpenTUI rendering harness
```

## License

MIT
