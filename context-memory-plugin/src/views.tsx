import { For, Show } from "solid-js"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import type { SessionContextUsageBucket, SessionContextUsageInfo, SessionStatsModelUsage } from "@opencode/client"
import {
  SORT_LABELS,
  bucketLabel,
  cacheTokens,
  compactionRatio,
  contextLimit,
  contextRatio,
  contextTone,
  contextUsedTokens,
  formatBytes,
  formatCost,
  formatDateTime,
  formatPercent,
  formatRelativeTime,
  formatTokens,
  instructionPreview,
  memoryBuckets,
  memoryRatio,
  memoryTokens,
  modelRefFullLabel,
  modelShare,
  promptPartGroups,
  progressBar,
  sortedBuckets,
  sortedModels,
  topBucketItems,
  totalTokens,
  truncate,
} from "./format.ts"
import type { TuiViewState } from "./types.ts"

export const PANEL_NAME = "context-memory.dashboard"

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

function toneColor(tone: ReturnType<typeof contextTone>, p: Palette) {
  if (tone === "danger") return p.error
  if (tone === "warn") return p.warning
  return p.success
}

function errorText(error: string | null | undefined): string {
  return error ?? ""
}

function usageFor(props: { state: TuiViewState; sessionID?: string }): SessionContextUsageInfo | null {
  const state = props.state
  if (!state.usage) return null
  if (props.sessionID && state.sessionID && props.sessionID !== state.sessionID) return null
  return state.usage
}

