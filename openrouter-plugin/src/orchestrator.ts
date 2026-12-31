import {
  DEFAULT_ORCHESTRATOR_OPTIONS,
  type OrchestratorKind,
  type OrchestratorMode,
  type OrchestratorOptions,
  type OrchestratorRoute,
  type OrchestratorTask,
  type OrchestratorTaskRoutes,
  type PromoModel,
  type Snapshot,
} from "./types.ts"

export const ORCHESTRATOR_TASKS: readonly OrchestratorTask[] = [
  "quick",
  "code",
  "reasoning",
  "writing",
  "translation",
  "summarization",
  "vision",
]

export const ORCHESTRATOR_KINDS: readonly OrchestratorKind[] = ["primary", "compaction", "title", "generate"]

export const ORCHESTRATOR_TASK_LABELS: Record<OrchestratorTask, string> = {
  quick: "Rapide",
  code: "Code",
  reasoning: "Raisonnement",
  writing: "Rédaction",
  translation: "Traduction",
  summarization: "Résumé",
  vision: "Vision",
}

export function isOrchestratorTask(value: unknown): value is OrchestratorTask {
  return typeof value === "string" && (ORCHESTRATOR_TASKS as readonly string[]).includes(value)
}

export function readOrchestratorTask(value: unknown): OrchestratorTask | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  return isOrchestratorTask(normalized) ? normalized : undefined
}

export function parseOrchestratorMode(value: unknown): OrchestratorMode | undefined {
  if (typeof value !== "string") return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === "promo" || normalized === "promos" || normalized === "promotion" || normalized === "promotions") {
    return "promo"
  }
  if (
    normalized === "eco" ||
    normalized === "éco" ||
    normalized === "economique" ||
    normalized === "économique" ||
    normalized === "cheapest" ||
    normalized === "price" ||
    normalized === "prix"
  ) {
    return "eco"
  }
  return undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function parseApplyTo(value: unknown): OrchestratorKind[] | undefined {
  if (value === undefined || value === null) return undefined
  const raw: unknown[] = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : []
  if (raw.length === 0 && !Array.isArray(value)) return undefined
  const parsed: OrchestratorKind[] = []
  for (const item of raw) {
    if (typeof item !== "string") continue
    const normalized = item.trim().toLowerCase()
    if ((ORCHESTRATOR_KINDS as readonly string[]).includes(normalized) && !parsed.includes(normalized as OrchestratorKind)) {
      parsed.push(normalized as OrchestratorKind)
    }
  }
  if (Array.isArray(value) && value.length === 0) return []
  return parsed.length > 0 ? parsed : undefined
}

function parseTaskRoutes(value: unknown): OrchestratorTaskRoutes {
  const record = asRecord(value)
  const routes: OrchestratorTaskRoutes = {}
  if (!record) return routes
  for (const task of ORCHESTRATOR_TASKS) {
    const route = record[task]
    if (typeof route !== "string") continue
    const trimmed = route.trim()
    if (trimmed) routes[task] = trimmed
  }
  return routes
}

/** Parse the `orchestrator` plugin option (boolean, mode string, or object). */
export function parseOrchestratorOptions(raw: unknown): OrchestratorOptions {
  const defaults: OrchestratorOptions = {
    enabled: DEFAULT_ORCHESTRATOR_OPTIONS.enabled,
    mode: DEFAULT_ORCHESTRATOR_OPTIONS.mode,
    applyTo: [...DEFAULT_ORCHESTRATOR_OPTIONS.applyTo],
    routes: { ...DEFAULT_ORCHESTRATOR_OPTIONS.routes },
  }
  if (raw === undefined || raw === null) return defaults
  if (typeof raw === "boolean") return { ...defaults, enabled: raw }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase()
    if (["off", "false", "none", "disabled", "disable", "non"].includes(trimmed)) {
      return { ...defaults, enabled: false }
    }
    const mode = parseOrchestratorMode(raw)
    return mode ? { ...defaults, mode, enabled: true } : defaults
  }
  const record = asRecord(raw)
  if (!record) return defaults

  let enabled = record.enabled !== false
  const rawMode = record.mode
  let mode = parseOrchestratorMode(rawMode) ?? defaults.mode
  if (
    typeof rawMode === "string" &&
    ["off", "false", "none", "disabled", "disable", "non"].includes(rawMode.trim().toLowerCase())
  ) {
    enabled = false
  }
  if (rawMode === false) enabled = false
  const applyTo = parseApplyTo(record.applyTo) ?? defaults.applyTo
  const routes = parseTaskRoutes(record.routes)
  return { enabled, mode, applyTo, routes }
}

// ---------------------------------------------------------------------------
// Task classification (pure heuristics, French + English)
// ---------------------------------------------------------------------------

type KeywordMap = Record<Exclude<OrchestratorTask, "quick" | "vision">, Array<[string, number]>>

