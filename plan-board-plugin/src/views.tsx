import { For, Show } from "solid-js"
import type { Context, PanelInput } from "@opencode/plugin/tui/context"
import { activeTasks, groupByPhase } from "./plan.ts"
import {
  agentBadges,
  agentSummaryText,
  formatDateTime,
  formatPercent,
  formatRelativeTime,
  priorityLabel,
  progressBar,
  statusMarker,
  taskAgentsShort,
} from "./format.ts"
import type { PlanSnapshot, PlanStatus, PlanTask } from "./types.ts"

export interface TuiViewState {
  snapshot: PlanSnapshot | null
  loading: boolean
  refreshing: boolean
  error: string | null
  /** When false the panel hides done/cancelled tasks (toggled with c). */
  showDone: boolean
}

export const PANEL_NAME = "devplan.dashboard"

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

function statusColor(status: PlanStatus, p: Palette) {
  switch (status) {
    case "in_progress":
      return p.info
    case "blocked":
      return p.error
    case "done":
      return p.success
    case "cancelled":
      return p.faint
    default:
      return p.muted
  }
}

function titleColor(status: PlanStatus, p: Palette) {
  if (status === "done") return p.muted
  if (status === "cancelled") return p.faint
  return p.text
}

function progressColor(snapshot: PlanSnapshot, p: Palette) {
  const stats = snapshot.stats
  if (stats.effectiveTotal > 0 && stats.progress >= 1) return p.success
  if (stats.blocked > 0) return p.warning
  return p.accent
}

function errorText(error: string | null): string {
  return error ?? ""
}

// ---------------------------------------------------------------------------
// Home footer status: "PLAN 2/5"
// ---------------------------------------------------------------------------

export function PlanFooter(props: { ctx: Context; state: TuiViewState }) {
  const snapshot = () => props.state.snapshot
  const tone = () => {
    const snap = snapshot()
    if (!snap) return palette(props.ctx).faint
    const p = palette(props.ctx)
    if (snap.stats.blocked > 0) return p.warning
    if (snap.stats.effectiveTotal > 0 && snap.stats.progress >= 1) return p.success
    return p.accent
  }
  return (
    <Show when={snapshot()?.hasPlan}>
      <text fg={tone()}>{`PLAN ${snapshot()!.stats.done}/${snapshot()!.stats.effectiveTotal}`}</text>
    </Show>
  )
}

// ---------------------------------------------------------------------------
// Sidebar card
// ---------------------------------------------------------------------------

