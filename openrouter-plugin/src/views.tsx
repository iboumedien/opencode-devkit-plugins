import { For, Show } from "solid-js"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { creditSummary, type CreditSummary, type Snapshot } from "./types.ts"
import { ORCHESTRATOR_TASK_LABELS, chosenOrchestratorModel } from "./orchestrator.ts"
import {
  backfillLabel,
  formatDate,
  formatDateTime,
  formatDiscount,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTime,
  formatTokens,
  formatUsd,
  formatUsdFixed,
  shortModel,
} from "./format.ts"

export interface TuiViewState {
  snapshot: Snapshot | null
  loading: boolean
  refreshing: boolean
  error: string | null
}

export const PANEL_NAME = "openrouter.dashboard"

const ANALYTICS_HINT =
  "Account per-model usage unavailable: add an OpenRouter management key (managementKey option or OPENROUTER_MANAGEMENT_KEY environment variable)."

type Palette = ReturnType<typeof palette>

function palette(ctx: Context) {
  const theme = ctx.theme
  return {
    text: theme.text.base,
    muted: theme.text.muted,
    faint: theme.text.faint,
    accent: theme.hue.accent[400],
    accentBright: theme.hue.accent[300],
    success: theme.text.feedback.success.base,
    warning: theme.text.feedback.warning.base,
    error: theme.text.feedback.error.base,
    info: theme.text.feedback.info.base,
    border: theme.border.base,
    raised: theme.background.raised.base,
  }
}

function remainingTone(value: number | null, p: Palette, threshold: number) {
  if (value === null) return p.faint
  if (value <= 0) return p.error
  if (threshold > 0 && value <= threshold) return p.warning
  return p.success
}

function remainingSubtitle(summary: CreditSummary): string {
  if (summary.remainingSource === "account") return "OpenRouter account"
  if (summary.remainingSource === "key") return "Key cap"
  return "balance unavailable"
}

function spentSubtitle(summary: CreditSummary): string {
  if (summary.spentSource === "account" && summary.total !== null) {
    return `of ${formatUsdFixed(summary.total)} purchased`
  }
  if (summary.spentSource === "key") return "key spend"
  return "no data"
}

