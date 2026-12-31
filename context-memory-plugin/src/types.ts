import type { InstructionEntryInfo, SessionContextUsageInfo, SessionStatsInfo } from "@opencode/client"

export type ModelSortMode = "steps" | "tokens" | "cost"

export interface TuiViewState {
  /** Session currently displayed in the panel/sidebar/footer. */
  sessionID: string | null
  usage: SessionContextUsageInfo | null
  instructions: InstructionEntryInfo[]
  stats: SessionStatsInfo | null
  loading: boolean
  refreshing: boolean
  /** Error for the context/memory data of the current session. */
  error: string | null
  /** Error for the global per-model counters. */
  statsError: string | null
  fetchedAt: number | null
  sortMode: ModelSortMode
  /** When true, shows top bucket items, all prompt parts and all models. */
  showDetails: boolean
}