export function PlanSidebar(props: { ctx: Context; state: TuiViewState }) {
  const p = () => palette(props.ctx)
  const snapshot = () => props.state.snapshot
  const plan = () => snapshot()?.plan ?? null
  const items = () => (plan() ? activeTasks(plan()!.tasks, 3) : [])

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
        <text fg={p().accent}>◆ Plan de développement</text>
        <Show when={snapshot()?.hasPlan} fallback={<text fg={p().faint}></text>}>
          <text fg={p().text}>{formatPercent(snapshot()!.stats.progress)}</text>
        </Show>
      </box>

      <Show
        when={snapshot()}
        fallback={
          <text fg={p().muted} marginTop={1} wrapMode="word">
            {props.state.loading
              ? "Chargement du plan…"
              : props.state.error
                ? "Plan indisponible"
                : "Aucun plan"}
          </text>
        }
      >
        {(snap) => (
          <Show
            when={snap().hasPlan && plan()}
            fallback={
              <text fg={p().muted} marginTop={1} wrapMode="word">
                Aucun plan pour ce projet · /plan
              </text>
            }
          >
            <text fg={p().muted} marginTop={1} wrapMode="none" truncate>
              {plan()!.title}
            </text>
            <box flexDirection="row" gap={1} marginTop={0}>
              <text fg={progressColor(snap(), p())}>{progressBar(snap().stats.progress, 16)}</text>
              <text fg={p().text}>{formatPercent(snap().stats.progress)}</text>
            </box>
            <text fg={p().muted} wrapMode="none" truncate>
              {snap().stats.done}/{snap().stats.effectiveTotal} terminés · {snap().stats.inProgress} en cours
              {snap().stats.blocked > 0 ? ` · ${snap().stats.blocked} bloqué(s)` : ""}
            </text>

            <box flexDirection="column" marginTop={1}>
              <Show
                when={items().length > 0}
                fallback={
                  <text fg={p().success}>
                    {snap().stats.effectiveTotal > 0 ? "Tout est terminé ✓" : "Aucune tâche active"}
                  </text>
                }
              >
                <For each={items()}>
                  {(task) => (
                    <box flexDirection="row" gap={1}>
                      <text fg={statusColor(task.status, p())}>{statusMarker(task.status)}</text>
                      <text fg={titleColor(task.status, p())} flexGrow={1} wrapMode="none" truncate>
                        {task.title}
                      </text>
                      <Show when={task.agents.length > 0}>
                        <text fg={p().accent} width={13} textAlign="right" wrapMode="none" truncate>
                          {taskAgentsShort(task.agents, 12)}
                        </text>
                      </Show>
                    </box>
                  )}
                </For>
              </Show>
            </box>

            <text fg={p().faint} marginTop={1}>
              /plan · r actualiser
            </text>
          </Show>
        )}
      </Show>
    </box>
  )
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function ProgressCard(props: { ctx: Context; snapshot: PlanSnapshot; wide: boolean }) {
  const p = () => palette(props.ctx)
  const stats = () => props.snapshot.stats
  const barWidth = () => (props.wide ? 28 : 16)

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
        <box flexDirection="row" gap={1} alignItems="center">
          <text fg={progressColor(props.snapshot, p())}>{progressBar(stats().progress, barWidth())}</text>
          <text fg={p().text}>{formatPercent(stats().progress)}</text>
        </box>
        <text fg={p().muted}>
          {stats().done}/{stats().effectiveTotal} terminés
        </text>
      </box>
      <Show
        when={props.wide}
        fallback={
          <box flexDirection="column">
            <box flexDirection="row" gap={2}>
              <text fg={stats().inProgress > 0 ? p().info : p().faint}>En cours {stats().inProgress}</text>
              <text fg={stats().todo > 0 ? p().muted : p().faint}>À faire {stats().todo}</text>
              <text fg={stats().blocked > 0 ? p().error : p().faint}>Bloqué {stats().blocked}</text>
            </box>
            <box flexDirection="row" gap={2}>
              <text fg={stats().done > 0 ? p().success : p().faint}>Terminé {stats().done}</text>
              <Show when={stats().cancelled > 0}>
                <text fg={p().faint}>Annulé {stats().cancelled}</text>
              </Show>
            </box>
          </box>
        }
      >
        <box flexDirection="row" gap={2}>
          <text fg={stats().inProgress > 0 ? p().info : p().faint}>En cours {stats().inProgress}</text>
          <text fg={stats().todo > 0 ? p().muted : p().faint}>À faire {stats().todo}</text>
          <text fg={stats().blocked > 0 ? p().error : p().faint}>Bloqué {stats().blocked}</text>
          <text fg={stats().done > 0 ? p().success : p().faint}>Terminé {stats().done}</text>
          <Show when={stats().cancelled > 0}>
            <text fg={p().faint}>Annulé {stats().cancelled}</text>
          </Show>
        </box>
      </Show>
    </box>
  )
}