function keyOriginLabel(origin: Snapshot["source"]["keyOrigin"]): string {
  switch (origin) {
    case "options":
      return "options key"
    case "env":
      return "environment key"
    case "provider":
      return "OpenCode provider key"
    case "none":
      return "no key"
  }
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(1, max - 1))}…`
}

function firstError(snapshot: Snapshot): string | undefined {
  return snapshot.errors.key ?? snapshot.errors.general
}

// ---------------------------------------------------------------------------
// Home footer status: "OR 15.48 $"
// ---------------------------------------------------------------------------

export function FooterStatus(props: { ctx: Context; state: TuiViewState; threshold: number }) {
  const summary = () => (props.state.snapshot ? creditSummary(props.state.snapshot) : null)
  const remaining = () => summary()?.remaining ?? null
  return (
    <text fg={remainingTone(remaining(), palette(props.ctx), props.threshold)}>
      {remaining() === null ? "OR —" : `OR ${formatUsdFixed(remaining())}`}
    </text>
  )
}

// ---------------------------------------------------------------------------
// Sidebar card
// ---------------------------------------------------------------------------

interface SidebarModel {
  label: string
  costUsd: number
}

function sidebarModels(snapshot: Snapshot): { title: string; models: SidebarModel[] } {
  const local = snapshot.local.models.slice(0, 3).map((model) => ({
    label: shortModel(model.modelID, 22),
    costUsd: model.costUsd,
  }))
  if (local.length > 0) return { title: "MODELS · OPENCODE", models: local }
  const account = (snapshot.accountUsage?.models ?? []).slice(0, 3).map((model) => ({
    label: shortModel(model.model, 22),
    costUsd: model.costUsd,
  }))
  return { title: "MODELS · ACCOUNT (MONTH)", models: account }
}

export function SidebarView(props: {
  ctx: Context
  state: TuiViewState
  threshold: number
  refresh: () => void
}) {
  const p = () => palette(props.ctx)

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      marginTop={1}
      paddingTop={1}
      paddingLeft={1}
      paddingRight={1}
      border={["top"]}
      borderColor={p().border}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center">
        <text fg={p().accent}>◆ OpenRouter</text>
        <text fg={p().faint}>
          {props.state.refreshing
            ? "syncing…"
            : props.state.snapshot?.fetchedOkAt
              ? formatRelativeTime(props.state.snapshot.fetchedOkAt)
              : props.state.loading
                ? "loading…"
                : "—"}
        </text>
      </box>

      <Show
        when={props.state.snapshot}
        fallback={
          <box flexDirection="column" marginTop={1}>
            <text fg={p().muted}>{props.state.error ? "OpenRouter unavailable" : "Loading credit…"}</text>
            <Show when={props.state.error}>
              {(error) => (
                <text fg={p().faint} wrapMode="word">
                  {truncate(error(), 90)}
                </text>
              )}
            </Show>
          </box>
        }
      >
        {(snapshot) => {
          const summary = () => creditSummary(snapshot())
          const models = () => sidebarModels(snapshot())
          const tone = () => remainingTone(summary().remaining, p(), props.threshold)
          return (
            <box flexDirection="column">
              <box flexDirection="row" justifyContent="space-between" marginTop={1}>
                <text fg={p().muted}>Remaining credit</text>
                <text fg={tone()}>{formatUsdFixed(summary().remaining)}</text>
              </box>
              <box flexDirection="row" justifyContent="space-between">
                <text fg={p().muted}>Consumed credit</text>
                <text fg={p().text}>{formatUsdFixed(summary().spent)}</text>
              </box>
              <box flexDirection="row" justifyContent="space-between">
                <text fg={p().muted}>This month</text>
                <text fg={p().text}>
                  {summary().month !== null ? formatUsd(summary().month) : formatUsd(summary().localMonth)}
                </text>
              </box>

              <Show when={firstError(snapshot())}>
                {(error) => (
                  <text fg={p().warning} wrapMode="word" marginTop={1}>
                    ⚠ {truncate(error(), 72)}
                  </text>
                )}
              </Show>

              <Show when={chosenOrchestratorModel(snapshot())}>
                {(choice) => {
                  const unavailable = () => !!choice().error && choice().changed === false
                  return (
                    <box flexDirection="column" marginTop={1}>
                      <text fg={p().faint}>
                        MODEL CHOSEN · {ORCHESTRATOR_TASK_LABELS[choice().task].toUpperCase()}
                      </text>
                      <box flexDirection="row" justifyContent="space-between" gap={1}>
                        <text
                          fg={unavailable() ? p().warning : p().success}
                          wrapMode="none"
                          truncate
                          flexGrow={1}
                        >
                          {unavailable() ? "No eligible model" : shortModel(choice().modelID, 28)}
                        </text>
                        <Show when={!unavailable() && choice().promo}>
                          <text fg={p().success}>-{formatDiscount(choice().discountPercent)}%</text>
                        </Show>
                      </box>
                    </box>
                  )
                }}
              </Show>

              <box flexDirection="column" marginTop={1}>
                <text fg={p().faint}>{models().title}</text>
                <Show
                  when={models().models.length > 0}
                  fallback={<text fg={p().faint}>No models tracked yet</text>}
                >
                  <For each={models().models}>
                    {(model) => (
                      <box flexDirection="row" justifyContent="space-between">
                        <text fg={p().muted}>{model.label}</text>
                        <text fg={p().text}>{formatUsd(model.costUsd)}</text>
                      </box>
                    )}
                  </For>
                </Show>
              </box>

              <text fg={p().faint} marginTop={1}>
                /openrouter · r refresh
              </text>
            </box>
          )
        }}
      </Show>
    </box>
  )
}

// ---------------------------------------------------------------------------
// Dashboard panel
// ---------------------------------------------------------------------------

function StatCard(props: {
  ctx: Context
  label: string
  value: string
  subtitle: string
  color: Palette["text"]
}) {
  const p = () => palette(props.ctx)
  return (
    <box
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      minWidth={20}
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={p().faint} wrapMode="none" truncate>
        {props.label}
      </text>
      <text fg={props.color} wrapMode="none" truncate>
        {props.value}
      </text>
      <text fg={p().muted} wrapMode="none" truncate>
        {props.subtitle}
      </text>
    </box>
  )
}

function CreditsSection(props: { ctx: Context; snapshot: Snapshot; threshold: number; wide: boolean }) {
  const p = () => palette(props.ctx)
  const summary = () => creditSummary(props.snapshot)
  const snapshot = () => props.snapshot
  const monthLabel = () =>
    snapshot().key ? "THIS MONTH (KEY)" : snapshot().accountUsage ? "THIS MONTH (ACCOUNT)" : "THIS MONTH (LOCAL)"
  const monthValue = () => {
    if (summary().month !== null) return formatUsdFixed(summary().month)
    if (snapshot().accountUsage) return formatUsdFixed(snapshot().accountUsage!.totals.costUsd)
    return formatUsdFixed(summary().localMonth)
  }
  const monthSubtitle = () => {
    if (summary().month !== null) return `today ${formatUsd(summary().today)} · wk ${formatUsd(summary().week)}`
    if (snapshot().accountUsage) return `${formatNumber(snapshot().accountUsage!.totals.requests)} requests (account)`
    return "OpenCode tracking"
  }

  const cards = (
    <>
      <StatCard
        ctx={props.ctx}
        label="REMAINING CREDIT"
        value={formatUsdFixed(summary().remaining)}
        subtitle={remainingSubtitle(summary())}
        color={remainingTone(summary().remaining, p(), props.threshold)}
      />
      <StatCard
        ctx={props.ctx}
        label="CONSUMED CREDIT"
        value={formatUsdFixed(summary().spent)}
        subtitle={spentSubtitle(summary())}
        color={p().text}
      />
      <StatCard
        ctx={props.ctx}
        label={monthLabel()}
        value={monthValue()}
        subtitle={monthSubtitle()}
        color={p().text}
      />
    </>
  )

  return (
    <box flexDirection="column" gap={1}>
      <text fg={p().muted}>CURRENT CREDIT</text>
      <box flexDirection={props.wide ? "row" : "column"} gap={1}>
        {cards}
      </box>

      <box flexDirection="column" paddingLeft={1}>
        <Show when={snapshot().account}>
          {(account) => (
            <text fg={p().muted} wrapMode="word">
              Account: {formatUsdFixed(account().totalCredits)} purchased · {formatUsdFixed(account().totalUsage)}{" "}
              consumed
              {account().grantCredits !== undefined
                ? ` · active promo credits ${formatUsdFixed(
                    account().grantCredits! - (account().grantUsage ?? 0),
                  )} / ${formatUsdFixed(account().grantCredits)}`
                : ""}
            </text>
          )}
        </Show>
        <Show when={snapshot().key}>
          {(key) => (
            <text fg={p().muted} wrapMode="word">
              Key{key().label ? ` ${key().label}` : ""}:{" "}
              {key().limit !== null
                ? `cap ${formatUsdFixed(key().limitRemaining ?? 0)} / ${formatUsdFixed(key().limit)}${
                    key().limitReset ? ` (resets ${key().limitReset})` : ""
                  }`
                : "no cap"}
              {" · "}today {formatUsd(key().usageDaily)} · wk {formatUsd(key().usageWeekly)} · month{" "}
              {formatUsd(key().usageMonthly)} · total {formatUsd(key().usage)}
            </text>
          )}
        </Show>
        <Show when={snapshot().account ? snapshot().errors.credits : undefined}>
          {(error) => (
            <text fg={p().warning} wrapMode="word">
              ⚠ {error()}
            </text>
          )}
        </Show>
        <Show when={!snapshot().account ? snapshot().errors.credits : undefined}>
          {(error) => (
            <text fg={p().info} wrapMode="word">
              ℹ {error()}
            </text>
          )}
        </Show>
        <Show when={!snapshot().key && !snapshot().account && snapshot().source.hasApiKey}>
          <text fg={p().warning} wrapMode="word">
            No credit data received yet.
          </text>
        </Show>
      </box>
    </box>
  )
}

function PromosSection(props: { ctx: Context; snapshot: Snapshot; width: number }) {
  const p = () => palette(props.ctx)
  const promos = () => props.snapshot.promos
  const rows = () => (promos()?.models ?? []).slice(0, 5)
  const compact = () => props.width < 76
  const modelWidth = () => (compact() ? 26 : 46)

  return (
    <box flexDirection="column" marginTop={1}>
      <text fg={p().accent}>Models on promotion</text>
      <Show
        when={promos()}
        fallback={
          <text fg={p().muted} wrapMode="word">
            {props.snapshot.errors.promos ?? "OpenRouter promotions list unavailable."}
          </text>
        }
      >
        {(data) => (
          <>
            <text fg={p().muted} wrapMode="word">
              {formatNumber(data().totalDiscounted)} model(s) on promotion · top 5 by discount · prices in USD per
              million tokens
            </text>
            <Show when={props.snapshot.errors.promos}>
              {(error) => (
                <text fg={p().warning} wrapMode="word">
                  ⚠ {error()}
                </text>
              )}
            </Show>
            <Show
              when={rows().length > 0}
              fallback={
                <text fg={p().faint} marginTop={1}>
                  No models on promotion right now.
                </text>
              }
            >
              <box marginTop={1} flexDirection="column">
                <box flexDirection="row" gap={1}>
                  <text fg={p().faint} flexGrow={1}>
                    Model
                  </text>
                  <text fg={p().faint} width={8} textAlign="right">
                    Discount
                  </text>
                  <text fg={p().faint} width={10} textAlign="right">
                    Input / M
                  </text>
                  <text fg={p().faint} width={10} textAlign="right">
                    Output / M
                  </text>
                  <Show when={!compact()}>
                    <text fg={p().faint} width={10} textAlign="right">
                      Requests
                    </text>
                  </Show>
                </box>
                <For each={rows()}>
                  {(model) => (
                    <box flexDirection="row" gap={1}>
                      <text fg={p().text} flexGrow={1} wrapMode="none" truncate>
                        {shortModel(model.id, modelWidth())}
                      </text>
                      <text fg={p().success} width={8} textAlign="right">
                        -{model.discountPercent}%
                      </text>
                      <text fg={p().text} width={10} textAlign="right">
                        {formatUsd(model.promptPerMillionUsd)}
                      </text>
                      <text fg={p().text} width={10} textAlign="right">
                        {formatUsd(model.completionPerMillionUsd)}
                      </text>
                      <Show when={!compact()}>
                        <text fg={p().muted} width={10} textAlign="right">
                          {formatTokens(model.requests)}
                        </text>
                      </Show>
                    </box>
                  )}
                </For>
              </box>
            </Show>
          </>
        )}
      </Show>
    </box>
  )
}

function OrchestratorSection(props: { ctx: Context; snapshot: Snapshot; width: number }) {
  const p = () => palette(props.ctx)
  const orchestrator = () => props.snapshot.orchestrator
  const routes = () => orchestrator()?.routes ?? []
  const compact = () => props.width < 76
  const modelWidth = () => (compact() ? 26 : 40)
  const forcedCount = () => routes().filter((route) => route.forced).length
  const chosen = () => chosenOrchestratorModel(props.snapshot)

  return (
    <box flexDirection="column" marginTop={1}>
      <box flexDirection="row" justifyContent="space-between" alignItems="center">
        <text fg={p().accent}>Model orchestrator</text>
        <Show when={orchestrator()}>
          {(state) => (
            <text fg={state().enabled ? p().success : p().faint}>
              {state().enabled ? `enabled · mode ${state().mode}` : `disabled · preview mode ${state().mode}`}
            </text>
          )}
        </Show>
      </box>
      <Show
        when={orchestrator()}
        fallback={
          <text fg={p().muted} wrapMode="word">
            Orchestrator unavailable: the server plugin did not provide its routes.
          </text>
        }
      >
        {(state) => (
          <>
            <text fg={p().muted} wrapMode="word">
              {state().enabled
                ? state().mode === "promo"
                  ? "Automatically switches each request to the cheapest eligible model on promotion."
                  : "Automatically switches each request to the cheapest eligible model (promo prices applied)."
                : "Automatic switching disabled: the routes below are a preview."}{" "}
              Provider: {state().providerID}
              {forcedCount() > 0 ? ` · ${forcedCount()} forced route(s) ★` : ""}
            </text>
            <Show when={chosen()}>
              {(choice) => {
                const unavailable = () => !!choice().error && choice().changed === false
                return (
                  <box
                    flexDirection="column"
                    marginTop={1}
                    border={["left"]}
                    borderColor={unavailable() ? p().warning : p().accent}
                    paddingLeft={1}
                  >
                    <text fg={p().faint}>
                      MODEL CHOSEN BY THE ORCHESTRATOR · {ORCHESTRATOR_TASK_LABELS[choice().task].toUpperCase()}
                      {choice().source === "preview" ? " (DEFAULT ROUTE)" : ""}
                    </text>
                    <Show
                      when={!unavailable()}
                      fallback={
                        <text fg={p().warning} wrapMode="word">
                          No eligible model for this task
                        </text>
                      }
                    >
                      <text fg={p().accentBright} wrapMode="word">
                        {choice().modelID}
                        {choice().modelName && choice().modelName !== choice().modelID
                          ? ` — ${choice().modelName}`
                          : ""}
                      </text>
                      <text fg={p().muted} wrapMode="word">
                        {choice().promo ? `promo -${formatDiscount(choice().discountPercent)}%` : "off promo"}
                        {" · "}estimated cost {formatUsd(choice().estimatedCostUsd)} / request
                      </text>
                    </Show>
                  </box>
                )
              }}
            </Show>
            <Show when={state().error}>
              {(error) => (
                <text fg={p().warning} wrapMode="word">
                  ⚠ {error()}
                </text>
              )}
            </Show>
            <Show
              when={routes().length > 0}
              fallback={
                <text fg={p().faint} marginTop={1}>
                  No eligible model right now (check the available OpenRouter models).
                </text>
              }
            >
              <box marginTop={1} flexDirection="column">
                <box flexDirection="row" gap={1}>
                  <text fg={p().faint} width={compact() ? 12 : 14}>
                    Task
                  </text>
                  <text fg={p().faint} flexGrow={1}>
                    Model
                  </text>
                  <text fg={p().faint} width={compact() ? 8 : 8} textAlign="right">
                    Discount
                  </text>
                  <Show when={!compact()}>
                    <text fg={p().faint} width={10} textAlign="right">
                      Input / M
                    </text>
                    <text fg={p().faint} width={10} textAlign="right">
                      Output / M
                    </text>
                  </Show>
                  <text fg={p().faint} width={compact() ? 10 : 12} textAlign="right">
                    {compact() ? "Cost" : "Cost / req."}
                  </text>
                </box>
                <For each={routes()}>
                  {(route) => (
                    <box flexDirection="row" gap={1}>
                      <text fg={p().muted} width={compact() ? 12 : 14} wrapMode="none" truncate>
                        {route.label}
                        {route.forced ? " ★" : ""}
                      </text>
                      <text fg={route.forced ? p().accent : p().text} flexGrow={1} wrapMode="none" truncate>
                        {shortModel(route.modelID, modelWidth())}
                      </text>
                      <text fg={route.promo ? p().success : p().faint} width={8} textAlign="right">
                        {route.promo ? `-${formatDiscount(route.discountPercent)}%` : "—"}
                      </text>
                      <Show when={!compact()}>
                        <text fg={p().text} width={10} textAlign="right">
                          {formatUsd(route.inputPerMillionUsd)}
                        </text>
                        <text fg={p().text} width={10} textAlign="right">
                          {formatUsd(route.outputPerMillionUsd)}
                        </text>
                      </Show>
                      <text fg={p().text} width={compact() ? 10 : 12} textAlign="right">
                        {formatUsd(route.estimatedCostUsd)}
                      </text>
                    </box>
                  )}
                </For>
              </box>
            </Show>
            <Show when={state().lastDecision}>
              {(decision) => (
                <text fg={p().faint} marginTop={1} wrapMode="word">
                  Last decision: {ORCHESTRATOR_TASK_LABELS[decision().task]} · {shortModel(decision().fromModelID, 30)} →{" "}
                  {shortModel(decision().toModelID, 30)}
                  {decision().changed ? "" : " (unchanged)"} · {formatTime(decision().at)}
                  {decision().error ? ` · ${decision().error}` : ""}
                </text>
              )}
            </Show>
          </>
        )}
      </Show>
    </box>
  )
}

interface TableRow {
  label: string
  requests: number
  tokens: number
  costUsd: number
}

function UsageTable(props: { ctx: Context; rows: TableRow[]; totalCost: number; width: number }) {
  const p = () => palette(props.ctx)
  const compact = () => props.width < 64
  const showShare = () => props.width >= 78
  const modelWidth = () => (compact() ? 24 : 46)

  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={1}>
        <text fg={p().faint} flexGrow={1}>
          Model
        </text>
        <text fg={p().faint} width={8} textAlign="right">
          Requests
        </text>
        <Show when={!compact()}>
          <text fg={p().faint} width={8} textAlign="right">
            Tokens
          </text>
        </Show>
        <text fg={p().faint} width={11} textAlign="right">
          Cost
        </text>
        <Show when={showShare()}>
          <text fg={p().faint} width={7} textAlign="right">
            Share
          </text>
        </Show>
      </box>
      <For each={props.rows}>
        {(row) => (
          <box flexDirection="row" gap={1}>
            <text fg={p().text} flexGrow={1} wrapMode="none" truncate>
              {shortModel(row.label, modelWidth())}
            </text>
            <text fg={p().muted} width={8} textAlign="right">
              {formatNumber(row.requests)}
            </text>
            <Show when={!compact()}>
              <text fg={p().muted} width={8} textAlign="right">
                {formatTokens(row.tokens)}
              </text>
            </Show>
            <text fg={p().text} width={11} textAlign="right">
              {formatUsd(row.costUsd)}
            </text>
            <Show when={showShare()}>
              <text fg={p().faint} width={7} textAlign="right">
                {formatPercent(props.totalCost > 0 ? row.costUsd / props.totalCost : 0)}
              </text>
            </Show>
          </box>
        )}
      </For>
    </box>
  )
}

function LocalModelsSection(props: { ctx: Context; snapshot: Snapshot; width: number }) {
  const p = () => palette(props.ctx)
  const local = () => props.snapshot.local
  const rows = () =>
    local()
      .models.slice(0, 50)
      .map((model) => ({
        label: model.modelID,
        requests: model.requests,
        tokens: model.totalTokens,
        costUsd: model.costUsd,
      }))
  const hidden = () => Math.max(0, local().models.length - rows().length)
  const showBackfill = () =>
    local().backfill.status === "running" || local().backfill.status === "pending" || local().backfill.status === "failed"

  return (
    <box flexDirection="column" marginTop={1}>
      <text fg={p().accent}>Models · OpenCode (local)</text>
      <text fg={p().muted} wrapMode="word">
        {formatUsd(local().totals.costUsd)} · {formatNumber(local().totals.requests)} request(s) ·{" "}
        {formatTokens(local().totals.totalTokens)} tokens · today {formatUsd(local().periods.today.costUsd)} · this
        month {formatUsd(local().periods.month.costUsd)}
        {local().since ? ` · since ${formatDate(local().since!)}` : ""}
      </text>
      <Show when={showBackfill()}>
        <text fg={p().info} wrapMode="word">
          {backfillLabel(local().backfill)}
        </text>
      </Show>
      <Show
        when={rows().length > 0}
        fallback={
          <text fg={p().faint} marginTop={1}>
            No local OpenRouter usage recorded yet. Upcoming OpenRouter model calls will be counted here.
          </text>
        }
      >
        <box marginTop={1}>
          <UsageTable ctx={props.ctx} rows={rows()} totalCost={local().totals.costUsd} width={props.width} />
        </box>
        <Show when={hidden() > 0}>
          <text fg={p().faint}>
            … and {hidden()} more model(s). See the openrouter_usage tool for the full list.
          </text>
        </Show>
      </Show>
    </box>
  )
}

function AccountModelsSection(props: { ctx: Context; snapshot: Snapshot; width: number }) {
  const p = () => palette(props.ctx)
  const usage = () => props.snapshot.accountUsage
  const rows = () =>
    (usage()?.models ?? []).slice(0, 50).map((model) => ({
      label: model.model,
      requests: model.requests,
      tokens: model.tokens,
      costUsd: model.costUsd,
    }))
  const hidden = () => Math.max(0, (usage()?.models.length ?? 0) - rows().length)

  return (
    <box flexDirection="column" marginTop={1}>
      <text fg={p().accent}>Models · OpenRouter account (current month, UTC)</text>
      <Show
        when={usage()}
        fallback={
          <text fg={p().muted} wrapMode="word">
            {props.snapshot.errors.analytics ?? ANALYTICS_HINT}
          </text>
        }
      >
        {(data) => (
          <>
            <text fg={p().muted} wrapMode="word">
              {formatUsd(data().totals.costUsd)} · {formatNumber(data().totals.requests)} request(s) ·{" "}
              {formatTokens(data().totals.tokens)} tokens
              {data().totals.byokUsd > 0 ? ` · including ${formatUsd(data().totals.byokUsd)} BYOK` : ""}
            </text>
            <Show
              when={rows().length > 0}
              fallback={
                <text fg={p().faint} marginTop={1}>
                  No account spend recorded for this period.
                </text>
              }
            >
              <box marginTop={1}>
                <UsageTable ctx={props.ctx} rows={rows()} totalCost={data().totals.costUsd} width={props.width} />
              </box>
              <Show when={hidden() > 0}>
                <text fg={p().faint}>
                  … and {hidden()} more model(s). See the openrouter_usage tool for the full list.
                </text>
              </Show>
              <Show when={data().truncated}>
                <text fg={p().warning}>⚠ Analytics response truncated by OpenRouter.</text>
              </Show>
            </Show>
          </>
        )}
      </Show>
    </box>
  )
}

function Banners(props: { ctx: Context; state: TuiViewState; snapshot: Snapshot }) {
  const p = () => palette(props.ctx)
  const snapshot = () => props.snapshot
  const noKey = () => !snapshot().source.hasApiKey && !snapshot().source.hasManagementKey
  return (
    <box flexDirection="column" gap={1}>
      <Show when={props.state.error}>
        {(error) => (
          <box border={["left"]} borderColor={p().error} paddingLeft={1}>
            <text fg={p().error} wrapMode="word">
              {error()}
            </text>
          </box>
        )}
      </Show>
      <Show when={noKey()}>
        <box border={["left"]} borderColor={p().warning} paddingLeft={1} flexDirection="column">
          <text fg={p().warning} wrapMode="word">
            No OpenRouter key detected.
          </text>
          <text fg={p().muted} wrapMode="word">
            Configure the OpenRouter provider in OpenCode, or set OPENROUTER_API_KEY (and optionally
            OPENROUTER_MANAGEMENT_KEY for account balance and account per-model usage).
          </text>
        </box>
      </Show>
      <Show when={!noKey() && firstError(snapshot())}>
        {(error) => (
          <box border={["left"]} borderColor={p().warning} paddingLeft={1}>
            <text fg={p().warning} wrapMode="word">
              {error()}
            </text>
          </box>
        )}
      </Show>
    </box>
  )
}

export function DashboardPanel(props: {
  ctx: Context
  state: TuiViewState
  threshold: number
  refresh: () => void
  panel: PanelInput
}) {
  const p = () => palette(props.ctx)
  const wide = () => props.panel.width >= 76

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      gap={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" flexShrink={0}>
        <box flexDirection="row" gap={1}>
          <text fg={p().accent}>◆ OpenRouter</text>
          <text fg={p().muted}>credit & usage</text>
        </box>
        <text fg={p().faint}>
          {props.state.refreshing
            ? "refreshing…"
            : props.state.snapshot?.fetchedOkAt
              ? `refreshed ${formatRelativeTime(props.state.snapshot.fetchedOkAt)}`
              : props.state.loading
                ? "loading…"
                : "never refreshed"}
        </text>
      </box>

      <Show
        when={props.state.snapshot}
        fallback={
          <box flexDirection="column" flexGrow={1} paddingTop={1}>
            <Show
              when={props.state.error}
              fallback={<text fg={p().muted}>Loading OpenRouter data…</text>}
            >
              {(error) => (
                <box flexDirection="column" gap={1}>
                  <text fg={p().error} wrapMode="word">
                    {error()}
                  </text>
                  <text fg={p().muted}>Press r to retry.</text>
                </box>
              )}
            </Show>
          </box>
        }
      >
        {(snapshot) => (
          <scrollbox flexGrow={1} width="100%" focused={props.panel.focused}>
            <box flexDirection="column" paddingRight={1} paddingBottom={1}>
              <Banners ctx={props.ctx} state={props.state} snapshot={snapshot()} />
              <CreditsSection
                ctx={props.ctx}
                snapshot={snapshot()}
                threshold={props.threshold}
                wide={wide()}
              />
              <OrchestratorSection ctx={props.ctx} snapshot={snapshot()} width={props.panel.width} />
              <PromosSection ctx={props.ctx} snapshot={snapshot()} width={props.panel.width} />
              <LocalModelsSection ctx={props.ctx} snapshot={snapshot()} width={props.panel.width} />
              <AccountModelsSection ctx={props.ctx} snapshot={snapshot()} width={props.panel.width} />
              <box flexDirection="column" marginTop={1} gap={0}>
                <text fg={p().faint} wrapMode="word">
                  Source: {snapshot().source.baseUrl} · {keyOriginLabel(snapshot().source.keyOrigin)}
                  {snapshot().source.hasManagementKey ? " · management key configured" : ""}
                </text>
                <text fg={p().faint} wrapMode="word">
                  {snapshot().fetchedOkAt
                    ? `Last refresh: ${formatDateTime(snapshot().fetchedOkAt!)} · ${backfillLabel(
                        snapshot().local.backfill,
                      )}`
                    : `No successful refresh yet · ${backfillLabel(snapshot().local.backfill)}`}
                </text>
              </box>
            </box>
          </scrollbox>
        )}
      </Show>

      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text fg={p().faint}>[r] refresh · [f] fullscreen · Esc close</text>
      </box>
    </box>
  )
}
