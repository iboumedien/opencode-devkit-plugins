import { Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Plugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import { OpenRouterCreditsRpc } from "./rpc.ts"
import { creditSummary, lowBalanceThresholdFromOptions, type OrchestratorMode, type Snapshot } from "./types.ts"
import {
  buildBalanceText,
  buildOrchestratorText,
  buildPromosText,
  buildUsageText,
  formatUsdFixed,
} from "./format.ts"
import { DashboardPanel, FooterStatus, PANEL_NAME, SidebarView, type TuiViewState } from "./views.tsx"

const LOG_PREFIX = "[openrouter.credits.tui]"
const POLL_INTERVAL_MS = 30_000

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  return "erreur inconnue"
}

export default Plugin.define({
  id: "openrouter.credits.tui",
  setup(context) {
    const rpc = context.client.rpc(OpenRouterCreditsRpc)
    const threshold = lowBalanceThresholdFromOptions(context.options as Readonly<Record<string, unknown>>)

    const [state, setState] = createStore<TuiViewState>({
      snapshot: null,
      loading: true,
      refreshing: false,
      error: null,
    })

    let disposed = false
    let lowBalanceWarned = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    // Latest slot input, used by the panel's keyboard layer (r = refresh, f = fullscreen).
    let panelInput: PanelInput | undefined

    function scheduleRetry(): void {
      if (disposed || retryTimer) return
      // The server plugin may still be loading when the TUI starts: retry quickly while we have no data.
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        if (!disposed && !state.snapshot) void load(false)
      }, 2_000)
    }

    function maybeWarnLowBalance(snapshot: Snapshot): void {
      if (threshold <= 0) return
      const remaining = creditSummary(snapshot).remaining
      if (remaining === null) return
      if (remaining <= threshold) {
        if (!lowBalanceWarned) {
          lowBalanceWarned = true
          context.ui.toast.show({
            title: "OpenRouter",
            message:
              remaining <= 0
                ? "Crédit OpenRouter épuisé."
                : `Crédit OpenRouter faible : ${formatUsdFixed(remaining)} restant.`,
            variant: "warning",
            duration: 8000,
          })
        }
      } else if (remaining > threshold * 1.25) {
        // After a top-up, allow the warning to fire again if the balance drops below the threshold.
        lowBalanceWarned = false
      }
    }

    function applySnapshot(snapshot: Snapshot): void {
      if (disposed) return
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }
      setState("snapshot", snapshot)
      setState("loading", false)
      setState("error", null)
      maybeWarnLowBalance(snapshot)
    }

    async function load(force: boolean): Promise<Snapshot | undefined> {
      try {
        const response = await rpc.snapshot({ refresh: force })
        const snapshot = (response as { snapshot?: Snapshot }).snapshot
        if (!snapshot) throw new Error("réponse vide du plugin serveur")
        applySnapshot(snapshot)
        return snapshot
      } catch (error) {
        if (!disposed) {
          setState("loading", false)
          setState(
            "error",
            `Plugin serveur OpenRouter indisponible : ${errorText(error)}. Vérifiez que le plugin est activé puis appuyez sur r.`,
          )
          scheduleRetry()
        }
        return undefined
      }
    }

    async function manualRefresh(): Promise<void> {
      if (state.refreshing) return
      setState("refreshing", true)
      try {
        const response = await rpc.snapshot({ refresh: true })
        const snapshot = (response as { snapshot?: Snapshot }).snapshot
        if (!snapshot) throw new Error("réponse vide du plugin serveur")
        applySnapshot(snapshot)
        const remaining = creditSummary(snapshot).remaining
        context.ui.toast.show({
          title: "OpenRouter",
          message:
            remaining === null
              ? "Crédit actualisé (solde indisponible)."
              : `Crédit actualisé : ${formatUsdFixed(remaining)} restant.`,
          variant: "success",
          duration: 3000,
        })
      } catch (error) {
        context.ui.toast.show({
          title: "OpenRouter",
          message: `Actualisation impossible : ${errorText(error)}`,
          variant: "error",
          duration: 5000,
        })
      } finally {
        if (!disposed) setState("refreshing", false)
      }
    }

    async function configureOrchestrator(patch: { enabled?: boolean; mode?: OrchestratorMode }): Promise<void> {
      try {
        const response = await rpc.configureOrchestrator(patch)
        const snapshot = (response as { snapshot?: Snapshot }).snapshot
        if (!snapshot) throw new Error("réponse vide du plugin serveur")
        applySnapshot(snapshot)
        const orchestrator = snapshot.orchestrator
        const message = orchestrator
          ? orchestrator.enabled
            ? `Orchestrateur activé · mode ${orchestrator.mode === "promo" ? "promo (la moins chère en promotion)" : "éco (la moins chère)"}.`
            : "Orchestrateur désactivé : votre modèle sélectionné est conservé."
          : "Orchestrateur mis à jour."
        context.ui.toast.show({ title: "OpenRouter", message, variant: "success", duration: 3500 })
      } catch (error) {
        context.ui.toast.show({
          title: "OpenRouter",
          message: `Orchestrateur non modifié : ${errorText(error)}`,
          variant: "error",
          duration: 5000,
        })
      }
    }

    function openDashboard(): void {
      if (context.ui.panel.open(PANEL_NAME, { presentation: "panel" })) return
      const snapshot = state.snapshot
      if (!snapshot) {
        void context.ui.dialog.alert({
          title: "OpenRouter",
          message:
            state.error ??
            "Les données OpenRouter sont encore en cours de chargement. Réessayez dans quelques secondes.",
        })
        return
      }
      // No active session (home screen): fall back to a dialog with the same summary as the tools.
      void context.ui.dialog.alert({
        title: "OpenRouter",
        message: `${buildBalanceText(snapshot)}\n\n${buildOrchestratorText(snapshot)}\n\n${buildPromosText(snapshot, { limit: 5 })}\n\n${buildUsageText(snapshot, { source: "local", limit: 5 })}`,
      })
    }

    // Commands and keyboard shortcuts
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "openrouter.dashboard",
          title: "OpenRouter : crédit & usage",
          group: "OpenRouter",
          palette: true,
          slash: { name: "openrouter", aliases: ["credits", "solde"] },
          run: () => openDashboard(),
        },
        {
          id: "openrouter.refresh",
          title: "OpenRouter : actualiser le crédit",
          group: "OpenRouter",
          palette: true,
          run: () => {
            void manualRefresh()
          },
        },
        {
          id: "openrouter.orchestrator.toggle",
          title: "OpenRouter : orchestrateur activer / désactiver",
          group: "OpenRouter",
          palette: true,
          run: () => {
            const enabled = state.snapshot?.orchestrator?.enabled ?? true
            void configureOrchestrator({ enabled: !enabled })
          },
        },
        {
          id: "openrouter.orchestrator.mode",
          title: "OpenRouter : orchestrateur mode promo / éco",
          group: "OpenRouter",
          palette: true,
          run: () => {
            const mode = state.snapshot?.orchestrator?.mode ?? "promo"
            void configureOrchestrator({ mode: mode === "promo" ? "eco" : "promo" })
          },
        },
      ],
    }))

    context.keymap.layer(() => {
      const active = context.ui.panel.current()?.name === PANEL_NAME
      return {
        mode: "global",
        priority: 20,
        enabled: active,
        commands: active
          ? [
              {
                id: "openrouter.dashboard.refresh",
                title: "OpenRouter : actualiser",
                bind: "r",
                run: () => {
                  void manualRefresh()
                },
              },
              {
                id: "openrouter.dashboard.fullscreen",
                title: "OpenRouter : plein écran",
                bind: "f",
                run: () => panelInput?.toggleFullscreen(),
              },
              {
                id: "openrouter.dashboard.close",
                title: "OpenRouter : fermer",
                bind: "escape",
                run: () => {
                  context.ui.panel.close()
                },
              },
            ]
          : [],
      }
    })

    // Slots
    const disposeFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => <FooterStatus ctx={context} state={state} threshold={threshold} />,
    })

    const disposeSidebar = context.ui.slot({
      append: "sidebar.content",
      render: () => (
        <SidebarView
          ctx={context}
          state={state}
          threshold={threshold}
          refresh={() => {
            void manualRefresh()
          }}
        />
      ),
    })

    const disposePanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => {
        panelInput = panel
        return (
          <Show when={panel.name === PANEL_NAME}>
            <DashboardPanel
              ctx={context}
              state={state}
              threshold={threshold}
              refresh={() => {
                void manualRefresh()
              }}
              panel={panel}
            />
          </Show>
        )
      },
    })

    // Live updates pushed by the server plugin, plus a slow polling fallback if an event is missed.
    const unsubscribe = rpc.events.on("updated", (event) => {
      const snapshot = (event.data as { snapshot?: Snapshot } | undefined)?.snapshot
      if (snapshot) applySnapshot(snapshot)
    })

    const poll = setInterval(() => {
      if (!disposed && !state.refreshing) void load(false)
    }, POLL_INTERVAL_MS)

    void load(false)

    return () => {
      disposed = true
      clearInterval(poll)
      if (retryTimer) clearTimeout(retryTimer)
      try {
        unsubscribe()
      } catch (error) {
        console.warn(`${LOG_PREFIX} désabonnement : ${errorText(error)}`)
      }
      disposeFooter()
      disposeSidebar()
      disposePanel()
    }
  },
})