function TaskRow(props: { ctx: Context; task: PlanTask; wide: boolean }) {
  const p = () => palette(props.ctx)
  const task = () => props.task
  const detail = () => {
    const bits: string[] = []
    if (task().priority === "high" || task().priority === "medium") {
      bits.push(`priorité ${priorityLabel(task().priority)}`)
    }
    if (task().notes) bits.push(task().notes!)
    return bits.join(" — ")
  }

  return (
    <box flexDirection="column">
      <box flexDirection="row" gap={1}>
        <text fg={statusColor(task().status, p())}>{statusMarker(task().status)}</text>
        <text fg={titleColor(task().status, p())} flexGrow={1} wrapMode="word">
          {task().title}
        </text>
        <Show when={props.wide && task().agents.length > 0}>
          <text fg={p().accent} width={28} textAlign="right" wrapMode="none" truncate>
            {agentBadges(task().agents, 28)}
          </text>
        </Show>
      </box>
      <Show when={!props.wide && task().agents.length > 0}>
        <text fg={p().accent} paddingLeft={2} wrapMode="word">
          {agentBadges(task().agents, 80)}
        </text>
      </Show>
      <Show when={detail()}>
        <text fg={p().muted} paddingLeft={2} wrapMode="word">
          {detail()}
        </text>
      </Show>
    </box>
  )
}

function AgentsSection(props: { ctx: Context; snapshot: PlanSnapshot }) {
  const p = () => palette(props.ctx)
  return (
    <box flexDirection="column" marginTop={1}>
      <text fg={p().accent}>Agents</text>
      <box flexDirection="row" flexWrap="wrap" columnGap={3} rowGap={0}>
        <For each={props.snapshot.agents}>
          {(agent) => (
            <box flexDirection="row" gap={1}>
              <text fg={p().accent}>@{agent.name}</text>
              <text fg={p().muted}>{agentSummaryText(agent)}</text>
            </box>
          )}
        </For>
      </box>
    </box>
  )
}

function EmptyState(props: { ctx: Context }) {
  const p = () => palette(props.ctx)
  return (
    <box flexDirection="column" border={["left"]} borderColor={p().accent} paddingLeft={1} gap={1} marginTop={1}>
      <text fg={p().text}>Aucun plan de développement pour ce projet.</text>
      <text fg={p().muted} wrapMode="word">
        Demandez à l'agent de créer le plan : il appellera l'outil plan_update avec les tâches, leur statut et le ou les
        agents responsables. Le panneau se met à jour en direct.
      </text>
      <text fg={p().faint} wrapMode="word">
        Outils : plan_update (créer / remplacer), plan_get (relire). Exemple : « Crée le plan de développement de la
        fonctionnalité X avec les étapes, leur statut et les agents responsables. »
      </text>
      <text fg={p().accent} wrapMode="word">
        Statuts : todo · in_progress · blocked · done · cancelled
      </text>
    </box>
  )
}