const TASK_KEYWORDS: KeywordMap = {
  code: [
    ["code", 2],
    ["coder", 2],
    ["bug", 2],
    ["debug", 3],
    ["debugger", 2],
    ["refactor", 3],
    ["refactoring", 3],
    ["refactoriser", 3],
    ["compile", 2],
    ["compiler", 2],
    ["stack trace", 3],
    ["traceback", 3],
    ["exception", 2],
    ["typescript", 3],
    ["javascript", 3],
    ["python", 3],
    ["rust", 3],
    ["golang", 3],
    ["java", 3],
    ["kotlin", 3],
    ["swift", 3],
    ["php", 3],
    ["ruby", 3],
    ["sql", 3],
    ["regex", 3],
    ["pull request", 3],
    ["unit test", 3],
    ["tests unitaires", 3],
    ["lint", 2],
    ["bugfix", 3],
    ["corrige", 2],
    ["corriger", 2],
    ["implementation", 2],
    ["implémenter", 2],
    ["implementer", 2],
    ["développe", 2],
    ["developpe", 2],
    ["développer", 2],
    ["developper", 2],
    ["programme", 2],
    ["programmer", 2],
    ["script", 2],
    ["fonction", 2],
    ["function", 2],
    ["classe", 1],
    ["class", 1],
    ["composant", 2],
    ["component", 2],
    ["endpoint", 2],
    ["api", 2],
    ["git", 2],
    ["commit", 2],
    ["merge", 2],
    ["rebase", 2],
    ["docker", 2],
    ["bash", 2],
    ["npm", 2],
    ["bun", 2],
    ["package.json", 2],
    ["json", 1],
    ["yaml", 1],
    ["css", 2],
    ["html", 2],
    ["terminal", 2],
    ["crash", 2],
    ["erreur", 1],
    ["error", 1],
    ["fix", 2],
    ["patch", 2],
    ["build", 1],
    ["deploy", 2],
    ["test", 1],
    ["tests", 1],
  ],
  reasoning: [
    ["architecture", 2],
    ["conception", 2],
    ["concevoir", 2],
    ["plan", 2],
    ["planifier", 2],
    ["planification", 2],
    ["stratégie", 2],
    ["strategie", 2],
    ["analyser", 2],
    ["analyse", 2],
    ["analyze", 2],
    ["analysez", 2],
    ["compare", 2],
    ["comparer", 2],
    ["comparaison", 2],
    ["pourquoi", 2],
    ["why", 2],
    ["explique", 2],
    ["expliquer", 2],
    ["explication", 2],
    ["explain", 2],
    ["raisonnement", 2],
    ["raisonner", 2],
    ["logique", 2],
    ["math", 2],
    ["mathématique", 2],
    ["mathematique", 2],
    ["preuve", 2],
    ["prouver", 2],
    ["optimise", 2],
    ["optimiser", 2],
    ["optimisation", 2],
    ["arbitrage", 2],
    ["trade-off", 2],
    ["tradeoff", 2],
    ["benchmark", 2],
    ["évalue", 2],
    ["evalue", 2],
    ["évaluer", 2],
    ["evaluer", 2],
    ["évaluation", 2],
    ["evaluation", 2],
    ["audit", 2],
    ["sécurité", 2],
    ["securite", 2],
    ["security", 2],
    ["performance", 2],
    ["algorithme", 2],
    ["algorithm", 2],
    ["complexité", 2],
    ["complexite", 2],
    ["décision", 2],
    ["decision", 2],
    ["choisir", 2],
    ["choix", 2],
    ["estimation", 2],
    ["estimer", 2],
    ["review", 1],
    ["revue", 1],
    ["critique", 1],
    ["risque", 2],
    ["risques", 2],
    ["avantage", 1],
    ["inconvénient", 1],
    ["inconvenient", 1],
    ["système", 1],
    ["systeme", 1],
    ["distribué", 2],
    ["distribue", 2],
    ["migration", 2],
    ["how", 1],
    ["comment", 1],
  ],
  writing: [
    ["rédige", 2],
    ["redige", 2],
    ["rédiger", 2],
    ["rediger", 2],
    ["rédaction", 2],
    ["redaction", 2],
    ["écris", 2],
    ["ecris", 2],
    ["écrire", 2],
    ["ecrire", 2],
    ["write", 2],
    ["draft", 2],
    ["rewrite", 2],
    ["reformule", 2],
    ["reformuler", 2],
    ["paraphrase", 2],
    ["paraphraser", 2],
    ["copywriting", 2],
    ["email", 2],
    ["mail", 2],
    ["lettre", 2],
    ["article", 2],
    ["blog", 2],
    ["post", 1],
    ["newsletter", 2],
    ["annonce", 2],
    ["poème", 2],
    ["poeme", 2],
    ["poem", 2],
    ["story", 2],
    ["histoire", 2],
    ["essai", 2],
    ["essay", 2],
    ["documentation", 2],
    ["readme", 2],
    ["changelog", 2],
    ["description", 1],
    ["commentaire", 1],
    ["message", 1],
    ["réponse", 1],
    ["reponse", 1],
    ["réponds", 1],
    ["reponds", 1],
    ["répondre", 1],
    ["repondre", 1],
    ["corrige le texte", 4],
    ["orthographe", 2],
    ["style", 1],
    ["ton", 1],
  ],
  translation: [
    ["traduis", 4],
    ["traduire", 4],
    ["traduction", 4],
    ["traduit", 4],
    ["translate", 4],
    ["translation", 4],
    ["en anglais", 2],
    ["en francais", 2],
    ["en français", 2],
    ["en espagnol", 2],
    ["en allemand", 2],
    ["en italien", 2],
    ["en portugais", 2],
    ["to english", 2],
    ["to french", 2],
    ["to spanish", 2],
    ["to german", 2],
    ["into english", 2],
    ["into french", 2],
    ["version anglaise", 2],
    ["version française", 2],
    ["version francaise", 2],
    ["localise", 2],
    ["localiser", 2],
    ["localisation", 2],
    ["i18n", 2],
  ],
  summarization: [
    ["résume", 4],
    ["resume", 4],
    ["résumer", 4],
    ["resumer", 4],
    ["synthèse", 4],
    ["synthese", 4],
    ["synthétise", 4],
    ["synthetise", 4],
    ["synthétiser", 4],
    ["synthetiser", 4],
    ["summarize", 4],
    ["summarise", 4],
    ["summary", 4],
    ["tldr", 4],
    ["tl;dr", 4],
    ["tl dr", 4],
    ["condense", 4],
    ["condenser", 4],
    ["digest", 4],
    ["en bref", 2],
    ["points clés", 2],
    ["points cles", 2],
    ["abrégé", 2],
    ["abrege", 2],
    ["abréger", 2],
    ["abreger", 2],
    ["extrait", 1],
    ["extract", 1],
  ],
}

