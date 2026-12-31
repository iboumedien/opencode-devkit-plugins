import { Plugin } from "@opencode/plugin"
import {
  ANALYTICS_REFRESH_MS,
  DEFAULT_BACKFILL_SESSIONS,
  DEFAULT_BASE_URL,
  DEFAULT_REFRESH_SECONDS,
  MIN_REFRESH_SECONDS,
  PROMOS_REFRESH_MS,
  STEP_REFRESH_THROTTLE_MS,
  creditSummary,
  rankPromos,
  readNumberOption,
  readStringOption,
  type AccountCredits,
  type AccountUsageSnapshot,
  type BackfillState,
  type KeyInfo,
  type KeyOrigin,
  type OrchestratorDecision,
  type OrchestratorKind,
  type OrchestratorMode,
  type OrchestratorRoute,
  type OrchestratorSnapshot,
  type OrchestratorTask,
  type PromoSort,
  type PromosSnapshot,
  type ResolvedOptions,
  type Snapshot,
  type SnapshotErrors,
} from "./types.ts"
import {
  currentMonthRange,
  fetchAccountUsage,
  fetchCredits,
  fetchKey,
  fetchPromos,
  normalizeBaseUrl,
  type ApiResult,
} from "./openrouter.ts"
import {
  aggregateRecords,
  createStepRecord,
  emptyTokens,
  extractAssistantRecords,
  isTrackedProvider,
  parseStepRecord,
  tokensFromUnknown,
  totalTokens,
  type StepRecord,
} from "./ledger.ts"
import {
  buildBalanceText,
  buildOrchestratorText,
  buildPromosText,
  buildRouteRecommendationText,
  buildUsageText,
} from "./format.ts"
import {
  ORCHESTRATOR_TASKS,
  classifyTask,
  hasImageAttachment,
  normalizeModelInfo,
  parseOrchestratorOptions,
  readOrchestratorTask,
  routeModel,
  type OrchestratorModelInfo,
  type RouteModelResult,
} from "./orchestrator.ts"
import { OpenRouterCreditsRpc } from "./rpc.ts"

type ServerContext = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]

const LOG_PREFIX = "[openrouter.credits]"
const STEP_PREFIX = "step/"
const BACKFILL_KEY = "backfill"
const MODEL_CACHE_MS = 10_000

interface PendingPrompt {
  messageID?: string
  text: string
  hasImages: boolean
  at: number
}

interface ModelResolveInput {
  readonly sessionID: string
  readonly agent: string
  readonly kind: OrchestratorKind
  model: { id: string; providerID: string; variant?: string }
}
const ANALYTICS_UNAVAILABLE =
  "Usage par modèle du compte indisponible : ajoutez une clé de gestion OpenRouter (option managementKey ou variable OPENROUTER_MANAGEMENT_KEY)."

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function resolveOptions(raw: Readonly<Record<string, unknown>>): ResolvedOptions {
  const refreshSeconds = Math.max(
    MIN_REFRESH_SECONDS,
    readNumberOption(raw.refreshInterval, DEFAULT_REFRESH_SECONDS),
  )
  const providers: string[] = ["openrouter"]
  if (Array.isArray(raw.providers)) {
    for (const value of raw.providers) {
      const provider = readStringOption(value)
      if (provider) providers.push(provider)
    }
  } else {
    const provider = readStringOption(raw.providers)
    if (provider) {
      for (const part of provider.split(",")) {
        const trimmed = part.trim()
        if (trimmed) providers.push(trimmed)
      }
    }
  }
  const uniqueProviders = [...new Set(providers.map((provider) => provider.toLowerCase()))]
  const backfillSessions = Math.max(
    0,
    Math.min(500, Math.floor(readNumberOption(raw.backfillSessions, DEFAULT_BACKFILL_SESSIONS))),
  )

  return {
    apiKey: readStringOption(raw.apiKey),
    managementKey: readStringOption(raw.managementKey),
    baseUrl: readStringOption(raw.baseUrl),
    refreshIntervalMs: Math.round(refreshSeconds * 1000),
    trackedProviders: uniqueProviders,
    backfill: raw.backfill !== false && backfillSessions > 0,
    backfillSessions,
    analytics: raw.analytics !== false,
    promos: raw.promos !== false,
    orchestrator: parseOrchestratorOptions(raw.orchestrator),
    lowBalanceThreshold: Math.max(0, readNumberOption(raw.lowBalanceThreshold, 5)),
  }
}

interface DiscoveredProvider {
  id?: string
  apiKey?: string
  baseUrl?: string
}

async function discoverOpenRouterProvider(ctx: ServerContext): Promise<DiscoveredProvider> {
  try {
    const response = (await ctx.provider.list()) as unknown
    const responseRecord = response && typeof response === "object" ? (response as Record<string, unknown>) : undefined
    const candidates = Array.isArray(response)
      ? response
      : Array.isArray(responseRecord?.data)
        ? (responseRecord.data as unknown[])
        : []
    const isOpenRouterId = (provider: Record<string, unknown>) =>
      typeof provider.id === "string" && provider.id.toLowerCase() === "openrouter"
    const pointsToOpenRouter = (provider: Record<string, unknown>) => {
      const settings = provider.settings
      return (
        !!settings &&
        typeof settings === "object" &&
        typeof (settings as Record<string, unknown>).baseURL === "string" &&
        ((settings as Record<string, unknown>).baseURL as string).toLowerCase().includes("openrouter.ai")
      )
    }
    const records = candidates
      .map((candidate) => (candidate && typeof candidate === "object" ? (candidate as Record<string, unknown>) : undefined))
      .filter((candidate): candidate is Record<string, unknown> => !!candidate)
    const matching = records.filter((record) => isOpenRouterId(record) || pointsToOpenRouter(record))
    const hasKey = (record: Record<string, unknown>) =>
      !!readStringOption((record.settings as Record<string, unknown> | undefined)?.apiKey)
    // Prefer a matching provider that actually has an API key (an unused built-in openrouter entry may not).
    const provider =
      matching.find((record) => hasKey(record) && isOpenRouterId(record)) ??
      matching.find(hasKey) ??
      matching.find(isOpenRouterId) ??
      matching[0]
    if (!provider) return {}
    const settings = (provider.settings ?? {}) as Record<string, unknown>
    return {
      id: typeof provider.id === "string" ? provider.id : undefined,
      apiKey: readStringOption(settings.apiKey),
      baseUrl: readStringOption(settings.baseURL),
    }
  } catch {
    return {}
  }
}