function sessionFor(ctx: Context, state: TuiViewState, sessionID?: string) {
  const id = sessionID ?? state.sessionID
  if (!id) return undefined
  try {
    return ctx.data.session.get(id)
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Prompt footer status: "CTX 13 % · MÉM 38k"
// ---------------------------------------------------------------------------

export function ContextFooterStatus(props: { ctx: Context; state: TuiViewState; sessionID?: string }) {
  const p = () => palette(props.ctx)
  const usage = () => usageFor({ state: props.state, sessionID: props.sessionID })
  return (
    <Show when={usage()}>
      {(u) => (
        <text fg={toneColor(contextTone(contextRatio(u())), p())}>
          {`CTX ${formatPercent(contextRatio(u()))} · MÉM ${formatTokens(memoryTokens(u()))}`}
        </text>
      )}
    </Show>
  )
}

// ---------------------------------------------------------------------------
// Sidebar card
// ---------------------------------------------------------------------------

export function ContextSidebar(props: { ctx: Context; state: TuiViewState; sessionID?: string }) {
  const p = () => palette(props.ctx)
  const usage = () => usageFor({ state: props.state, sessionID: props.sessionID })
  const session = () => sessionFor(props.ctx, props.state, props.sessionID)
  const models = () => sortedModels(props.state.stats, props.state.sortMode)
  const topModel = () => models()[0]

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
        <text fg={p().accent}>◆ Contexte & mémoire</text>
        <Show when={usage()}>{(u) => <text fg={p().text}>{formatPercent(contextRatio(u()))}</text>}</Show>
      </box>

      <Show
        when={usage()}
        fallback={
          <text fg={p().muted} marginTop={1} wrapMode="word">
            {props.state.loading
              ? "Chargement du contexte…"
              : props.state.error
                ? "Contexte indisponible"
                : "Aucune session active"}
          </text>
        }
      >
        {(u) => (
          <>
            <Show when={session()?.title}>
              {(title) => (
                <text fg={p().muted} marginTop={1} wrapMode="none" truncate>
                  {title()}
                </text>
              )}
            </Show>
            <box flexDirection="row" gap={1} marginTop={0}>
              <text fg={toneColor(contextTone(contextRatio(u())), p())}>{progressBar(contextRatio(u()), 16)}</text>
              <text fg={p().text}>{formatPercent(contextRatio(u()))}</text>
            </box>
            <text fg={p().muted} wrapMode="none" truncate>
              {formatTokens(contextUsedTokens(u()))} / {formatTokens(contextLimit(u()))} tokens · {u().steps.length} étape(s)
            </text>
            <text fg={p().text} wrapMode="none" truncate>
              Mémoire {formatTokens(memoryTokens(u()))} ({formatPercent(memoryRatio(u()))}) · {props.state.instructions.length} instr.
            </text>
            <text fg={p().muted} wrapMode="none" truncate>
              Cache lu {formatTokens(u().cache?.session?.cacheRead ?? 0)} · {u().cache?.misses ?? 0} échec(s)
            </text>
            <Show when={u().compacted || (u().window?.compactionTrigger ?? 0) > 0}>
              <text fg={u().compacted ? p().warning : p().faint} wrapMode="none" truncate>
                {u().compacted
                  ? `Compactée ${u().compactionCount}×`
                  : `Compaction à ${formatPercent(compactionRatio(u()))} du seuil`}
              </text>
            </Show>
            <Show when={topModel()} fallback={<text fg={p().faint}>Aucun compteur modèle</text>}>
              {(entry) => (
                <text fg={p().accent} wrapMode="none" truncate>
                  Top modèle {modelRefFullLabel(entry().model)} · {entry().steps} étapes
                </text>
              )}
            </Show>
            <Show when={models().length > 1}>
              <text fg={p().faint} wrapMode="none" truncate>
                {models().length} modèles actifs · tri {SORT_LABELS[props.state.sortMode]}
              </text>
            </Show>
            <text fg={p().faint} marginTop={1}>
              /contexte · r actualiser
            </text>
          </>
        )}
      </Show>
    </box>
  )
}

// ---------------------------------------------------------------------------
// Dashboard sections
// ---------------------------------------------------------------------------

function ContextCard(props: { ctx: Context; usage: SessionContextUsageInfo; wide: boolean }) {
  const p = () => palette(props.ctx)
  const u = () => props.usage
  const ratio = () => contextRatio(u())
  const tone = () => contextTone(ratio())
  const window = () => u().window

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={tone() === "ok" ? p().border : toneColor(tone(), p())}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Contexte</text>
        <text fg={p().muted}>
          source {u().prompt?.source === "live" ? "mesurée" : "estimée"} · {u().steps.length} étape(s)
        </text>
      </box>

      <box flexDirection="row" gap={1} alignItems="center" marginTop={0}>
        <text fg={toneColor(tone(), p())}>{progressBar(ratio(), props.wide ? 34 : 20)}</text>
        <text fg={p().text}>{formatPercent(ratio())}</text>
      </box>
      <text fg={p().text}>
        {formatTokens(contextUsedTokens(u()))} / {formatTokens(contextLimit(u()))} tokens
        {u().compacted ? ` · compactée ${u().compactionCount}×` : ""}
      </text>

      <Show when={window()}>
        {(w) => (
          <>
            <Show when={w().compactionTrigger}>
              {(trigger) => (
                <text fg={p().muted} wrapMode="word">
                  Compaction auto à {formatTokens(trigger())} ({formatPercent(compactionRatio(u()))} du seuil) · réserve{" "}
                  {formatTokens(w().reserve ?? 0)}
                </text>
              )}
            </Show>
            <Show when={w().model}>
              {(model) => (
                <text fg={p().muted} wrapMode="word">
                  Modèle : {modelRefFullLabel(model())}
                </text>
              )}
            </Show>
            <text fg={p().faint} wrapMode="word">
              Mesuré {formatTokens(w().measured)} · estimé {formatTokens(u().estimatedTotal)} · dernier appel : sortie{" "}
              {formatTokens(w().lastOutput)} · raisonnement {formatTokens(w().lastReasoning)}
            </text>
          </>
        )}
      </Show>
    </box>
  )
}

