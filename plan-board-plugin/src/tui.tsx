import { Show } from "solid-js"
import { createStore } from "solid-js/store"
import { Plugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import { DevPlanRpc } from "./rpc.ts"
import { buildPlanText, formatPercent } from "./format.ts"
import { DashboardPanel, PANEL_NAME, PlanFooter, PlanSidebar, type TuiViewState } from "./views.tsx"
import type { PlanSnapshot } from "./types.ts"

const LOG_PREFIX = "[dev-plan.board.tui]"
const POLL_INTERVAL_MS = 30_000

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  return "erreur inconnue"
}

function normalizeDir(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
}

export default Plugin.define({
  id: "dev-plan.board.tui",
  setup(context) {
    const rpc = context.client.rpc(DevPlanRpc)
    const fallbackLocation = context.location ?? context.data.location.default()
    const rpcOptions = () => (fallbackLocation ? { location: fallbackLocation } : undefined)

    const [state, setState] = createStore<TuiViewState>({
      snapshot: null,
      loading: true,
      refreshing: false,
      error: null,
      showDone: true,
    })

    let disposed = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    // Latest slot input, used by the panel's keyboard layer (r = refresh, f = fullscreen, c = filter).
    let panelInput: PanelInput | undefined
    // Incremented every time a snapshot is applied; RPC responses started before the latest
    // applied update (event or response) are stale and must not overwrite it.
    let stateVersion = 0
    let loadInFlight = false

    function isForCurrentLocation(location: unknown): boolean {
      const mine = context.location ?? fallbackLocation
      if (!mine) return true
      const event = location as { directory?: string; workspaceID?: string } | undefined
      if (!event) return true
      const myRecord = mine as { directory?: string; workspaceID?: string }
      if (myRecord.workspaceID && event.workspaceID) return myRecord.workspaceID === event.workspaceID
      if (myRecord.directory && event.directory) return normalizeDir(myRecord.directory) === normalizeDir(event.directory)
      return true
    }

    function applySnapshot(snapshot: PlanSnapshot): boolean {
      if (disposed) return false
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }
      stateVersion += 1
      setState("snapshot", snapshot)
      setState("loading", false)
      setState("error", null)
      return true
    }

    function scheduleRetry(): void {
      if (disposed || retryTimer) return
      // The server plugin may still be loading when the TUI starts: retry quickly while we have no data.
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        if (!disposed && !state.snapshot) void load()
      }, 2_000)
    }

    async function load(): Promise<PlanSnapshot | undefined> {
      if (loadInFlight) return state.snapshot ?? undefined
      loadInFlight = true
      const startedVersion = stateVersion
      try {
        const response = await rpc.snapshot({}, rpcOptions())
        const snapshot = (response as { snapshot?: PlanSnapshot }).snapshot
        if (!snapshot) throw new Error("réponse vide du plugin serveur")
        // A newer event/response was applied while this request was in flight: keep it.
        if (startedVersion !== stateVersion) return state.snapshot ?? snapshot
        applySnapshot(snapshot)
        return snapshot
      } catch (error) {
        if (!disposed && startedVersion === stateVersion) {
          setState("loading", false)
          setState(
            "error",
            `Plugin serveur du plan indisponible : ${errorText(error)}. Vérifiez que le plugin est activé puis appuyez sur r.`,
          )
          if (!state.snapshot) scheduleRetry()
        }
        return state.snapshot ?? undefined
      } finally {
        loadInFlight = false
      }
    }

    async function manualRefresh(): Promise<void> {
      if (state.refreshing) return
      setState("refreshing", true)
      const startedVersion = stateVersion
      try {
        const response = await rpc.snapshot({}, rpcOptions())
        if (disposed) return
        const snapshot = (response as { snapshot?: PlanSnapshot }).snapshot
        if (!snapshot) throw new Error("réponse vide du plugin serveur")
        const applied = startedVersion === stateVersion ? applySnapshot(snapshot) : false
        // If an event landed first, show the confirmation for that newer snapshot instead.
        const current = applied ? snapshot : state.snapshot
        context.ui.toast.show({
          title: "Plan de développement",
          message: current?.hasPlan
            ? `Plan actualisé : ${current.stats.done}/${current.stats.effectiveTotal} terminés (${formatPercent(current.stats.progress)}).`
            : "Aucun plan de développement pour ce projet.",
          variant: "success",
          duration: 3000,
        })
      } catch (error) {
        // A newer snapshot arrived while the request was failing: no need to alarm the user.
        if (!disposed && startedVersion === stateVersion) {
          context.ui.toast.show({
            title: "Plan de développement",
            message: `Actualisation impossible : ${errorText(error)}`,
            variant: "error",
            duration: 5000,
          })
        }
      } finally {
        if (!disposed) setState("refreshing", false)
      }
    }

    function openDashboard(): void {
      if (context.ui.panel.open(PANEL_NAME, { presentation: "panel" })) return
      const snapshot = state.snapshot
      if (!snapshot) {
        void context.ui.dialog.alert({
          title: "Plan de développement",
          message:
            state.error ??
            "Le plan de développement est encore en cours de chargement. Réessayez dans quelques secondes.",
        })
        return
      }
      // No active session (home screen): fall back to a dialog with the same summary as the tools.
      void context.ui.dialog.alert({ title: "Plan de développement", message: buildPlanText(snapshot) })
    }

    // Commands and keyboard shortcuts
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "devplan.dashboard",
          title: "Plan de développement : ouvrir",
          group: "Plan de développement",
          palette: true,
          slash: { name: "plan", aliases: ["devplan", "planboard"] },
          run: () => openDashboard(),
        },
        {
          id: "devplan.refresh",
          title: "Plan de développement : actualiser",
          group: "Plan de développement",
          palette: true,
          run: () => {
            void manualRefresh()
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
                id: "devplan.dashboard.refresh",
                title: "Plan de développement : actualiser",
                bind: "r",
                run: () => {
                  void manualRefresh()
                },
              },
              {
                id: "devplan.dashboard.fullscreen",
                title: "Plan de développement : plein écran",
                bind: "f",
                run: () => panelInput?.toggleFullscreen(),
              },
              {
                id: "devplan.dashboard.toggle",
                title: "Plan de développement : masquer / afficher les tâches terminées",
                bind: "c",
                run: () => {
                  setState("showDone", !state.showDone)
                },
              },
              {
                id: "devplan.dashboard.close",
                title: "Plan de développement : fermer",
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
      render: () => <PlanFooter ctx={context} state={state} />,
    })

    const disposeSidebar = context.ui.slot({
      append: "sidebar.content",
      render: () => <PlanSidebar ctx={context} state={state} />,
    })

    const disposePanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => {
        panelInput = panel
        return (
          <Show when={panel.name === PANEL_NAME}>
            <DashboardPanel ctx={context} state={state} panel={panel} />
          </Show>
        )
      },
    })

    // Live updates pushed by the server plugin, plus a slow polling fallback if an event is missed.
    const unsubscribe = rpc.events.on("updated", (event) => {
      if (!isForCurrentLocation((event as { location?: unknown } | undefined)?.location)) return
      const snapshot = (event.data as { snapshot?: PlanSnapshot } | undefined)?.snapshot
      if (snapshot) applySnapshot(snapshot)
    })

    const poll = setInterval(() => {
      if (!disposed && !state.refreshing) void load()
    }, POLL_INTERVAL_MS)

    void load()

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