interface Credentials {
  apiKey?: string
  managementKey?: string
  baseUrl: string
  keyOrigin: KeyOrigin
  trackedProviders: string[]
}

function resolveCredentials(options: ResolvedOptions, discovered: DiscoveredProvider): Credentials {
  const envKey = readStringOption(process.env.OPENROUTER_API_KEY)
  const envManagementKey = readStringOption(process.env.OPENROUTER_MANAGEMENT_KEY)

  const apiKey = options.apiKey ?? envKey ?? discovered.apiKey
  const keyOrigin: KeyOrigin =
    options.apiKey !== undefined
      ? "options"
      : envKey !== undefined
        ? "env"
        : discovered.apiKey !== undefined
          ? "provider"
          : "none"
  const managementKey = options.managementKey ?? envManagementKey
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? discovered.baseUrl ?? DEFAULT_BASE_URL)

  const tracked = [...options.trackedProviders]
  if (discovered.id) tracked.push(discovered.id.toLowerCase())
  return {
    apiKey,
    managementKey,
    baseUrl,
    keyOrigin,
    trackedProviders: [...new Set(tracked)],
  }
}

function parseBackfill(value: unknown): BackfillState | undefined {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  const status = record.status
  if (status !== "pending" && status !== "running" && status !== "done" && status !== "skipped" && status !== "failed") {
    return undefined
  }
  return {
    status,
    scannedSessions: Number.isFinite(record.scannedSessions) ? Number(record.scannedSessions) : 0,
    importedMessages: Number.isFinite(record.importedMessages) ? Number(record.importedMessages) : 0,
    startedAt: typeof record.startedAt === "number" ? record.startedAt : undefined,
    finishedAt: typeof record.finishedAt === "number" ? record.finishedAt : undefined,
    error: typeof record.error === "string" ? record.error : undefined,
  }
}

function sameRecord(a: StepRecord, b: StepRecord): boolean {
  return (
    a.providerID === b.providerID &&
    a.modelID === b.modelID &&
    a.costUsd === b.costUsd &&
    a.at === b.at &&
    a.source === b.source &&
    a.sessionID === b.sessionID &&
    a.tokens.input === b.tokens.input &&
    a.tokens.output === b.tokens.output &&
    a.tokens.reasoning === b.tokens.reasoning &&
    a.tokens.cacheRead === b.tokens.cacheRead &&
    a.tokens.cacheWrite === b.tokens.cacheWrite
  )
}