export function DashboardPanel(props: { ctx: Context; state: TuiViewState; panel: PanelInput }) {
  const p = () => palette(props.ctx)
  const wide = () => props.panel.width >= 78
  const snapshot = () => props.state.snapshot
  const plan = () => snapshot()?.plan ?? null

  const visibleGroups = () => {
    const snap = snapshot()
    if (!snap?.plan) return []
    const groups = groupByPhase(snap.plan.tasks)
    if (props.state.showDone) return groups
    return groups
      .map((group) => ({
        ...group,
        tasks: group.tasks.filter((task) => task.status !== "done" && task.status !== "cancelled"),
      }))
      .filter((group) => group.tasks.length > 0)
  }

  const hiddenCount = () => {
    const snap = snapshot()
    if (!snap?.plan || props.state.showDone) return 0
    return snap.plan.tasks.filter((task) => task.status === "done" || task.status === "cancelled").length
  }

  const footerText = () => {
    if (!snapshot()?.hasPlan) return "[r] actualiser · Échap fermer"
    if (props.panel.width >= 86) {
      return `[r] actualiser · [f] plein écran · [c] ${
        props.state.showDone ? "masquer les tâches terminées" : "tout afficher"
      } · Échap fermer`
    }
    if (props.panel.width >= 64) {
      return `[r] actualiser · [f] plein écran · [c] ${props.state.showDone ? "masquer terminés" : "tout afficher"}`
    }
    return `[r] actualiser · [c] ${props.state.showDone ? "masquer terminés" : "tout afficher"}`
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
          <text fg={p().accent}>◆ Plan de développement</text>
          <Show when={props.panel.width >= 76 && plan()}>
            <text fg={p().faint} wrapMode="none" truncate>
              · {snapshot()!.project.name}
            </text>
          </Show>
        </box>
        <text fg={p().faint}>
          {props.state.refreshing
            ? "actualisation…"
            : snapshot()?.plan
              ? `actualisé ${formatRelativeTime(snapshot()!.plan!.updatedAt)}`
              : props.state.loading
                ? "chargement…"
                : ""}
        </text>
      </box>

      <Show
        when={snapshot()}
        fallback={
          <box flexDirection="column" flexGrow={1} paddingTop={1}>
            <Show
              when={props.state.error}
              fallback={<text fg={p().muted}>Chargement du plan de développement…</text>}
            >
              {(error) => (
                <box flexDirection="column" gap={1}>
                  <text fg={p().error} wrapMode="word">
                    {error()}
                  </text>
                  <text fg={p().muted}>Appuyez sur r pour réessayer.</text>
                </box>
              )}
            </Show>
          </box>
        }
      >
        {(snap) => (
          <Show
            when={snap().hasPlan && plan()}
            fallback={
              <box flexDirection="column" flexGrow={1} paddingTop={1}>
                <Show when={props.state.error}>
                  {(error) => (
                    <box border={["left"]} borderColor={p().error} paddingLeft={1} marginBottom={1}>
                      <text fg={p().error} wrapMode="word">
                        {errorText(error())}
                      </text>
                    </box>
                  )}
                </Show>
                <EmptyState ctx={props.ctx} />
              </box>
            }
          >
            <scrollbox flexGrow={1} width="100%" focused={props.panel.focused}>
              <box flexDirection="column" paddingRight={1} paddingBottom={1}>
                <Show when={props.state.error}>
                  {(error) => (
                    <box border={["left"]} borderColor={p().error} paddingLeft={1} marginBottom={1}>
                      <text fg={p().error} wrapMode="word">
                        {errorText(error())}
                      </text>
                    </box>
                  )}
                </Show>

                <box flexDirection="column">
                  <text fg={p().text} wrapMode="word">
                    {plan()!.title}
                  </text>
                  <Show when={plan()!.summary}>
                    <text fg={p().muted} wrapMode="word">
                      {plan()!.summary}
                    </text>
                  </Show>
                </box>

                <ProgressCard ctx={props.ctx} snapshot={snap()} wide={wide()} />

                <For each={visibleGroups()}>
                  {(group) => (
                    <box flexDirection="column" marginTop={1}>
                      <text fg={p().muted} wrapMode="word">
                        {group.phase
                          ? `${group.phase} · ${group.stats.done}/${group.stats.effectiveTotal} terminés`
                          : "Tâches"}
                      </text>
                      <For each={group.tasks}>{(task) => <TaskRow ctx={props.ctx} task={task} wide={wide()} />}</For>
                    </box>
                  )}
                </For>

                <Show when={visibleGroups().length === 0}>
                  <text fg={p().faint} marginTop={1}>
                    Aucune tâche à afficher avec ce filtre.
                  </text>
                </Show>

                <Show when={hiddenCount() > 0}>
                  <text fg={p().faint} marginTop={1}>
                    {hiddenCount()} tâche(s) terminée(s) ou annulée(s) masquée(s) — [c] pour tout afficher.
                  </text>
                </Show>

                <AgentsSection ctx={props.ctx} snapshot={snap()} />

                <box flexDirection="column" marginTop={1}>
                  <text fg={p().faint} wrapMode="word">
                    Dernière mise à jour : {formatDateTime(plan()!.updatedAt)}
                    {plan()!.updatedBy ? ` · par @${plan()!.updatedBy}` : ""} · projet {snap().project.name}
                  </text>
                  <text fg={p().faint} wrapMode="word">
                    Mis à jour par l'agent avec plan_update · relu avec plan_get
                  </text>
                </box>
              </box>
            </scrollbox>
          </Show>
        )}
      </Show>

      <box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text fg={p().faint} wrapMode="none">
          {footerText()}
        </text>
      </box>
    </box>
  )
}