const TASK_PRIORITY: readonly OrchestratorTask[] = [
  "translation",
  "summarization",
  "code",
  "writing",
  "reasoning",
  "quick",
]

const SCORE_THRESHOLD = 2

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
}

function hasKeyword(normalizedText: string, keyword: string): boolean {
  const normalizedKeyword = normalizeText(keyword)
  const escaped = normalizedKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(normalizedText)
}

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|bmp|svg|tiff?)(?:[?#].*)?$/i
const IMAGE_HINT = /(^|[^a-z])(image|photo|screenshot|capture d'ecran|screen capture)([^a-z]|$)/i

/** True when prompt attachments include an image (by URI, file name or description). */
export function hasImageAttachment(attachments: unknown): boolean {
  if (!Array.isArray(attachments)) return false
  for (const item of attachments) {
    const record = asRecord(item)
    if (!record) continue
    for (const value of [record.uri, record.name]) {
      if (typeof value !== "string") continue
      const trimmed = value.trim()
      if (!trimmed) continue
      if (/^data:image\//i.test(trimmed) || IMAGE_EXTENSION.test(trimmed) || IMAGE_EXTENSION.test(trimmed.split(/[?#]/)[0] ?? "")) {
        return true
      }
    }
    if (typeof record.description === "string" && IMAGE_HINT.test(normalizeText(record.description))) return true
  }
  return false
}

export interface TaskClassification {
  task: OrchestratorTask
  confidence: number
  matched: string[]
  hasImages: boolean
  reason: string
  source: "heuristic" | "explicit" | "kind"
}

/** Classify a user prompt into a routing task. Heuristic, deterministic and language-agnostic (FR/EN). */
export function classifyTask(text: string, options: { hasImages?: boolean } = {}): TaskClassification {
  const raw = typeof text === "string" ? text : ""
  const hasImages = options.hasImages === true
  if (hasImages) {
    return {
      task: "vision",
      confidence: 1,
      matched: ["image jointe"],
      hasImages: true,
      reason: "image jointe à la requête",
      source: "heuristic",
    }
  }
  const normalized = normalizeText(raw)
  if (!normalized.trim()) {
    return { task: "quick", confidence: 0, matched: [], hasImages: false, reason: "aucun texte", source: "heuristic" }
  }

  const scores = new Map<OrchestratorTask, number>()
  const matches = new Map<OrchestratorTask, string[]>()
  for (const task of ["code", "reasoning", "writing", "translation", "summarization"] as const) {
    let score = 0
    const matched: string[] = []
    const seen = new Set<string>()
    for (const [keyword, weight] of TASK_KEYWORDS[task]) {
      // Accent variants normalize to the same keyword; count each keyword once.
      const key = normalizeText(keyword)
      if (seen.has(key)) continue
      seen.add(key)
      if (hasKeyword(normalized, keyword)) {
        score += weight
        matched.push(keyword)
      }
    }
    if (score > 0) {
      scores.set(task, score)
      matches.set(task, matched)
    }
  }
  if (/```|~~~/.test(raw)) {
    scores.set("code", (scores.get("code") ?? 0) + 5)
    matches.set("code", [...(matches.get("code") ?? []), "bloc de code"])
  }

  let bestTask: OrchestratorTask = "quick"
  let bestScore = 0
  for (const task of TASK_PRIORITY) {
    const score = scores.get(task) ?? 0
    if (score > bestScore) {
      bestScore = score
      bestTask = task
    }
  }
  if (bestScore < SCORE_THRESHOLD) {
    return {
      task: "quick",
      confidence: 0,
      matched: [],
      hasImages: false,
      reason: "aucun signal de tâche fort",
      source: "heuristic",
    }
  }
  const matched = (matches.get(bestTask) ?? []).slice(0, 5)
  return {
    task: bestTask,
    confidence: Math.min(1, bestScore / 8),
    matched,
    hasImages: false,
    reason: `mots-clés : ${matched.join(", ")}`,
    source: "heuristic",
  }
}

// ---------------------------------------------------------------------------
// Model normalization and pricing
// ---------------------------------------------------------------------------

export interface OrchestratorCostTier {
  input: number
  output: number
  /** Context size from which this tier applies (USD per million tokens). */
  contextSize?: number
}

export interface OrchestratorModelInfo {
  providerID: string
  modelID: string
  name: string
  enabled: boolean
  status?: string
  type?: string
  contextLength: number
  maxOutputTokens?: number
  tools: boolean
  inputModalities?: string[]
  cost: OrchestratorCostTier[]
  promotion?: { factor: number; until?: string }
}

/** Accepts the raw OpenCode model list shape (and loose fixture variants) and keeps what routing needs. */
export function normalizeModelInfo(raw: unknown): OrchestratorModelInfo | undefined {
  const record = asRecord(raw)
  if (!record) return undefined
  const providerID = typeof record.providerID === "string" ? record.providerID.trim() : ""
  if (!providerID) return undefined
  let modelID = typeof record.modelID === "string" ? record.modelID.trim() : ""
  if (!modelID && typeof record.id === "string") {
    modelID = record.id.trim()
    if (modelID.toLowerCase().startsWith(`${providerID.toLowerCase()}/`)) {
      modelID = modelID.slice(providerID.length + 1)
    }
  }
  if (!modelID) return undefined

  const capabilities = asRecord(record.capabilities)
  const limit = asRecord(record.limit)
  const costs: OrchestratorCostTier[] = []
  if (Array.isArray(record.cost)) {
    for (const entry of record.cost) {
      const cost = asRecord(entry)
      if (!cost) continue
      const input = finiteNumber(cost.input)
      const output = finiteNumber(cost.output)
      if (input === undefined || output === undefined) continue
      const tier = asRecord(cost.tier)
      const size = tier && tier.type === "context" ? finiteNumber(tier.size) : undefined
      const normalized: OrchestratorCostTier = { input: Math.max(0, input), output: Math.max(0, output) }
      if (size !== undefined && size > 0) normalized.contextSize = size
      costs.push(normalized)
    }
  }
  const inputModalities = Array.isArray(capabilities?.input)
    ? capabilities.input
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim().toLowerCase())
    : undefined
  const promotionRecord = asRecord(asRecord(record.experimental)?.promotion)
  const factor = promotionRecord ? finiteNumber(promotionRecord.factor) : undefined
  const promotion =
    promotionRecord && factor !== undefined
      ? {
          factor,
          until: typeof promotionRecord.until === "string" && promotionRecord.until.trim() ? promotionRecord.until.trim() : undefined,
        }
      : undefined

  return {
    providerID,
    modelID,
    name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : modelID,
    enabled: record.enabled !== false,
    status: typeof record.status === "string" ? record.status : undefined,
    type: typeof record.type === "string" ? record.type : undefined,
    contextLength: Math.max(0, finiteNumber(limit?.context) ?? 0),
    maxOutputTokens: limit && finiteNumber(limit.output) !== undefined ? Math.max(0, finiteNumber(limit.output)!) : undefined,
    tools: capabilities && typeof capabilities.tools === "boolean" ? capabilities.tools : true,
    inputModalities,
    cost: costs,
    promotion,
  }
}

function canonicalModelKey(value: string): string {
  let key = value.trim().toLowerCase().replace(/^~+/, "")
  const colon = key.indexOf(":")
  if (colon > 0) key = key.slice(0, colon)
  key = key.replace(/-\d{8}$/i, "").replace(/-latest$/i, "").replace(/-\d{8}$/i, "")
  return key
}

function promoBetter(candidate: PromoModel, current: PromoModel): boolean {
  if (candidate.promptPerMillionUsd !== current.promptPerMillionUsd) {
    return candidate.promptPerMillionUsd < current.promptPerMillionUsd
  }
  if (candidate.completionPerMillionUsd !== current.completionPerMillionUsd) {
    return candidate.completionPerMillionUsd < current.completionPerMillionUsd
  }
  if (candidate.discountPercent !== current.discountPercent) return candidate.discountPercent > current.discountPercent
  return candidate.requests > current.requests
}

interface PromoLookup {
  exact: Map<string, PromoModel>
  alias: Map<string, PromoModel>
  canonical: Map<string, PromoModel>
}

function buildPromoLookup(promos: readonly PromoModel[] | undefined): PromoLookup {
  const lookup: PromoLookup = { exact: new Map(), alias: new Map(), canonical: new Map() }
  for (const promo of promos ?? []) {
    if (!promo || typeof promo.id !== "string" || !promo.id.trim()) continue
    const id = promo.id.trim().toLowerCase()
    const entries: Array<[Map<string, PromoModel>, string]> = [
      [lookup.exact, id],
      [lookup.alias, id.replace(/^~+/, "")],
      [lookup.canonical, canonicalModelKey(id)],
    ]
    for (const [map, key] of entries) {
      if (!key) continue
      const current = map.get(key)
      if (!current || promoBetter(promo, current)) map.set(key, promo)
    }
  }
  return lookup
}

function findPromo(lookup: PromoLookup, modelID: string): PromoModel | undefined {
  const id = modelID.trim().toLowerCase()
  return (
    lookup.exact.get(id) ??
    lookup.alias.get(id) ??
    lookup.canonical.get(canonicalModelKey(modelID)) ??
    lookup.canonical.get(id.replace(/^~+/, ""))
  )
}

function activeModelPromotion(
  model: OrchestratorModelInfo,
  now: number,
): { factor: number; discountPercent: number } | undefined {
  const promotion = model.promotion
  if (!promotion || !(promotion.factor >= 0 && promotion.factor < 1)) return undefined
  if (promotion.until) {
    const until = promotion.until.trim()
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(until)
    const untilMs = Date.parse(dateOnly ? `${until}T00:00:00Z` : until)
    if (Number.isFinite(untilMs) && now >= untilMs) return undefined
  }
  return {
    factor: promotion.factor,
    discountPercent: Math.max(0.1, Math.round((1 - promotion.factor) * 1000) / 10),
  }
}

function costForInput(model: OrchestratorModelInfo, inputTokens: number): OrchestratorCostTier | undefined {
  if (model.cost.length === 0) return undefined
  const base = model.cost.find((tier) => tier.contextSize === undefined)
  const tiers = model.cost
    .filter((tier): tier is OrchestratorCostTier & { contextSize: number } => tier.contextSize !== undefined)
    .sort((a, b) => a.contextSize - b.contextSize)
  const applicable = tiers.filter((tier) => tier.contextSize <= inputTokens)
  if (applicable.length > 0) return applicable[applicable.length - 1]
  return base ?? tiers[0]
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

interface TaskProfile {
  minContext: number
  baseInputTokens: number
  baseOutputTokens: number
  promptOutputRatio: number
  requiresVision?: boolean
}

/** Typical request sizes per task. They drive both eligibility (context) and the input/output cost weighting. */
export const TASK_PROFILES: Record<OrchestratorTask, TaskProfile> = {
  quick: { minContext: 8_000, baseInputTokens: 1_800, baseOutputTokens: 250, promptOutputRatio: 0.2 },
  code: { minContext: 32_000, baseInputTokens: 6_000, baseOutputTokens: 1_500, promptOutputRatio: 0.15 },
  reasoning: { minContext: 32_000, baseInputTokens: 5_000, baseOutputTokens: 2_000, promptOutputRatio: 0.35 },
  writing: { minContext: 8_000, baseInputTokens: 1_500, baseOutputTokens: 1_200, promptOutputRatio: 0.6 },
  translation: { minContext: 8_000, baseInputTokens: 1_000, baseOutputTokens: 1_000, promptOutputRatio: 0.9 },
  summarization: { minContext: 32_000, baseInputTokens: 7_000, baseOutputTokens: 800, promptOutputRatio: 0.08 },
  vision: { minContext: 8_000, baseInputTokens: 3_000, baseOutputTokens: 800, promptOutputRatio: 0.15, requiresVision: true },
}

export interface SelectedModel {
  providerID: string
  modelID: string
  name: string
  promo: boolean
  promoId?: string
  discountPercent: number
  inputPerMillionUsd: number
  outputPerMillionUsd: number
  listInputPerMillionUsd: number
  listOutputPerMillionUsd: number
  estimatedInputTokens: number
  estimatedOutputTokens: number
  estimatedCostUsd: number
  listCostUsd: number
  contextLength: number
  forced: boolean
  reason: string
}

export interface RouteModelRequest {
  providerID: string
  kind: OrchestratorKind
  /** Explicit task; when omitted the prompt (or the request kind) decides. */
  task?: OrchestratorTask
  prompt?: string
  hasImages?: boolean
  models: readonly OrchestratorModelInfo[]
  promos?: readonly PromoModel[]
  mode: OrchestratorMode
  routes?: OrchestratorTaskRoutes
  now?: number
}

export interface RouteModelResult {
  task: OrchestratorTask
  kind: OrchestratorKind
  mode: OrchestratorMode
  classification: TaskClassification
  selected?: SelectedModel
  alternatives: SelectedModel[]
  route?: OrchestratorRoute
  eligibleCount: number
  promoEligibleCount: number
  requiredTools: boolean
  requiredVision: boolean
  requiredContextTokens: number
  estimatedInputTokens: number
  estimatedOutputTokens: number
  forcedRoute?: string
  forcedFallback?: boolean
  error?: string
}

interface Requirements {
  needsTools: boolean
  needsVision: boolean
  minContext: number
  inputTokens: number
  outputTokens: number
}

function estimatePromptTokens(text: string | undefined): number {
  const length = typeof text === "string" ? text.trim().length : 0
  return length > 0 ? Math.ceil(length / 4) : 0
}

function requirementText(requirements: Requirements): string {
  const parts: string[] = []
  if (requirements.needsTools) parts.push("outils")
  if (requirements.needsVision) parts.push("entrée image")
  parts.push(`contexte ≥ ${Math.ceil(requirements.minContext / 1000)} k`)
  parts.push(`sortie ≥ ${Math.ceil(requirements.outputTokens)} tokens`)
  return parts.join(", ")
}

type CandidateCheck = { ok: true; baseCost: OrchestratorCostTier } | { ok: false; reason: string }

function checkCandidate(model: OrchestratorModelInfo, requirements: Requirements): CandidateCheck {
  if (model.type && model.type !== "chat") return { ok: false, reason: "type non chat" }
  if (model.status === "deprecated") return { ok: false, reason: "modèle déprécié" }
  const baseCost = costForInput(model, Math.max(1, requirements.inputTokens))
  if (!baseCost) return { ok: false, reason: "tarif inconnu" }
  if (model.contextLength > 0 && model.contextLength < requirements.minContext) {
    return { ok: false, reason: `contexte ${Math.round(model.contextLength / 1000)} k < ${Math.round(requirements.minContext / 1000)} k` }
  }
  if (model.maxOutputTokens !== undefined && model.maxOutputTokens > 0 && model.maxOutputTokens < requirements.outputTokens) {
    return { ok: false, reason: `sortie max ${model.maxOutputTokens} < ${Math.ceil(requirements.outputTokens)}` }
  }
  if (requirements.needsTools && !model.tools) return { ok: false, reason: "outils non supportés" }
  if (requirements.needsVision && !(model.inputModalities ?? []).includes("image")) {
    return { ok: false, reason: "entrée image non supportée" }
  }
  return { ok: true, baseCost }
}

function matchesRouteOverride(model: OrchestratorModelInfo, override: string, providerID: string): boolean {
  const wanted = override.trim().toLowerCase()
  const full = `${model.providerID}/${model.modelID}`.toLowerCase()
  const modelID = model.modelID.toLowerCase()
  if (full === wanted || modelID === wanted) return true
  const prefix = `${providerID.toLowerCase()}/`
  if (wanted.startsWith(prefix)) return modelID === wanted.slice(prefix.length)
  return false
}

interface EvaluatedCandidate extends SelectedModel {
  promoRequests: number
  promoContext: number
}

function evaluateCandidate(
  model: OrchestratorModelInfo,
  baseCost: OrchestratorCostTier,
  inputTokens: number,
  outputTokens: number,
  lookup: PromoLookup,
  now: number,
): EvaluatedCandidate {
  const listInput = baseCost.input
  const listOutput = baseCost.output
  let input = listInput
  let output = listOutput
  let promo = false
  let discountPercent = 0
  let promoId: string | undefined
  let promoRequests = 0
  let promoContext = 0

  const catalogPromo = findPromo(lookup, model.modelID)
  if (catalogPromo) {
    input = Math.min(listInput, Math.max(0, catalogPromo.promptPerMillionUsd))
    output = Math.min(listOutput, Math.max(0, catalogPromo.completionPerMillionUsd))
    discountPercent = Math.max(0, catalogPromo.discountPercent)
    promo = discountPercent > 0 || input < listInput || output < listOutput
    promoId = catalogPromo.id
    promoRequests = catalogPromo.requests
    promoContext = catalogPromo.contextLength
  } else {
    const active = activeModelPromotion(model, now)
    if (active) {
      input = listInput * active.factor
      output = listOutput * active.factor
      discountPercent = active.discountPercent
      promo = true
    }
  }

  const estimatedCostUsd = (input * inputTokens + output * outputTokens) / 1_000_000
  const listCostUsd = (listInput * inputTokens + listOutput * outputTokens) / 1_000_000
  return {
    providerID: model.providerID,
    modelID: model.modelID,
    name: catalogPromo?.name?.trim() || model.name,
    promo,
    ...(promoId ? { promoId } : {}),
    discountPercent,
    inputPerMillionUsd: input,
    outputPerMillionUsd: output,
    listInputPerMillionUsd: listInput,
    listOutputPerMillionUsd: listOutput,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
    estimatedCostUsd,
    listCostUsd,
    contextLength: model.contextLength > 0 ? model.contextLength : promoContext,
    forced: false,
    reason: "",
    promoRequests,
    promoContext,
  }
}

function compareCandidates(a: EvaluatedCandidate, b: EvaluatedCandidate): number {
  const epsilon = 1e-12
  if (Math.abs(a.estimatedCostUsd - b.estimatedCostUsd) > epsilon) return a.estimatedCostUsd - b.estimatedCostUsd
  if (a.discountPercent !== b.discountPercent) return b.discountPercent - a.discountPercent
  if (a.promoRequests !== b.promoRequests) return b.promoRequests - a.promoRequests
  if (a.contextLength !== b.contextLength) return b.contextLength - a.contextLength
  return a.modelID.localeCompare(b.modelID)
}

function withoutInternal(candidate: EvaluatedCandidate): SelectedModel {
  const { promoRequests: _requests, promoContext: _context, ...selected } = candidate
  return selected
}

export function toOrchestratorRoute(task: OrchestratorTask, selected: SelectedModel): OrchestratorRoute {
  return {
    task,
    label: ORCHESTRATOR_TASK_LABELS[task],
    providerID: selected.providerID,
    modelID: selected.modelID,
    modelName: selected.name,
    inputPerMillionUsd: selected.inputPerMillionUsd,
    outputPerMillionUsd: selected.outputPerMillionUsd,
    estimatedCostUsd: selected.estimatedCostUsd,
    listCostUsd: selected.listCostUsd,
    discountPercent: selected.discountPercent,
    promo: selected.promo,
    forced: selected.forced,
    estimatedInputTokens: selected.estimatedInputTokens,
    estimatedOutputTokens: selected.estimatedOutputTokens,
    contextLength: selected.contextLength,
    reason: selected.reason,
  }
}

/**
 * Pick the best model for one request.
 * - mode "promo": cheapest eligible model among active promotions, falling back to the cheapest overall.
 * - mode "eco": absolute cheapest eligible model, with promo prices applied when available.
 * Eligibility covers tools (primary requests), image input, context size and max output.
 */
export function routeModel(request: RouteModelRequest): RouteModelResult {
  const providerID = request.providerID.trim().toLowerCase()
  const now = request.now ?? Date.now()
  const lookup = buildPromoLookup(request.promos)

  const explicitTask = request.task && isOrchestratorTask(request.task) ? request.task : undefined
  let classification: TaskClassification
  if (explicitTask) {
    classification = {
      task: explicitTask,
      confidence: 1,
      matched: [],
      hasImages: request.hasImages === true,
      reason: "tâche imposée",
      source: "explicit",
    }
  } else if (request.kind === "title") {
    classification = { task: "quick", confidence: 1, matched: [], hasImages: false, reason: "requête de titre", source: "kind" }
  } else if (request.kind === "compaction") {
    classification = {
      task: "summarization",
      confidence: 1,
      matched: [],
      hasImages: false,
      reason: "requête de compactage",
      source: "kind",
    }
  } else if (request.kind === "generate") {
    classification = { task: "quick", confidence: 1, matched: [], hasImages: false, reason: "requête générée", source: "kind" }
  } else {
    classification = classifyTask(request.prompt ?? "", { hasImages: request.hasImages === true })
  }

  const task = classification.task
  const profile = TASK_PROFILES[task]
  const promptTokens = estimatePromptTokens(request.prompt)
  const isTitle = request.kind === "title"
  const isCompaction = request.kind === "compaction"
  const inputTokens = isTitle
    ? 500 + promptTokens
    : isCompaction
      ? 24_000 + promptTokens
      : profile.baseInputTokens + promptTokens
  const outputTokens = isTitle
    ? 24
    : isCompaction
      ? 1_500
      : profile.baseOutputTokens + Math.ceil(promptTokens * profile.promptOutputRatio)
  const needsTools = request.kind === "primary"
  const needsVision = request.hasImages === true || task === "vision" || profile.requiresVision === true
  const minContext = isTitle ? 4_000 : Math.max(profile.minContext, Math.ceil((inputTokens + outputTokens) * 1.1))
  const requirements: Requirements = { needsTools, needsVision, minContext, inputTokens, outputTokens }

  const baseResult: Omit<RouteModelResult, "selected" | "alternatives" | "route" | "eligibleCount" | "promoEligibleCount"> = {
    task,
    kind: request.kind,
    mode: request.mode,
    classification,
    requiredTools: needsTools,
    requiredVision: needsVision,
    requiredContextTokens: minContext,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
  }

  if (!providerID) {
    return { ...baseResult, alternatives: [], eligibleCount: 0, promoEligibleCount: 0, error: "Fournisseur introuvable." }
  }

  const providerModels = request.models.filter(
    (model) =>
      model.providerID.toLowerCase() === providerID &&
      model.enabled &&
      model.cost.length > 0 &&
      (!model.type || model.type === "chat"),
  )

  const override = request.routes?.[task]?.trim()
  let forcedNote: string | undefined
  if (override) {
    const forcedModel = providerModels.find((model) => matchesRouteOverride(model, override, providerID))
    if (!forcedModel) {
      forcedNote = `route forcée « ${override} » introuvable pour ${task}`
    } else {
      const check = checkCandidate(forcedModel, requirements)
      if (check.ok) {
        const evaluatedForced = evaluateCandidate(forcedModel, check.baseCost, inputTokens, outputTokens, lookup, now)
        const clean: SelectedModel = {
          ...withoutInternal(evaluatedForced),
          forced: true,
          reason: `route forcée (${task})`,
        }
        return {
          ...baseResult,
          selected: clean,
          alternatives: [],
          route: toOrchestratorRoute(task, clean),
          eligibleCount: 1,
          promoEligibleCount: clean.promo ? 1 : 0,
          forcedRoute: override,
        }
      }
      forcedNote = `route forcée « ${override} » ignorée (${check.reason})`
    }
  }

  const evaluated: EvaluatedCandidate[] = []
  for (const model of providerModels) {
    const check = checkCandidate(model, requirements)
    if (!check.ok) continue
    evaluated.push(evaluateCandidate(model, check.baseCost, inputTokens, outputTokens, lookup, now))
  }

  const promoEligible = evaluated.filter((candidate) => candidate.promo)
  const usePromoPool = request.mode === "promo" && promoEligible.length > 0
  const pool = usePromoPool ? promoEligible : evaluated
  const ranked = [...pool].sort(compareCandidates)

  if (ranked.length === 0) {
    const details = requirementText(requirements)
    const error = [
      `Aucun modèle éligible pour « ${ORCHESTRATOR_TASK_LABELS[task]} » (${details}).`,
      forcedNote,
    ]
      .filter(Boolean)
      .join(" ")
    return {
      ...baseResult,
      alternatives: [],
      eligibleCount: 0,
      promoEligibleCount: 0,
      ...(override ? { forcedRoute: override, forcedFallback: true } : {}),
      error,
    }
  }

  const leader = ranked[0]
  let reason: string
  if (usePromoPool) {
    reason = `promo la moins chère (-${leader.discountPercent} %)`
  } else if (request.mode === "promo") {
    reason = "aucune promo éligible : modèle le moins cher"
  } else {
    reason = leader.promo ? `mode éco : le moins cher (promo -${leader.discountPercent} %)` : "mode éco : le moins cher"
  }
  if (forcedNote) reason = `${reason} · ${forcedNote}`
  leader.reason = reason

  const cleanLeader = withoutInternal(leader)
  const alternatives = ranked.slice(1, 6).map(withoutInternal)
  return {
    ...baseResult,
    selected: cleanLeader,
    alternatives,
    route: toOrchestratorRoute(task, cleanLeader),
    eligibleCount: evaluated.length,
    promoEligibleCount: promoEligible.length,
    ...(override ? { forcedRoute: override, forcedFallback: !!forcedNote } : {}),
  }
}

export interface ChosenOrchestratorModel {
  modelID: string
  modelName?: string
  task: OrchestratorTask
  kind: OrchestratorKind
  promo: boolean
  discountPercent: number
  estimatedCostUsd: number
  /** "decision" = last request actually routed; "preview" = default quick route before any request. */
  source: "decision" | "preview"
  changed?: boolean
  error?: string
}

/**
 * Model currently chosen by the orchestrator: the target of the last routing decision,
 * or the default quick route (preview) before the first request.
 */
export function chosenOrchestratorModel(snapshot: Snapshot): ChosenOrchestratorModel | undefined {
  const orchestrator = snapshot.orchestrator
  if (!orchestrator) return undefined
  const decision = orchestrator.lastDecision
  if (decision) {
    return {
      modelID: decision.toModelID,
      ...(decision.modelName ? { modelName: decision.modelName } : {}),
      task: decision.task,
      kind: decision.kind,
      promo: decision.promo,
      discountPercent: decision.discountPercent,
      estimatedCostUsd: decision.estimatedCostUsd,
      source: "decision",
      changed: decision.changed,
      ...(decision.error ? { error: decision.error } : {}),
    }
  }
  const fresh = orchestrator.routes.find((route) => route.task === "quick") ?? orchestrator.routes[0]
  if (!fresh) return undefined
  return {
    modelID: fresh.modelID,
    ...(fresh.modelName ? { modelName: fresh.modelName } : {}),
    task: fresh.task,
    kind: "primary",
    promo: fresh.promo,
    discountPercent: fresh.discountPercent,
    estimatedCostUsd: fresh.estimatedCostUsd,
    source: "preview",
  }
}