export default Plugin.define({
  id: "openrouter.credits",
  async setup(ctx) {
    const options = resolveOptions(ctx.options)
    const ledger = new Map<string, StepRecord>()
    let discovered = await discoverOpenRouterProvider(ctx)
    let creds = resolveCredentials(options, discovered)
    let trackedProviders = new Set(creds.trackedProviders)

    let account: AccountCredits | undefined
    let keyInfo: KeyInfo | undefined
    let accountUsage: AccountUsageSnapshot | undefined
    let promos: PromosSnapshot | undefined
    let errors: SnapshotErrors = {}
    let fetchedAt = 0
    let fetchedOkAt: number | null = null
    let refreshPromise: Promise<void> | null = null
    let nextRemoteAt = 0
    let lastAnalyticsAt = 0
    let lastPromosAt = 0
    let initialRefresh: Promise<void> | undefined
    let disposed = false
    let rpcRegistration: Awaited<ReturnType<typeof ctx.rpc.register<typeof OpenRouterCreditsRpc>>> | undefined

    // Model orchestrator (per-request routing, promo-aware cheapest model).
    let orchestratorEnabled = options.orchestrator.enabled
    let orchestratorMode: OrchestratorMode = options.orchestrator.mode
    let availableModels: OrchestratorModelInfo[] = []
    let availableModelsAt = 0
    let orchestratorRoutes: OrchestratorRoute[] = []
    let orchestratorUpdatedAt = 0
    let orchestratorModelError: string | undefined
    let orchestratorHookError: string | undefined
    let lastDecision: OrchestratorDecision | undefined
    const pendingPrompts = new Map<string, PendingPrompt[]>()
    const lastRequestBySession = new Map<string, { task: OrchestratorTask; hasImages: boolean }>()
    const orchestratorHooks: Array<{ dispose: () => Promise<void> }> = []

    let backfill: BackfillState = {
      status: options.backfill ? "pending" : "skipped",
      scannedSessions: 0,
      importedMessages: 0,
    }

    // ------------------------------------------------------------------
    // Local ledger (persisted as step/<assistantMessageID>)
    // ------------------------------------------------------------------

    async function loadLedger(): Promise<void> {
      try {
        let after: string | undefined
        do {
          const page = await ctx.storage.scan({
            prefix: STEP_PREFIX,
            limit: 100,
            ...(after ? { after } : {}),
          })
          for (const entry of page.entries ?? []) {
            const record = parseStepRecord(entry.value)
            if (record) ledger.set(record.id, record)
          }
          after = page.next
        } while (after)
      } catch (error) {
        console.warn(`${LOG_PREFIX} impossible de charger l'historique local : ${errorText(error)}`)
      }

      try {
        const saved = parseBackfill(await ctx.storage.get(BACKFILL_KEY))
        if (saved) backfill = saved
      } catch (error) {
        console.warn(`${LOG_PREFIX} impossible de charger l'état d'import : ${errorText(error)}`)
      }

      if (!options.backfill && backfill.status !== "done") {
        backfill = {
          status: "skipped",
          scannedSessions: backfill.scannedSessions,
          importedMessages: backfill.importedMessages,
        }
      } else if (options.backfill && (backfill.status === "running" || backfill.status === "failed")) {
        // A crash during import or a transient failure is retried on the next start.
        backfill = { status: "pending", scannedSessions: 0, importedMessages: 0 }
      }
    }

    type StoredJson = Parameters<ServerContext["storage"]["set"]>[1]
    let persistChain: Promise<void> = Promise.resolve()
    function persistRecord(record: StepRecord): void {
      persistChain = persistChain
        .then(() => ctx.storage.set(`${STEP_PREFIX}${record.id}`, record as unknown as StoredJson))
        .catch((error) => {
          console.warn(`${LOG_PREFIX} impossible d'enregistrer l'usage local : ${errorText(error)}`)
        })
    }

    /** Returns true when the ledger changed. Backfill never overwrites a live record. */
    function upsertRecord(record: StepRecord): boolean {
      const existing = ledger.get(record.id)
      if (existing) {
        if (record.source === "backfill") return false
        if (sameRecord(existing, record)) return false
      }
      ledger.set(record.id, record)
      persistRecord(record)
      return true
    }

    // ------------------------------------------------------------------
    // Snapshot construction
    // ------------------------------------------------------------------

    function cloneKeyInfo(info: KeyInfo): KeyInfo {
      return {
        ...info,
        effectiveBudget: info.effectiveBudget ? { ...info.effectiveBudget } : undefined,
        freeModelDailyRequests: info.freeModelDailyRequests ? { ...info.freeModelDailyRequests } : undefined,
      }
    }

    function currentSnapshot(): Snapshot {
      const now = Date.now()
      const aggregated = aggregateRecords(ledger.values(), now)
      const snapshot: Snapshot = {
        version: 1,
        fetchedAt,
        fetchedOkAt,
        source: {
          baseUrl: creds.baseUrl,
          hasApiKey: !!creds.apiKey,
          hasManagementKey: !!creds.managementKey,
          keyOrigin: creds.keyOrigin,
        },
        local: {
          generatedAt: now,
          since: aggregated.since,
          totals: aggregated.totals,
          periods: aggregated.periods,
          models: aggregated.models,
          backfill: { ...backfill },
        },
        errors: { ...errors },
      }
      if (account) snapshot.account = { ...account }
      if (keyInfo) snapshot.key = cloneKeyInfo(keyInfo)
      if (accountUsage) {
        snapshot.accountUsage = {
          ...accountUsage,
          models: accountUsage.models.map((model) => ({ ...model })),
          totals: { ...accountUsage.totals },
        }
      }
      if (promos) {
        snapshot.promos = {
          fetchedAt: promos.fetchedAt,
          totalDiscounted: promos.totalDiscounted,
          models: promos.models.map((model) => ({ ...model })),
        }
      }
      const orchestrator: OrchestratorSnapshot = {
        enabled: orchestratorEnabled,
        mode: orchestratorMode,
        providerID: orchestratorProviderID(),
        updatedAt: orchestratorUpdatedAt,
        applyTo: [...options.orchestrator.applyTo],
        configuredRoutes: { ...options.orchestrator.routes },
        routes: orchestratorRoutes.map((route) => ({ ...route })),
      }
      if (lastDecision) orchestrator.lastDecision = { ...lastDecision }
      const orchestratorError = orchestratorHookError ?? orchestratorModelError
      if (orchestratorError) orchestrator.error = orchestratorError
      snapshot.orchestrator = orchestrator
      // RPC schemas reject explicit undefined values; a JSON round-trip keeps only valid JSON.
      return JSON.parse(JSON.stringify(snapshot)) as Snapshot
    }

    function emitUpdated(): void {
      if (!rpcRegistration || disposed) return
      const snapshot = currentSnapshot()
      void rpcRegistration.events.emit("updated", { snapshot }).catch(() => {})
    }

    // ------------------------------------------------------------------
    // OpenRouter API refresh
    // ------------------------------------------------------------------

    let noKeyRetries = 0
    let noKeyRetryTimer: ReturnType<typeof setTimeout> | undefined

    function cancelNoKeyRetry(): void {
      if (noKeyRetryTimer) {
        clearTimeout(noKeyRetryTimer)
        noKeyRetryTimer = undefined
      }
      noKeyRetries = 0
    }

    /**
     * On a cold server start the plugin can initialise just before the provider registry is ready.
     * Retry provider discovery a few times with a growing delay so the OpenRouter key appears
     * within a couple of seconds instead of waiting for the next periodic refresh.
     */
    function scheduleNoKeyRetry(): void {
      if (disposed || noKeyRetryTimer || noKeyRetries >= 5) return
      const delay = 1_500 * (noKeyRetries + 1)
      noKeyRetryTimer = setTimeout(() => {
        noKeyRetryTimer = undefined
        noKeyRetries += 1
        if (!disposed) void refreshAndEmit(false).catch(() => {})
      }, delay)
    }

    /**
     * Promotions come from the public OpenRouter catalog (no key needed) and change slowly,
     * so they are refreshed less often than the balance. A failed fetch is retried on the
     * next periodic refresh, except rate limits which back off for a full period.
     */
    async function refreshPromos(force: boolean, startedAt: number): Promise<boolean> {
      if (!options.promos) {
        promos = undefined
        errors.promos = undefined
        return false
      }
      if (!force && lastPromosAt > 0 && startedAt - lastPromosAt < PROMOS_REFRESH_MS) return false

      const result = await fetchPromos({ baseUrl: creds.baseUrl })
      if (result.ok) {
        lastPromosAt = Date.now()
        promos = {
          fetchedAt: lastPromosAt,
          totalDiscounted: result.data.totalDiscounted,
          models: result.data.models,
        }
        errors.promos = undefined
        return true
      }
      if (result.error.kind === "rate_limited") lastPromosAt = Date.now()
      if (result.error.kind === "unauthorized" || result.error.kind === "forbidden") promos = undefined
      errors.promos = result.error.message
      return false
    }

    async function doRefresh(force: boolean): Promise<void> {
      const startedAt = Date.now()
      nextRemoteAt = 0
      discovered = await discoverOpenRouterProvider(ctx)
      creds = resolveCredentials(options, discovered)
      trackedProviders = new Set(creds.trackedProviders.map((provider) => provider.toLowerCase()))
      const { apiKey, managementKey, baseUrl } = creds

      if (!apiKey && !managementKey) {
        account = undefined
        keyInfo = undefined
        accountUsage = undefined
        errors = { analytics: ANALYTICS_UNAVAILABLE }
        const promosOk = await refreshPromos(force, startedAt)
        fetchedAt = Date.now()
        if (promosOk) fetchedOkAt = fetchedAt
        scheduleNoKeyRetry()
        return
      }
      cancelNoKeyRetry()

      errors.general = undefined
      if (!apiKey) {
        keyInfo = undefined
        errors.key = undefined
      }
      if (!managementKey && !apiKey) {
        account = undefined
        errors.credits = undefined
      }

      const requestOptions = { baseUrl }
      const keyPromise: Promise<ApiResult<KeyInfo> | undefined> = apiKey
        ? fetchKey(apiKey, requestOptions)
        : Promise.resolve(undefined)
      const creditsKey = managementKey ?? apiKey
      const creditsPromise: Promise<ApiResult<AccountCredits> | undefined> = creditsKey
        ? fetchCredits(creditsKey, requestOptions)
        : Promise.resolve(undefined)
      const promosPromise = refreshPromos(force, startedAt).catch(() => false)

      const [keyResult, creditsResult] = await Promise.all([keyPromise, creditsPromise])
      let latestKey = keyInfo
      let anySuccess = false

      if (keyResult) {
        if (keyResult.ok) {
          keyInfo = keyResult.data
          latestKey = keyResult.data
          errors.key = undefined
          anySuccess = true
        } else {
          if (keyResult.error.kind === "unauthorized" || keyResult.error.kind === "forbidden") {
            keyInfo = undefined
            latestKey = undefined
          }
          errors.key = keyResult.error.message
          if (keyResult.error.kind === "rate_limited") {
            nextRemoteAt = Math.max(nextRemoteAt, Date.now() + 30_000)
          }
        }
      }

      if (creditsResult) {
        if (creditsResult.ok) {
          account = creditsResult.data
          errors.credits = undefined
          anySuccess = true
        } else {
          if (creditsResult.error.kind === "unauthorized" || creditsResult.error.kind === "forbidden") {
            account = undefined
          }
          errors.credits = creditsResult.error.message
          if (creditsResult.error.kind === "rate_limited") {
            nextRemoteAt = Math.max(nextRemoteAt, Date.now() + 30_000)
          }
        }
      } else {
        account = undefined
        errors.credits = undefined
      }

      const analyticsAllowed =
        options.analytics && !!creditsKey && (!!managementKey || latestKey?.isManagementKey === true)

      if (!analyticsAllowed) {
        accountUsage = undefined
        errors.analytics = ANALYTICS_UNAVAILABLE
        lastAnalyticsAt = startedAt
      } else {
        const range = currentMonthRange(new Date(startedAt))
        const monthChanged =
          !accountUsage || accountUsage.start !== range.start
        const shouldFetchAnalytics =
          force || lastAnalyticsAt === 0 || monthChanged || startedAt - lastAnalyticsAt >= ANALYTICS_REFRESH_MS
        if (shouldFetchAnalytics) {
          const analyticsResult = await fetchAccountUsage(managementKey ?? apiKey!, range, { baseUrl })
          lastAnalyticsAt = Date.now()
          if (analyticsResult.ok) {
            accountUsage = {
              period: "month",
              start: range.start,
              end: range.end,
              fetchedAt: Date.now(),
              models: analyticsResult.data.models,
              totals: analyticsResult.data.totals,
              truncated: analyticsResult.data.truncated,
            }
            errors.analytics = undefined
            anySuccess = true
          } else {
            if (analyticsResult.error.kind === "unauthorized" || analyticsResult.error.kind === "forbidden") {
              accountUsage = undefined
            }
            errors.analytics = analyticsResult.error.message
            if (analyticsResult.error.kind === "rate_limited") {
              nextRemoteAt = Math.max(nextRemoteAt, Date.now() + 30_000)
            }
          }
        } else if (accountUsage && errors.analytics === ANALYTICS_UNAVAILABLE) {
          errors.analytics = undefined
        }
      }

      const promosOk = await promosPromise
      if (promosOk) anySuccess = true

      fetchedAt = Date.now()
      if (anySuccess) fetchedOkAt = fetchedAt
    }

    async function refreshRemote(force = false): Promise<void> {
      if (refreshPromise) return refreshPromise
      if (!force && nextRemoteAt > 0 && Date.now() < nextRemoteAt) return
      refreshPromise = doRefresh(force)
        .catch((error) => {
          errors.general = `Erreur interne du plugin OpenRouter : ${errorText(error)}`
          fetchedAt = Date.now()
        })
        .finally(() => {
          refreshPromise = null
        })
      return refreshPromise
    }

    async function refreshAndEmit(force: boolean): Promise<void> {
      await refreshRemote(force)
      await rebuildOrchestratorRoutes(force).catch(() => {})
      emitUpdated()
    }

    /**
     * Plugins can start a few milliseconds before the provider registry is populated.
     * If the first refresh found no key, retry provider discovery on each read so the
     * plugin picks up the OpenRouter provider as soon as it is available.
     */
    async function ensureLoaded(): Promise<void> {
      if ((fetchedAt === 0 || orchestratorUpdatedAt === 0) && initialRefresh) {
        await initialRefresh.catch(() => {})
        if (fetchedAt > 0) return
        if (creds.apiKey || creds.managementKey) return
      }
      if (!creds.apiKey && !creds.managementKey) {
        await refreshRemote(false)
      }
    }

    // ------------------------------------------------------------------
    // Model orchestrator: promo-aware cheapest model per task
    // ------------------------------------------------------------------

    function orchestratorProviderID(): string {
      return discovered.id?.trim().toLowerCase() || "openrouter"
    }

    /** The orchestrator only reroutes the OpenRouter provider (including a custom provider id pointing to OpenRouter). */
    function isOrchestratorProvider(providerID: string): boolean {
      const key = providerID.trim().toLowerCase()
      if (!key) return false
      return key === "openrouter" || key === discovered.id?.trim().toLowerCase()
    }

    async function loadAvailableModels(force = false): Promise<OrchestratorModelInfo[]> {
      if (!force && availableModelsAt > 0 && Date.now() - availableModelsAt < MODEL_CACHE_MS) {
        return availableModels
      }
      try {
        const response = (await ctx.model.list()) as unknown
        const record = response && typeof response === "object" ? (response as Record<string, unknown>) : undefined
        const rows = Array.isArray(response)
          ? response
          : Array.isArray(record?.data)
            ? (record.data as unknown[])
            : []
        availableModels = rows
          .map(normalizeModelInfo)
          .filter((model): model is OrchestratorModelInfo => model !== undefined)
        availableModelsAt = Date.now()
        orchestratorModelError = undefined
      } catch (error) {
        availableModelsAt = Date.now()
        orchestratorModelError = `Liste des modèles OpenCode indisponible : ${errorText(error)}`
      }
      return availableModels
    }

    async function rebuildOrchestratorRoutes(forceModels = false): Promise<void> {
      try {
        const models = await loadAvailableModels(forceModels)
        const providerID = orchestratorProviderID()
        const promoModels = promos?.models ?? []
        const routes: OrchestratorRoute[] = []
        for (const task of ORCHESTRATOR_TASKS) {
          const result = routeModel({
            providerID,
            kind: "primary",
            task,
            models,
            promos: promoModels,
            mode: orchestratorMode,
            routes: options.orchestrator.routes,
          })
          if (result.route) routes.push(result.route)
        }
        orchestratorRoutes = routes
      } catch (error) {
        orchestratorModelError = `Routes de l'orchestrateur indisponibles : ${errorText(error)}`
        orchestratorRoutes = []
      } finally {
        orchestratorUpdatedAt = Date.now()
      }
    }

    function capturePrompt(sessionID: string, messageID: string | undefined, prompt: unknown): void {
      const record = prompt && typeof prompt === "object" ? (prompt as Record<string, unknown>) : undefined
      const text = typeof record?.text === "string" ? record.text : ""
      const hasImages = hasImageAttachment(record?.files)
      const queue = pendingPrompts.get(sessionID) ?? []
      if (messageID && queue.some((entry) => entry.messageID === messageID)) return
      queue.push({ ...(messageID ? { messageID } : {}), text, hasImages, at: Date.now() })
      if (queue.length > 8) queue.splice(0, queue.length - 8)
      pendingPrompts.set(sessionID, queue)
    }

    /** Recover the last user prompt from history after a hot reload (prompt hook was not active then). */
    async function loadLastUserPrompt(sessionID: string): Promise<{ text: string; hasImages: boolean } | undefined> {
      try {
        const messages = (await ctx.session.context({ sessionID })) as unknown
        if (!Array.isArray(messages)) return undefined
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          const item = messages[index]
          if (!item || typeof item !== "object") continue
          const record = item as Record<string, unknown>
          if (record.type !== "user" || typeof record.text !== "string") continue
          return { text: record.text, hasImages: hasImageAttachment(record.files) }
        }
      } catch {
        // Session context may be unavailable (removed session, transient error): fall back to quick.
      }
      return undefined
    }

    async function handleModelResolve(input: ModelResolveInput): Promise<void> {
      if (!orchestratorEnabled || disposed) return
      if (!options.orchestrator.applyTo.includes(input.kind)) return
      const currentProvider = typeof input.model?.providerID === "string" ? input.model.providerID : ""
      const providerKey = currentProvider.trim().toLowerCase()
      if (!providerKey || !isOrchestratorProvider(providerKey)) return
      const currentModelID = typeof input.model?.id === "string" ? input.model.id : ""
      if (!currentModelID) return

      try {
        await ensureLoaded()
        const models = await loadAvailableModels(false)
        if (models.length === 0) return
        const promoModels = promos?.models ?? []
        let source: OrchestratorDecision["source"]
        let result: RouteModelResult

        if (input.kind === "primary") {
          const queue = pendingPrompts.get(input.sessionID)
          const pending = queue?.shift()
          if (queue && queue.length === 0) pendingPrompts.delete(input.sessionID)
          if (pending) {
            source = "prompt"
            result = routeModel({
              providerID: providerKey,
              kind: "primary",
              prompt: pending.text,
              hasImages: pending.hasImages,
              models,
              promos: promoModels,
              mode: orchestratorMode,
              routes: options.orchestrator.routes,
            })
          } else {
            let last = lastRequestBySession.get(input.sessionID)
            if (last) {
              source = "session"
            } else {
              const history = await loadLastUserPrompt(input.sessionID)
              if (history) {
                const classified = classifyTask(history.text, { hasImages: history.hasImages })
                last = { task: classified.task, hasImages: history.hasImages }
                source = "history"
              } else {
                last = { task: "quick", hasImages: false }
                source = "kind"
              }
            }
            result = routeModel({
              providerID: providerKey,
              kind: "primary",
              task: last.task,
              hasImages: last.hasImages,
              models,
              promos: promoModels,
              mode: orchestratorMode,
              routes: options.orchestrator.routes,
            })
          }
          lastRequestBySession.set(input.sessionID, { task: result.task, hasImages: result.classification.hasImages })
        } else if (input.kind === "title" || input.kind === "compaction") {
          source = "kind"
          result = routeModel({
            providerID: providerKey,
            kind: input.kind,
            models,
            promos: promoModels,
            mode: orchestratorMode,
            routes: options.orchestrator.routes,
          })
        } else {
          source = "kind"
          const last = lastRequestBySession.get(input.sessionID)
          result = routeModel({
            providerID: providerKey,
            kind: "generate",
            task: last?.task ?? "quick",
            hasImages: last?.hasImages ?? false,
            models,
            promos: promoModels,
            mode: orchestratorMode,
            routes: options.orchestrator.routes,
          })
        }

        const selected = result.selected
        const changed = !!selected && selected.modelID.toLowerCase() !== currentModelID.toLowerCase()
        if (changed && selected) {
          const mutable = input.model as unknown as { id: string; providerID: string; variant?: string }
          mutable.id = selected.modelID
          delete mutable.variant
        }
        const reason = selected
          ? changed
            ? selected.reason
            : `${selected.reason} · déjà sélectionné`
          : (result.error ?? "aucun modèle éligible")
        const decision: OrchestratorDecision = {
          at: Date.now(),
          sessionID: input.sessionID,
          kind: input.kind,
          task: result.task,
          providerID: currentProvider,
          fromModelID: currentModelID,
          toModelID: selected?.modelID ?? currentModelID,
          ...(selected?.name ? { modelName: selected.name } : {}),
          changed,
          promo: selected?.promo ?? false,
          discountPercent: selected?.discountPercent ?? 0,
          estimatedCostUsd: selected?.estimatedCostUsd ?? 0,
          listCostUsd: selected?.listCostUsd ?? 0,
          reason,
          source,
        }
        if (result.error) decision.error = result.error
        lastDecision = decision
        emitUpdated()
      } catch (error) {
        console.warn(`${LOG_PREFIX} orchestrateur : ${errorText(error)}`)
      }
    }

    // ------------------------------------------------------------------
    // Live tracking through the server event stream
    // ------------------------------------------------------------------

    const inFlight = new Map<string, { providerID: string; modelID: string }>()

    async function resolveModelFromHistory(
      sessionID: string,
      messageID: string,
    ): Promise<{ providerID: string; modelID: string } | undefined> {
      try {
        const messages = await ctx.session.context({ sessionID })
        for (const item of messages as unknown[]) {
          if (!item || typeof item !== "object") continue
          const message = item as Record<string, unknown>
          if (message.type !== "assistant" || message.id !== messageID) continue
          const model = message.model as Record<string, unknown> | undefined
          if (!model) return undefined
          if (typeof model.providerID === "string" && typeof model.id === "string") {
            return { providerID: model.providerID, modelID: model.id }
          }
        }
      } catch {
        // The message may have been removed or the session may be unavailable.
      }
      return undefined
    }

    let creditTimer: ReturnType<typeof setTimeout> | undefined
    let lastStepRefreshAt = 0

    function scheduleCreditRefresh(): void {
      if (disposed || creditTimer) return
      const delay = Math.max(0, lastStepRefreshAt + STEP_REFRESH_THROTTLE_MS - Date.now())
      creditTimer = setTimeout(() => {
        creditTimer = undefined
        lastStepRefreshAt = Date.now()
        void refreshAndEmit(false).catch(() => {})
      }, delay)
    }

    function handleStepEnded(
      sessionID: string | undefined,
      messageID: string,
      costValue: unknown,
      tokensValue: unknown,
      at?: number,
    ): void {
      const cost = typeof costValue === "number" && Number.isFinite(costValue) ? costValue : 0
      const tokens = tokensFromUnknown(tokensValue) ?? emptyTokens()
      const total = totalTokens(tokens)
      const model = inFlight.get(messageID)
      inFlight.delete(messageID)
      if (cost <= 0 && total <= 0) return

      const finish = (resolved: { providerID: string; modelID: string }) => {
        if (disposed || !isTrackedProvider(resolved.providerID, trackedProviders)) return
        const record = createStepRecord({
          id: messageID,
          providerID: resolved.providerID,
          modelID: resolved.modelID,
          costUsd: cost,
          tokens,
          at: at ?? Date.now(),
          source: "live",
          sessionID,
        })
        if (!record) return
        if (upsertRecord(record)) {
          emitUpdated()
          scheduleCreditRefresh()
        }
      }

      if (model) {
        finish(model)
      } else if (sessionID) {
        // Plugin started in the middle of a step: recover the model from the stored message.
        void resolveModelFromHistory(sessionID, messageID).then((resolved) => {
          if (resolved) finish(resolved)
        })
      }
    }

    function startEventSubscription(): AbortController {
      const controller = new AbortController()
      void (async () => {
        try {
          const stream = ctx.event.subscribe({
            types: ["session.step.started", "session.step.ended", "session.step.failed", "provider.updated"],
            signal: controller.signal,
          })
          for await (const event of stream) {
            if (disposed) break
            if (event.type === "provider.updated") {
              // Pick up the OpenRouter provider (or a rotated key/settings) as soon as it is published.
              if (!creds.apiKey && !creds.managementKey) void refreshAndEmit(false).catch(() => {})
              continue
            }
            const data = event.data as unknown as Record<string, unknown>
            if (event.type === "session.step.started") {
              const messageID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : ""
              const model = data.model as Record<string, unknown> | undefined
              if (!messageID || !model || typeof model.providerID !== "string" || typeof model.id !== "string") continue
              if (isTrackedProvider(model.providerID, trackedProviders)) {
                inFlight.set(messageID, { providerID: model.providerID, modelID: model.id })
              } else {
                inFlight.delete(messageID)
              }
            } else if (event.type === "session.step.ended") {
              const messageID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : ""
              if (!messageID) continue
              handleStepEnded(
                typeof data.sessionID === "string" ? data.sessionID : undefined,
                messageID,
                data.cost,
                data.tokens,
                event.created,
              )
            } else if (event.type === "session.step.failed") {
              const messageID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : ""
              if (!messageID) continue
              handleStepEnded(
                typeof data.sessionID === "string" ? data.sessionID : undefined,
                messageID,
                data.cost,
                data.tokens,
                event.created,
              )
            }
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            console.warn(`${LOG_PREFIX} flux d'événements interrompu : ${errorText(error)}`)
          }
        }
      })()
      return controller
    }

    // ------------------------------------------------------------------
    // One-time history import (recent OpenCode sessions)
    // ------------------------------------------------------------------

    async function runBackfill(): Promise<void> {
      if (disposed || !options.backfill) return
      if (backfill.status !== "pending") return
      const startedAt = Date.now()
      let scanned = 0
      let imported = 0
      let cursor: string | undefined
      backfill = { status: "running", scannedSessions: 0, importedMessages: 0, startedAt }
      emitUpdated()

      try {
        let done = false
        while (!done && !disposed && scanned < options.backfillSessions) {
          const remaining = options.backfillSessions - scanned
          const input: Record<string, unknown> = { limit: Math.min(50, remaining) }
          if (cursor) input.cursor = cursor
          const page = (await ctx.session.list(input as Parameters<typeof ctx.session.list>[0])) as unknown
          const pageRecord = page && typeof page === "object" ? (page as Record<string, unknown>) : undefined
          const rows = Array.isArray(page)
            ? (page as unknown[])
            : Array.isArray(pageRecord?.data)
              ? (pageRecord!.data as unknown[])
              : []
          if (rows.length === 0) break

          for (const item of rows) {
            if (disposed || scanned >= options.backfillSessions) break
            const session = item && typeof item === "object" ? (item as Record<string, unknown>) : undefined
            if (!session || typeof session.id !== "string") continue
            scanned += 1
            const summaryModel =
              session.model && typeof session.model === "object"
                ? (session.model as Record<string, unknown>)
                : undefined
            const summaryProvider = typeof summaryModel?.providerID === "string" ? summaryModel.providerID : ""
            const summaryCost = typeof session.cost === "number" ? session.cost : 0
            const worthScanning = isTrackedProvider(summaryProvider, trackedProviders) || summaryCost > 0
            if (worthScanning) {
              try {
                const messages = await ctx.session.context({ sessionID: session.id })
                const records = extractAssistantRecords(messages, trackedProviders, "backfill", session.id)
                for (const record of records) {
                  if (disposed) break
                  if (upsertRecord(record)) imported += 1
                }
              } catch (error) {
                console.warn(`${LOG_PREFIX} session ${session.id} ignorée pendant l'import : ${errorText(error)}`)
              }
            }
            if (scanned % 10 === 0) {
              backfill = { status: "running", scannedSessions: scanned, importedMessages: imported, startedAt }
              emitUpdated()
            }
          }

          const pageCursor = pageRecord?.cursor as Record<string, unknown> | undefined
          cursor = typeof pageCursor?.next === "string" ? pageCursor.next : undefined
          done = !cursor
        }

        if (disposed) {
          backfill = { status: "pending", scannedSessions: scanned, importedMessages: imported }
          return
        }
        backfill = {
          status: "done",
          scannedSessions: scanned,
          importedMessages: imported,
          startedAt,
          finishedAt: Date.now(),
        }
      } catch (error) {
        backfill = {
          status: "failed",
          scannedSessions: scanned,
          importedMessages: imported,
          startedAt,
          finishedAt: Date.now(),
          error: errorText(error),
        }
      }

      try {
        await ctx.storage.set(BACKFILL_KEY, backfill as unknown as StoredJson)
      } catch (error) {
        console.warn(`${LOG_PREFIX} impossible d'enregistrer l'état d'import : ${errorText(error)}`)
      }
      emitUpdated()
    }

    // ------------------------------------------------------------------
    // Setup: load, register RPC + tools, subscribe, refresh, import
    // ------------------------------------------------------------------

    await loadLedger()

    rpcRegistration = await ctx.rpc.register(OpenRouterCreditsRpc, {
      snapshot: async (input) => {
        const { refresh } = (input ?? {}) as { refresh?: boolean }
        if (refresh) {
          await refreshAndEmit(true)
        } else {
          await ensureLoaded()
        }
        return { snapshot: currentSnapshot() as unknown as Record<string, unknown> }
      },
      configureOrchestrator: async (input) => {
        const args = (input ?? {}) as { enabled?: boolean; mode?: OrchestratorMode }
        if (typeof args.enabled === "boolean") orchestratorEnabled = args.enabled
        if (args.mode === "promo" || args.mode === "eco") orchestratorMode = args.mode
        await rebuildOrchestratorRoutes(false).catch(() => {})
        emitUpdated()
        return { snapshot: currentSnapshot() as unknown as Record<string, unknown> }
      },
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "openrouter_balance",
        description:
          "Get the OpenRouter credit balance and current spend: remaining credit (account balance or key cap), consumed credit, key cap, and today/week/month key usage. Also reports locally tracked OpenCode spend for OpenRouter models. Use when the user asks about their OpenRouter credit, balance, or spend.",
        input: {
          type: "object",
          properties: {
            refresh: {
              type: "boolean",
              description: "Force a fresh OpenRouter API call before answering (default false).",
            },
          },
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const args = (input ?? {}) as { refresh?: boolean }
          if (args.refresh && !context.signal.aborted) {
            await refreshAndEmit(true)
          } else {
            await ensureLoaded()
          }
          const snapshot = currentSnapshot()
          return {
            content: buildBalanceText(snapshot),
            metadata: {
              fetchedAt: snapshot.fetchedAt,
              fetchedOkAt: snapshot.fetchedOkAt,
              source: snapshot.source,
              summary: creditSummary(snapshot),
              localTotals: snapshot.local.totals,
              errors: snapshot.errors,
            },
          }
        },
      })

      editor.add({
        name: "openrouter_usage",
        description:
          "Get OpenRouter usage per model: local OpenCode usage tracked by this plugin (cost, requests, tokens, share per model) and, when a management key is configured, account-wide usage for the current month from OpenRouter Analytics. Use when the user asks which models they used or how much each model cost.",
        input: {
          type: "object",
          properties: {
            refresh: {
              type: "boolean",
              description: "Force a fresh OpenRouter API call before answering (default false).",
            },
            source: {
              type: "string",
              enum: ["local", "account", "both"],
              description: "Which usage source to include: local OpenCode tracking, OpenRouter account analytics, or both (default both).",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 100,
              description: "Maximum models to list per section (default 10).",
            },
          },
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const args = (input ?? {}) as { refresh?: boolean; source?: "local" | "account" | "both"; limit?: number }
          if (args.refresh && !context.signal.aborted) {
            await refreshAndEmit(true)
          } else {
            await ensureLoaded()
          }
          const snapshot = currentSnapshot()
          const source = args.source === "local" || args.source === "account" || args.source === "both" ? args.source : "both"
          const limit = Math.max(1, Math.min(100, Math.floor(readNumberOption(args.limit, 10))))
          return {
            content: buildUsageText(snapshot, { source, limit }),
            metadata: {
              fetchedAt: snapshot.fetchedAt,
              fetchedOkAt: snapshot.fetchedOkAt,
              source: snapshot.source,
              localTotals: snapshot.local.totals,
              localModels: snapshot.local.models.slice(0, limit),
              accountUsage: snapshot.accountUsage
                ? {
                    start: snapshot.accountUsage.start,
                    end: snapshot.accountUsage.end,
                    totals: snapshot.accountUsage.totals,
                    models: snapshot.accountUsage.models.slice(0, limit),
                    truncated: snapshot.accountUsage.truncated,
                  }
                : undefined,
              errors: snapshot.errors,
            },
          }
        },
      })

      editor.add({
        name: "openrouter_promos",
        description:
          "List the OpenRouter models currently on promotion (discounted pricing): discount percentage, input/output price per million tokens, context length and recent request count from OpenRouter analytics. Defaults to the 5 best deals sorted by discount (largest first, ties broken by popularity); use sort=popularity for the most used promo models first. Use when the user asks which OpenRouter models are on sale or which promo models are worth it right now.",
        input: {
          type: "object",
          properties: {
            refresh: {
              type: "boolean",
              description: "Force a fresh OpenRouter catalog call before answering (default false).",
            },
            sort: {
              type: "string",
              enum: ["discount", "popularity"],
              description: "Sort order: strongest discount first (default), or most used promo models first.",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 50,
              description: "Maximum models to list (default 5).",
            },
          },
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const args = (input ?? {}) as { refresh?: boolean; sort?: PromoSort; limit?: number }
          if (args.refresh && !context.signal.aborted) {
            await refreshAndEmit(true)
          } else {
            await ensureLoaded()
          }
          const snapshot = currentSnapshot()
          const sort: PromoSort = args.sort === "popularity" ? "popularity" : "discount"
          const limit = Math.max(1, Math.min(50, Math.floor(readNumberOption(args.limit, 5))))
          const promoted = snapshot.promos ? rankPromos(snapshot.promos.models, sort).slice(0, limit) : []
          return {
            content: buildPromosText(snapshot, { sort, limit }),
            metadata: {
              fetchedAt: snapshot.fetchedAt,
              fetchedOkAt: snapshot.fetchedOkAt,
              source: snapshot.source,
              sort,
              totalDiscounted: snapshot.promos?.totalDiscounted ?? 0,
              promos: promoted,
              errors: snapshot.errors,
            },
          }
        },
      })

      editor.add({
        name: "openrouter_orchestrator",
        description:
          "Show the OpenRouter model orchestrator: which model is automatically chosen for each task (quick, code, reasoning, writing, translation, summarization, vision) with effective promo pricing and estimated cost per request. Also recommends a model for a given prompt/task, optionally previews mode=eco, and with apply=true switches the current session's selected model to that route. The orchestrator itself automatically switches OpenRouter models per request: mode=promo picks the cheapest eligible promotional model (fallback: cheapest overall), mode=eco picks the absolute cheapest eligible model with promo prices applied. Use when the user asks which model should be used for a task, which promo model is cheapest, or how to cut model costs.",
        input: {
          type: "object",
          properties: {
            refresh: {
              type: "boolean",
              description: "Force a fresh OpenRouter promo catalog and model list refresh before answering (default false).",
            },
            prompt: {
              type: "string",
              description: "Prompt or task description to classify and route to the best model.",
            },
            task: {
              type: "string",
              enum: [...ORCHESTRATOR_TASKS],
              description: "Force a task instead of classifying the prompt.",
            },
            mode: {
              type: "string",
              enum: ["promo", "eco"],
              description: "Preview routing in this mode: promo (cheapest promo model) or eco (absolute cheapest with promo prices). Defaults to the current orchestrator mode.",
            },
            apply: {
              type: "boolean",
              description: "Switch the current session's selected model to the recommended route (default false). Without prompt/task, applies the quick task route.",
            },
          },
          additionalProperties: false,
        },
        options: { codemode: true },
        execute: async (input, context) => {
          const args = (input ?? {}) as {
            refresh?: boolean
            prompt?: string
            task?: string
            mode?: string
            apply?: boolean
          }
          if (args.refresh && !context.signal.aborted) {
            await refreshAndEmit(true)
          } else {
            await ensureLoaded()
          }
          await rebuildOrchestratorRoutes(false).catch(() => {})
          const snapshot = currentSnapshot()

          const forcedTask = readOrchestratorTask(args.task)
          const wantsRecommendation = args.prompt !== undefined || forcedTask !== undefined || args.apply === true
          if (!wantsRecommendation) {
            return {
              content: buildOrchestratorText(snapshot),
              metadata: {
                fetchedAt: snapshot.fetchedAt,
                fetchedOkAt: snapshot.fetchedOkAt,
                source: snapshot.source,
                orchestrator: snapshot.orchestrator,
                errors: snapshot.errors,
              },
            }
          }

          const mode: OrchestratorMode =
            args.mode === "eco" ? "eco" : args.mode === "promo" ? "promo" : orchestratorMode
          const providerID = orchestratorProviderID()
          const models = await loadAvailableModels(false)
          const promoModels = promos?.models ?? snapshot.promos?.models ?? []
          const result = routeModel({
            providerID,
            kind: "primary",
            ...(forcedTask ? { task: forcedTask } : { prompt: args.prompt ?? "" }),
            models,
            promos: promoModels,
            mode,
            routes: options.orchestrator.routes,
          })

          let applied = false
          let applyError: string | undefined
          if (args.apply === true && result.selected) {
            const sessionID = context.sessionID
            if (!sessionID) {
              applyError = "session inconnue"
            } else {
              try {
                await ctx.session.switchModel({
                  sessionID,
                  model: { id: result.selected.modelID, providerID: result.selected.providerID },
                })
                applied = true
              } catch (error) {
                applyError = errorText(error)
              }
            }
          }

          return {
            content: buildRouteRecommendationText(result, { mode, providerID, applied, applyError }),
            metadata: {
              fetchedAt: snapshot.fetchedAt,
              fetchedOkAt: snapshot.fetchedOkAt,
              source: snapshot.source,
              mode,
              providerID,
              task: result.task,
              classification: result.classification,
              selected: result.selected,
              alternatives: result.alternatives,
              eligibleCount: result.eligibleCount,
              promoEligibleCount: result.promoEligibleCount,
              requiredContextTokens: result.requiredContextTokens,
              applied,
              applyError,
              error: result.error,
              orchestrator: snapshot.orchestrator,
              errors: snapshot.errors,
            },
          }
        },
      })
    })

    try {
      const promptRegistration = await ctx.session.hook("prompt", (input) => {
        capturePrompt(input.sessionID, typeof input.messageID === "string" ? input.messageID : undefined, input.prompt)
      })
      orchestratorHooks.push(promptRegistration)
      const resolveRegistration = await ctx.session.hook("experimental.model.resolve", (input) =>
        handleModelResolve(input as unknown as ModelResolveInput),
      )
      orchestratorHooks.push(resolveRegistration)
    } catch (error) {
      orchestratorHookError = `Hooks de l'orchestrateur indisponibles : ${errorText(error)}`
      console.warn(`${LOG_PREFIX} ${orchestratorHookError}`)
    }

    const eventController = startEventSubscription()
    initialRefresh = refreshRemote(false).then(async () => {
      await rebuildOrchestratorRoutes(true).catch(() => {})
      emitUpdated()
    })
    void initialRefresh.catch(() => {})
    void runBackfill().catch((error) => console.warn(`${LOG_PREFIX} import initial : ${errorText(error)}`))

    const periodicTimer = setInterval(() => {
      void refreshAndEmit(false).catch(() => {})
    }, options.refreshIntervalMs)

    return async () => {
      disposed = true
      clearInterval(periodicTimer)
      if (creditTimer) clearTimeout(creditTimer)
      cancelNoKeyRetry()
      eventController.abort()
      for (const hook of orchestratorHooks) {
        try {
          await hook.dispose()
        } catch {
          // Hook registrations are also disposed by the plugin lifecycle.
        }
      }
      try {
        await rpcRegistration?.dispose()
      } catch {
        // The registration is also disposed by the plugin lifecycle.
      }
      await persistChain.catch(() => {})
    }
  },
})