function CacheCard(props: { ctx: Context; usage: SessionContextUsageInfo; state: TuiViewState }) {
  const p = () => palette(props.ctx)
  const u = () => props.usage
  const session = () => sessionFor(props.ctx, props.state)
  const running = () => {
    const id = props.state.sessionID
    if (!id) return false
    try {
      return props.ctx.data.session.status(id) === "running"
    } catch {
      return false
    }
  }
  const cache = () => u().cache

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Cache & session</text>
        <Show when={session()}>
          {(s) => (
            <text fg={p().muted} wrapMode="none" truncate>
              {running() ? "en cours" : "inactive"} · {formatTokens(totalTokens(s().tokens))} tokens ·{" "}
              {formatCost(s().cost)}
            </text>
          )}
        </Show>
      </box>

      <Show when={cache()}>
        {(c) => (
          <>
            <text fg={p().text} wrapMode="word">
              Dernier appel : entrée {formatTokens(c().last?.input ?? 0)} · lu {formatTokens(c().last?.cacheRead ?? 0)} · écrit{" "}
              {formatTokens(c().last?.cacheWrite ?? 0)}
            </text>
            <text fg={p().text} wrapMode="word">
              Session : entrée {formatTokens(c().session?.input ?? 0)} · lu {formatTokens(c().session?.cacheRead ?? 0)} · écrit{" "}
              {formatTokens(c().session?.cacheWrite ?? 0)}
            </text>
            <text fg={p().muted} wrapMode="word">
              Échecs de cache : {c().misses ?? 0} · médias : {u().media?.count ?? 0} ({formatBytes(u().media?.bytes ?? 0)})
            </text>
          </>
        )}
      </Show>
    </box>
  )
}

function MemoryCard(props: { ctx: Context; usage: SessionContextUsageInfo; state: TuiViewState; wide: boolean }) {
  const p = () => palette(props.ctx)
  const u = () => props.usage
  const buckets = () => memoryBuckets(u())
  const memoryTotal = () => memoryTokens(u())
  const instructions = () => props.state.instructions
  const shownInstructions = () => (props.state.showDetails ? instructions() : instructions().slice(0, 4))
  const bucketShare = (bucket: SessionContextUsageBucket) => {
    const total = memoryTotal()
    return total > 0 ? bucket.tokens / total : 0
  }

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Mémoire & instructions</text>
        <text fg={p().text}>
          {formatTokens(memoryTotal())} ({formatPercent(memoryRatio(u()))} du contexte)
        </text>
      </box>

      <text fg={p().muted} wrapMode="word">
        Empreinte persistante du prompt : prompt système, outils, skills, MCP et AGENTS.md.
      </text>

      <Show when={buckets().length > 0}>
        <box flexDirection="column" marginTop={1}>
          <For each={buckets()}>
            {(bucket) => (
              <box flexDirection="column">
                <box flexDirection="row" gap={1} alignItems="center">
                  <text fg={p().text} width={props.wide ? 22 : 18} wrapMode="none" truncate>
                    {bucketLabel(bucket.id)}
                  </text>
                  <text fg={p().accentBright}>{progressBar(bucketShare(bucket), props.wide ? 16 : 10)}</text>
                  <text fg={p().text} width={8} textAlign="right">
                    {formatTokens(bucket.tokens)}
                  </text>
                  <text fg={p().muted} width={13} textAlign="right">
                    {formatPercent(memoryTotal() > 0 ? bucket.tokens / memoryTotal() : 0)}
                  </text>
                  <Show when={props.state.showDetails && bucket.items.length > 0}>
                    <text fg={p().faint} flexGrow={1} wrapMode="none" truncate>
                      {truncate(bucket.items[0]!.label, 48)}
                    </text>
                  </Show>
                </box>
              </box>
            )}
          </For>
        </box>
      </Show>

      <box flexDirection="column" marginTop={1}>
        <text fg={p().text}>
          Instructions persistantes : {instructions().length} entrée(s)
        </text>
        <Show
          when={instructions().length > 0}
          fallback={
            <text fg={p().faint} wrapMode="word">
              Aucune entrée personnalisée pour cette session (AGENTS.md et instructions configurées sont comptés ci-dessus).
            </text>
          }
        >
          <For each={shownInstructions()}>
            {(entry) => (
              <box flexDirection="row" gap={1}>
                <text fg={p().accent} wrapMode="none">
                  {truncate(entry.key, 28)}
                </text>
                <text fg={p().muted} flexGrow={1} wrapMode="none" truncate>
                  {instructionPreview(entry, 72)}
                </text>
              </box>
            )}
          </For>
          <Show when={instructions().length > shownInstructions().length}>
            <text fg={p().faint}>
              … {instructions().length - shownInstructions().length} autre(s) entrée(s) — [c] pour tout afficher
            </text>
          </Show>
        </Show>
      </box>
    </box>
  )
}

