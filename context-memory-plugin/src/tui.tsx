import { Show, createEffect, createRoot } from "solid-js"
import { createStore } from "solid-js/store"
import { Plugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import type { InstructionEntryInfo, SessionContextUsageInfo, SessionStatsInfo } from "@opencode/client"
import {
  buildContextSummaryText,
  buildModelCountersText,
  contextLimit,
  contextRatio,
  contextUsedTokens,
  formatPercent,
  formatTokens,
  nextSortMode,
  statsModels,
} from "./format.ts"
import { ContextFooterStatus, ContextSidebar, DashboardPanel, PANEL_NAME } from "./views.tsx"
import type { TuiViewState } from "./types.ts"

const LOG_PREFIX = "[context-memory.board.tui]"
const POLL_INTERVAL_MS = 20_000
const LIVE_REFRESH_DEBOUNCE_MS = 350
const RETRY_DELAY_MS = 2_500

const LIVE_REFRESH_EVENTS = new Set([
  "session.usage.updated",
  "session.usage.recorded",
  "session.step.ended",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.model.selected",
  "session.instructions.updated",
  "session.execution.succeeded",
  "session.execution.failed",
])

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  return "erreur inconnue"
}

function normalizeDir(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
}

export default Plugin.define({
  id: "context-memory.board.tui",
  setup(context) {
    const fallbackLocation = context.location ?? context.data.location?.default?.()

    const [state, setState] = createStore<TuiViewState>({
      sessionID: null,
      usage: null,
      instructions: [],
      stats: null,
      loading: false,
      refreshing: false,
      error: null,
      statsError: null,
      fetchedAt: null,
      sortMode: "steps",
      showDetails: false,
    })

    let disposed = false
    let activeSessionID: string | null = null
    let panelInput: PanelInput | undefined
    let requestSeq = 0
    let debounceTimer: ReturnType<typeof setTimeout> | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined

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

    function belongsToActive(sessionID: string): boolean {
      if (!activeSessionID) return false
      if (sessionID === activeSessionID) return true
      try {
        const rootOf = context.data.session?.root
        if (rootOf) {
          const mine = rootOf(activeSessionID)
          const other = rootOf(sessionID)
          if (mine && other) return mine === other
        }
        const familyOf = context.data.session?.family
        if (familyOf) return familyOf(activeSessionID).includes(sessionID)
      } catch {
        // Fall back to the exact session id comparison.
      }
      return sessionID === activeSessionID
    }

    function clearTimer(timer: ReturnType<typeof setTimeout> | undefined): undefined {
      if (timer) clearTimeout(timer)
      return undefined
    }

    function scheduleRetry(sessionID: string): void {
      if (disposed || retryTimer) return
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        if (!disposed && activeSessionID === sessionID && !state.usage) {
          void loadSession(sessionID, { silent: true })
        }
      }, RETRY_DELAY_MS)
    }

    async function fetchUsage(sessionID: string): Promise<SessionContextUsageInfo> {
      const api = context.client?.experimental?.session?.contextUsage
      if (typeof api !== "function") throw new Error("API d'usage du contexte indisponible")
      return await api({ sessionID, topItems: 4, includeText: false })
    }

    async function fetchInstructions(sessionID: string): Promise<InstructionEntryInfo[]> {
      const api = context.client?.experimental?.session?.instructions?.entry?.list
      if (typeof api !== "function") return []
      const entries = await api({ sessionID })
      return Array.isArray(entries) ? entries : []
    }

    async function fetchStats(): Promise<SessionStatsInfo> {
      const api = context.client?.experimental?.session?.stats
      if (typeof api !== "function") throw new Error("API des statistiques indisponibles")
      return await api({ tools: "none" })
    }

    async function loadStatsOnly(): Promise<void> {
      try {
        const stats = await fetchStats()
        if (disposed) return
        setState("stats", stats)
        setState("statsError", null)
      } catch (error) {
        if (!disposed) setState("statsError", `Compteurs par modèle indisponibles : ${errorText(error)}`)
      }
    }

    async function loadSession(
      sessionID: string,
      options: { silent?: boolean; manual?: boolean } = {},
    ): Promise<{ usageOk: boolean; statsOk: boolean }> {
      const seq = ++requestSeq
      if (!options.silent) {
        if (options.manual) setState("refreshing", true)
        else setState("loading", true)
      }

      const [usageResult, instructionsResult, statsResult] = await Promise.allSettled([
        fetchUsage(sessionID),
        fetchInstructions(sessionID),
        fetchStats(),
      ])

      const usageOk = usageResult.status === "fulfilled"
      const statsOk = statsResult.status === "fulfilled"

      if (disposed || seq !== requestSeq || activeSessionID !== sessionID) {
        return { usageOk, statsOk }
      }

      if (retryTimer) {
        retryTimer = clearTimer(retryTimer)
      }

      if (usageOk) {
        setState("usage", usageResult.value as SessionContextUsageInfo)
        setState("error", null)
        if (instructionsResult.status === "fulfilled") {
          setState("instructions", (instructionsResult.value ?? []) as InstructionEntryInfo[])
        }
      } else {
        setState(
          "error",
          `Contexte indisponible : ${errorText(usageResult.reason)}. Vérifiez que le plugin est activé puis appuyez sur r.`,
        )
      }

      if (statsOk) {
        setState("stats", statsResult.value as SessionStatsInfo)
        setState("statsError", null)
      } else {
        setState("statsError", `Compteurs par modèle indisponibles : ${errorText(statsResult.reason)}`)
      }

      setState("loading", false)
      setState("refreshing", false)
      if (usageOk || statsOk) setState("fetchedAt", Date.now())
      if (!usageOk && !state.usage) scheduleRetry(sessionID)

      return { usageOk, statsOk }
    }

    function setActiveSession(sessionID: string | null): void {
      if (sessionID === activeSessionID) return
      activeSessionID = sessionID
      requestSeq += 1
      debounceTimer = clearTimer(debounceTimer)
      retryTimer = clearTimer(retryTimer)
      setState("sessionID", sessionID)
      setState("usage", null)
      setState("instructions", [])
      setState("error", null)
      setState("loading", sessionID !== null)
      setState("refreshing", false)
      if (sessionID) void loadSession(sessionID)
      else void loadStatsOnly()
    }

    function scheduleLiveRefresh(): void {
      if (disposed || !activeSessionID) return
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined
        if (!disposed && activeSessionID) void loadSession(activeSessionID, { silent: true })
      }, LIVE_REFRESH_DEBOUNCE_MS)
    }

    async function manualRefresh(): Promise<void> {
      if (state.refreshing) return
      const sessionID = activeSessionID
      if (!sessionID) {
        setState("refreshing", true)
        try {
          const stats = await fetchStats()
          if (disposed) return
          setState("stats", stats)
          setState("statsError", null)
          setState("fetchedAt", Date.now())
          context.ui.toast.show({
            title: "Contexte & mémoire",
            message: `Compteurs par modèle actualisés (${statsModels(stats).length} modèle(s)).`,
            variant: "success",
            duration: 3000,
          })
        } catch (error) {
          if (!disposed) {
            context.ui.toast.show({
              title: "Contexte & mémoire",
              message: `Actualisation impossible : ${errorText(error)}`,
              variant: "error",
              duration: 5000,
            })
          }
        } finally {
          if (!disposed) setState("refreshing", false)
        }
        return
      }

      const result = await loadSession(sessionID, { manual: true })
      if (disposed || activeSessionID !== sessionID) return
      if (result.usageOk && state.usage) {
        context.ui.toast.show({
          title: "Contexte & mémoire",
          message: `Contexte actualisé : ${formatPercent(contextRatio(state.usage))} (${formatTokens(
            contextUsedTokens(state.usage),
          )} / ${formatTokens(contextLimit(state.usage))}).`,
          variant: "success",
          duration: 3000,
        })
      } else {
        context.ui.toast.show({
          title: "Contexte & mémoire",
          message: `Actualisation impossible : ${state.error ?? state.statsError ?? "erreur inconnue"}`,
          variant: "error",
          duration: 5000,
        })
      }
    }

    async function openDashboard(): Promise<void> {
      const route = context.ui.router?.current?.()
      const currentPanel = context.ui.panel.current()
      const sessionID =
        currentPanel?.sessionID ?? (route?.type === "session" ? route.sessionID : undefined)
      if (sessionID) {
        setActiveSession(sessionID)
        if (context.ui.panel.open(PANEL_NAME, { presentation: "panel" })) return
      }

      // No panel possible (home screen): show the same summary and model counters in a dialog.
      let usage = activeSessionID && activeSessionID === state.sessionID ? state.usage : null
      if (sessionID && !usage) {
        try {
          usage = await fetchUsage(sessionID)
        } catch (error) {
          if (!disposed) setState("error", `Contexte indisponible : ${errorText(error)}`)
        }
      }

      let stats = state.stats
      if (!stats) {
        try {
          stats = await fetchStats()
          if (!disposed) {
            setState("stats", stats)
            setState("statsError", null)
          }
        } catch (error) {
          if (!disposed) setState("statsError", `Compteurs par modèle indisponibles : ${errorText(error)}`)
        }
      }

      const parts: string[] = []
      if (usage) parts.push(buildContextSummaryText(usage, state.instructions))
      if (stats) parts.push(buildModelCountersText(stats, state.sortMode, 8))
      if (parts.length === 0) {
        parts.push(state.error ?? state.statsError ?? "Aucune session active et aucun compteur modèle disponible.")
      }
      await context.ui.dialog.alert({ title: "Contexte & mémoire", message: parts.join("\n\n") })
    }

    function cycleSortMode(): void {
      setState("sortMode", nextSortMode(state.sortMode))
    }

    function toggleDetails(): void {
      setState("showDetails", !state.showDetails)
    }

    // Commands and keyboard shortcuts
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "context-memory.dashboard",
          title: "Contexte & mémoire : ouvrir",
          group: "Contexte & mémoire",
          palette: true,
          slash: { name: "contexte", aliases: ["context", "ctx", "memoire", "memory"] },
          run: () => {
            void openDashboard()
          },
        },
        {
          id: "context-memory.refresh",
          title: "Contexte & mémoire : actualiser",
          group: "Contexte & mémoire",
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
                id: "context-memory.dashboard.refresh",
                title: "Contexte & mémoire : actualiser",
                bind: "r",
                run: () => {
                  void manualRefresh()
                },
              },
              {
                id: "context-memory.dashboard.fullscreen",
                title: "Contexte & mémoire : plein écran",
                bind: "f",
                run: () => panelInput?.toggleFullscreen(),
              },
              {
                id: "context-memory.dashboard.sort",
                title: "Contexte & mémoire : trier les modèles (étapes / tokens / coût)",
                bind: "s",
                run: () => cycleSortMode(),
              },
              {
                id: "context-memory.dashboard.details",
                title: "Contexte & mémoire : masquer / afficher les détails",
                bind: "c",
                run: () => toggleDetails(),
              },
              {
                id: "context-memory.dashboard.close",
                title: "Contexte & mémoire : fermer",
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
    const disposeSidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => <ContextSidebar ctx={context} state={state} sessionID={input.sessionID} />,
    })

    const disposeFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => <ContextFooterStatus ctx={context} state={state} sessionID={input.sessionID} />,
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

    // Follow the active session (panel session first, then the current route).
    const disposeRoot = createRoot((dispose) => {
      createEffect(() => {
        const activePanel = context.ui.panel.current()
        const route = context.ui.router.current()
        const panelSession = activePanel?.sessionID ?? null
        const routeSession = route?.type === "session" ? route.sessionID : null
        setActiveSession(panelSession ?? routeSession ?? null)
      })
      return dispose
    })

    // Live updates pushed by the server, plus a slow polling fallback if an event is missed.
    const stopEvents = context.data.listen(({ details }) => {
      if (!LIVE_REFRESH_EVENTS.has(details.type)) return
      if (!isForCurrentLocation(details.location)) return
      const eventSessionID = (details as { data?: { sessionID?: unknown } }).data?.sessionID
      if (typeof eventSessionID === "string" && !belongsToActive(eventSessionID)) return
      scheduleLiveRefresh()
    })

    const poll = setInterval(() => {
      if (disposed || state.refreshing) return
      if (activeSessionID) void loadSession(activeSessionID, { silent: true })
      else void loadStatsOnly()
    }, POLL_INTERVAL_MS)

    void loadStatsOnly()

    return () => {
      disposed = true
      clearInterval(poll)
      debounceTimer = clearTimer(debounceTimer)
      retryTimer = clearTimer(retryTimer)
      try {
        stopEvents()
      } catch (error) {
        console.warn(`${LOG_PREFIX} désabonnement : ${errorText(error)}`)
      }
      disposeRoot()
      disposeSidebar()
      disposeFooter()
      disposePanel()
    }
  },
})