function BreakdownCard(props: { ctx: Context; usage: SessionContextUsageInfo; state: TuiViewState; wide: boolean }) {
  const p = () => palette(props.ctx)
  const u = () => props.usage
  const used = () => contextUsedTokens(u())
  const buckets = () => sortedBuckets(u())

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Répartition du contexte</text>
        <text fg={p().muted}>{buckets().length} catégorie(s)</text>
      </box>

      <Show
        when={buckets().length > 0}
        fallback={<text fg={p().muted}>Aucune donnée de répartition pour cette session.</text>}
      >
        <box flexDirection="column" marginTop={0}>
          <For each={buckets()}>
            {(bucket) => {
              const share = () => (used() > 0 ? bucket.tokens / used() : 0)
              const items = () => topBucketItems(bucket, 4)
              return (
                <box flexDirection="column">
                  <box flexDirection="row" gap={1} alignItems="center">
                    <text fg={p().text} width={props.wide ? 20 : 16} wrapMode="none" truncate>
                      {bucketLabel(bucket.id)}
                    </text>
                    <text fg={p().accent}>{progressBar(share(), props.wide ? 18 : 10)}</text>
                    <text fg={p().text} width={8} textAlign="right">
                      {formatTokens(bucket.tokens)}
                    </text>
                    <text fg={p().muted} width={6} textAlign="right">
                      {formatPercent(share())}
                    </text>
                    <text fg={p().faint} flexGrow={1} wrapMode="none" truncate>
                      {bucket.count > 1 ? `${bucket.count} éléments` : ""}
                    </text>
                  </box>
                  <Show when={props.state.showDetails && items().length > 0}>
                    <For each={items()}>
                      {(item) => (
                        <text fg={p().faint} paddingLeft={2} wrapMode="none" truncate>
                          • {item.label} — {formatTokens(item.tokens)}
                        </text>
                      )}
                    </For>
                  </Show>
                </box>
              )
            }}
          </For>
        </box>
      </Show>
    </box>
  )
}

function PromptCard(props: { ctx: Context; usage: SessionContextUsageInfo; state: TuiViewState; wide: boolean }) {
  const p = () => palette(props.ctx)
  const u = () => props.usage
  const used = () => contextUsedTokens(u())
  const groups = () => promptPartGroups(u())

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Prompt système & outils</text>
        <text fg={p().muted}>
          source {u().prompt?.source === "live" ? "live" : "estimée"}
        </text>
      </box>

      <For each={groups()}>
        {(group) => (
          <box flexDirection="column" marginTop={0}>
            <box flexDirection="row" gap={1} alignItems="center">
              <text fg={p().text} width={props.wide ? 18 : 15} wrapMode="none" truncate>
                {group.label}
              </text>
              <text fg={p().accentBright}>
                {progressBar(used() > 0 ? group.tokens / used() : 0, props.wide ? 14 : 8)}
              </text>
              <text fg={p().text} width={8} textAlign="right">
                {formatTokens(group.tokens)}
              </text>
              <text fg={p().muted} width={6} textAlign="right">
                {formatPercent(used() > 0 ? group.tokens / used() : 0)}
              </text>
              <text fg={p().faint} flexGrow={1} wrapMode="none" truncate>
                {group.count} élément(s)
              </text>
            </box>
            <Show when={props.state.showDetails}>
              <For each={group.parts}>
                {(part) => (
                  <box flexDirection="row" gap={1}>
                    <text fg={p().muted} paddingLeft={2} flexGrow={1} wrapMode="none" truncate>
                      {`${part.label} (${part.source})`}
                    </text>
                    <text fg={p().text} width={8} textAlign="right">
                      {formatTokens(part.tokens)}
                    </text>
                    <text fg={p().faint} width={9} textAlign="right">
                      {formatTokens(part.chars)} car.
                    </text>
                  </box>
                )}
              </For>
            </Show>
          </box>
        )}
      </For>
    </box>
  )
}

function ModelRow(props: { ctx: Context; entry: SessionStatsModelUsage; models: SessionStatsModelUsage[]; mode: TuiViewState["sortMode"]; wide: boolean }) {
  const p = () => palette(props.ctx)
  const entry = () => props.entry
  const share = () => modelShare(entry(), props.models, props.mode)
  const tokens = () => entry().tokens

  return (
    <box flexDirection="column">
      <Show
        when={props.wide}
        fallback={
          <>
            <text fg={p().text} wrapMode="none" truncate>
              {modelRefFullLabel(entry().model)}
            </text>
            <box flexDirection="row" gap={1} alignItems="center">
              <text fg={p().accent}>{progressBar(share(), 10)}</text>
              <text fg={p().muted} flexGrow={1} wrapMode="none" truncate>
                {entry().steps} étapes · {formatTokens(totalTokens(tokens()))} tok · {formatCost(entry().cost)}
              </text>
            </box>
            <text fg={p().faint} wrapMode="none" truncate>
              entrée {formatTokens(tokens().input)} · sortie {formatTokens(tokens().output)} · raisonnement{" "}
              {formatTokens(tokens().reasoning)} · cache {formatTokens(cacheTokens(tokens()))}
            </text>
          </>
        }
      >
        <box flexDirection="row" gap={1} alignItems="center">
          <text fg={p().text} flexGrow={1} wrapMode="none" truncate>
            {modelRefFullLabel(entry().model)}
          </text>
          <text fg={p().muted} width={12} textAlign="right" wrapMode="none">
            {entry().steps} étapes
          </text>
          <text fg={p().text} width={8} textAlign="right" wrapMode="none">
            {formatTokens(totalTokens(tokens()))}
          </text>
          <text fg={p().muted} width={9} textAlign="right" wrapMode="none">
            {formatCost(entry().cost)}
          </text>
        </box>
        <box flexDirection="row" gap={1} alignItems="center">
          <text fg={p().accent}>{progressBar(share(), 18)}</text>
          <text fg={p().faint} flexGrow={1} wrapMode="none" truncate>
            entrée {formatTokens(tokens().input)} · sortie {formatTokens(tokens().output)} · raisonnement{" "}
            {formatTokens(tokens().reasoning)} · cache {formatTokens(cacheTokens(tokens()))}
          </text>
        </box>
      </Show>
    </box>
  )
}

function ModelCountersSection(props: { ctx: Context; state: TuiViewState; wide: boolean }) {
  const p = () => palette(props.ctx)
  const models = () => sortedModels(props.state.stats, props.state.sortMode)
  const shown = () => (props.state.showDetails ? models() : models().slice(0, 12))
  const hidden = () => Math.max(0, models().length - shown().length)
  const stats = () => props.state.stats

  return (
    <box
      flexDirection="column"
      border={true}
      borderColor={p().border}
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
    >
      <box flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
        <text fg={p().accent}>Compteurs par modèle</text>
        <text fg={p().muted}>
          tri : {SORT_LABELS[props.state.sortMode]} · {models().length} modèle(s)
        </text>
      </box>

      <Show
        when={stats()}
        fallback={
          <Show
            when={props.state.statsError}
            fallback={<text fg={p().muted}>Chargement des compteurs par modèle…</text>}
          >
            {(error) => (
              <text fg={p().warning} wrapMode="word">
                {errorText(error())}
              </text>
            )}
          </Show>
        }
      >
        {(s) => (
          <>
            <text fg={p().muted} wrapMode="word">
              {s().sessions} session(s) · {s().steps} étapes · {s().prompts} prompts · {formatTokens(totalTokens(s().tokens))}{" "}
              tokens · {formatCost(s().cost)}
              {props.wide && !props.state.showDetails ? " · [c] tout afficher" : ""}
            </text>
            <Show
              when={models().length > 0}
              fallback={<text fg={p().muted}>Aucun modèle utilisé pour l'instant.</text>}
            >
              <box flexDirection="column" marginTop={0} gap={0}>
                <For each={shown()}>
                  {(entry) => (
                    <ModelRow
                      ctx={props.ctx}
                      entry={entry}
                      models={models()}
                      mode={props.state.sortMode}
                      wide={props.wide}
                    />
                  )}
                </For>
              </box>
              <Show when={hidden() > 0}>
                <text fg={p().faint}>
                  … {hidden()} autre(s) modèle(s) — [c] pour tout afficher
                </text>
              </Show>
            </Show>
          </>
        )}
      </Show>
    </box>
  )
}

export function DashboardPanel(props: { ctx: Context; state: TuiViewState; panel: PanelInput }) {
  const p = () => palette(props.ctx)
  const wide = () => props.panel.width >= 82
  const usage = () => props.state.usage
  const session = () => sessionFor(props.ctx, props.state, props.panel.sessionID)

  const footerText = () => {
    const sort = SORT_LABELS[props.state.sortMode]
    const details = props.state.showDetails ? "masquer les détails" : "afficher les détails"
    if (props.panel.width >= 110) {
      return `[r] actualiser · [f] plein écran · [s] tri modèles : ${sort} · [c] ${details} · Échap fermer`
    }
    if (props.panel.width >= 84) {
      return `[r] actualiser · [f] plein écran · [s] tri : ${sort} · [c] détails · Échap fermer`
    }
    if (props.panel.width >= 58) return "[r] actualiser · [s] tri · [c] détails · Échap fermer"
    return "[r] actualiser · Échap fermer"
  }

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
          <text fg={p().accent}>◆ Contexte & mémoire</text>
          <Show when={props.panel.width >= 74 && (session()?.title || props.state.sessionID)}>
            <text fg={p().faint} wrapMode="none" truncate>
              · {truncate(session()?.title ?? props.state.sessionID ?? "", Math.max(10, props.panel.width - 48))}
            </text>
          </Show>
        </box>
        <text fg={p().faint}>
          {props.state.refreshing
            ? "actualisation…"
            : props.state.fetchedAt
              ? `actualisé ${formatRelativeTime(props.state.fetchedAt)}`
              : props.state.loading
                ? "chargement…"
                : ""}
        </text>
      </box>

      <scrollbox flexGrow={1} width="100%" focused={props.panel.focused}>
        <box flexDirection="column" paddingRight={1} paddingBottom={1}>
          <Show when={props.state.error && usage() ? props.state.error : null}>
            {(error) => (
              <box border={["left"]} borderColor={p().error} paddingLeft={1} marginTop={1}>
                <text fg={p().error} wrapMode="word">
                  {errorText(error())}
                </text>
              </box>
            )}
          </Show>

          <Show
            when={usage()}
            fallback={
              <box flexDirection="column" paddingTop={1} gap={1}>
                <Show
                  when={props.state.loading}
                  fallback={
                    <Show
                      when={props.state.error}
                      fallback={
                        <text fg={p().muted}>
                          Aucune session active. Ouvrez une session puis lancez /contexte pour voir l'état du contexte et de
                          la mémoire.
                        </text>
                      }
                    >
                      {(error) => (
                        <box flexDirection="column" gap={1}>
                          <text fg={p().error} wrapMode="word">
                            {errorText(error())}
                          </text>
                          <text fg={p().muted}>Appuyez sur r pour réessayer.</text>
                        </box>
                      )}
                    </Show>
                  }
                >
                  <text fg={p().muted}>Chargement du contexte et de la mémoire…</text>
                </Show>
              </box>
            }
          >
            {(u) => (
              <>
                <ContextCard ctx={props.ctx} usage={u()} wide={wide()} />
                <CacheCard ctx={props.ctx} usage={u()} state={props.state} />
                <MemoryCard ctx={props.ctx} usage={u()} state={props.state} wide={wide()} />
                <ModelCountersSection ctx={props.ctx} state={props.state} wide={wide()} />
                <BreakdownCard ctx={props.ctx} usage={u()} state={props.state} wide={wide()} />
                <PromptCard ctx={props.ctx} usage={u()} state={props.state} wide={wide()} />
              </>
            )}
          </Show>

          <Show when={!usage()}>
            <ModelCountersSection ctx={props.ctx} state={props.state} wide={wide()} />
          </Show>

          <box flexDirection="column" marginTop={1} gap={0}>
            <text fg={p().faint} wrapMode="word">
              Source : contexte et instructions de la session via l'API OpenCode · compteurs par modèle sur toutes les
              sessions.
            </text>
            <Show when={props.state.fetchedAt}>
              {(fetchedAt) => (
                <text fg={p().faint} wrapMode="word">
                  Dernière actualisation : {formatDateTime(fetchedAt())}
                </text>
              )}
            </Show>
          </box>
        </box>
      </scrollbox>

      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text fg={p().faint} wrapMode="none">
          {footerText()}
        </text>
      </box>
    </box>
  )
}
