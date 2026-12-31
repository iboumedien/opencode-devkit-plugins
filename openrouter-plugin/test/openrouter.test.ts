import { describe, expect, test } from "bun:test"
import {
  catalogOrigin,
  currentMonthRange,
  fetchAccountUsage,
  fetchCredits,
  fetchKey,
  fetchPromos,
  normalizeBaseUrl,
  toIsoSeconds,
  type OpenRouterRequestOptions,
} from "../src/openrouter.ts"

interface CapturedRequest {
  url: string
  method: string
  headers: Record<string, string>
  body?: unknown
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function mockFetch(
  handler: (request: CapturedRequest) => Response | Promise<Response>,
): { fetch: typeof fetch; requests: CapturedRequest[] } {
  const requests: CapturedRequest[] = []
  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries())
    const request: CapturedRequest = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    }
    requests.push(request)
    return handler(request)
  }
  return { fetch: fake as unknown as typeof fetch, requests }
}

const BASE = { baseUrl: "https://openrouter.ai/api/v1/" }

describe("OpenRouter API client", () => {
  test("normalizeBaseUrl trims trailing slashes and defaults", () => {
    expect(normalizeBaseUrl(undefined)).toBe("https://openrouter.ai/api/v1")
    expect(normalizeBaseUrl("")).toBe("https://openrouter.ai/api/v1")
    expect(normalizeBaseUrl("https://example.test/api/v1///")).toBe("https://example.test/api/v1")
  })

  test("fetchKey parses key-scoped usage, caps and budgets", async () => {
    const mock = mockFetch(() =>
      jsonResponse({
        data: {
          label: "sk-or-v1-a29...fee",
          is_management_key: false,
          is_free_tier: false,
          limit: 30,
          limit_remaining: 26.32,
          limit_reset: "monthly",
          usage: 3.68,
          usage_daily: 0.15,
          usage_weekly: 0.19,
          usage_monthly: 3.41,
          byok_usage: 0,
          effective_budget: {
            scope: "key_limit",
            limit_usd: 30,
            spend_usd: 3.68,
            remaining_usd: 26.32,
            reset_interval: "monthly",
            resets_at: "2027-01-01T00:00:00Z",
          },
          free_model_daily_requests: { used: 2, limit: 1000, remaining: 998 },
          expires_at: null,
        },
      }),
    )
    const result = await fetchKey("sk-test", { ...BASE, fetch: mock.fetch })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toMatchObject({
      label: "sk-or-v1-a29...fee",
      isManagementKey: false,
      limit: 30,
      limitRemaining: 26.32,
      limitReset: "monthly",
      usage: 3.68,
      usageDaily: 0.15,
      usageWeekly: 0.19,
      usageMonthly: 3.41,
      freeModelDailyRequests: { used: 2, limit: 1000, remaining: 998 },
      effectiveBudget: { limitUsd: 30, spendUsd: 3.68, remainingUsd: 26.32, resetInterval: "monthly" },
    })
    expect(mock.requests).toHaveLength(1)
    expect(mock.requests[0].url).toBe("https://openrouter.ai/api/v1/key")
    expect(mock.requests[0].method).toBe("GET")
    expect(mock.requests[0].headers.authorization).toBe("Bearer sk-test")
  })

  test("fetchKey handles a key without a cap", async () => {
    const mock = mockFetch(() =>
      jsonResponse({
        data: { is_management_key: true, limit: null, limit_remaining: null, limit_reset: null, usage: 1.5, usage_daily: 0, usage_weekly: 0, usage_monthly: 0 },
      }),
    )
    const result = await fetchKey("sk-test", { ...BASE, fetch: mock.fetch })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.limit).toBeNull()
      expect(result.data.limitRemaining).toBeNull()
      expect(result.data.isManagementKey).toBe(true)
    }
  })

  test("fetchCredits computes remaining credit from total_credits - total_usage", async () => {
    const mock = mockFetch(() =>
      jsonResponse({ data: { total_credits: 20, total_usage: 4.524279019, grant_credits: 5, grant_usage: 1.25 } }),
    )
    const before = Date.now()
    const result = await fetchCredits("sk-test", { ...BASE, fetch: mock.fetch })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.totalCredits).toBe(20)
    expect(result.data.totalUsage).toBeCloseTo(4.524279019)
    expect(result.data.remaining).toBeCloseTo(15.475720981)
    expect(result.data.grantCredits).toBe(5)
    expect(result.data.grantUsage).toBe(1.25)
    expect(result.data.fetchedAt).toBeGreaterThanOrEqual(before)
    expect(mock.requests[0].url).toBe("https://openrouter.ai/api/v1/credits")
  })

  test("fetchAccountUsage posts an analytics query and normalises string counters", async () => {
    const mock = mockFetch(() =>
      jsonResponse({
        data: {
          data: [
            { model: "openai/gpt-6.3-astra", total_usage: 2.5, credits_usage: 2.5, byok_usage: 0, tokens_total: "12000", request_count: "40" },
            { model: "deepseek/deepseek-v4.1-flash-1214", total_usage: 0.5, credits_usage: 0.25, byok_usage: 0.25, tokens_total: 3000, request_count: 10 },
          ],
          metadata: { query_time_ms: 12, row_count: 2, truncated: true },
        },
      }),
    )
    const range = { start: "2026-12-01T00:00:00Z", end: "2026-12-29T12:00:00Z" }
    const result = await fetchAccountUsage("sk-mgmt", range, { ...BASE, fetch: mock.fetch, limit: 25 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.models).toEqual([
      { model: "openai/gpt-6.3-astra", requests: 40, tokens: 12000, costUsd: 2.5, creditsUsd: 2.5, byokUsd: 0 },
      { model: "deepseek/deepseek-v4.1-flash-1214", requests: 10, tokens: 3000, costUsd: 0.5, creditsUsd: 0.25, byokUsd: 0.25 },
    ])
    expect(result.data.totals).toEqual({ costUsd: 3, creditsUsd: 2.75, byokUsd: 0.25, tokens: 15000, requests: 50 })
    expect(result.data.truncated).toBe(true)

    const request = mock.requests[0]
    expect(request.url).toBe("https://openrouter.ai/api/v1/analytics/query")
    expect(request.method).toBe("POST")
    expect(request.headers.authorization).toBe("Bearer sk-mgmt")
    expect(request.body).toEqual({
      metrics: ["total_usage", "credits_usage", "byok_usage", "tokens_total", "request_count"],
      dimensions: ["model"],
      order_by: { field: "total_usage", direction: "desc" },
      time_range: range,
      limit: 25,
    })
  })

  test("maps HTTP and network failures to actionable messages", async () => {
    const analytics = await fetchAccountUsage(
      "sk-personal",
      { start: "2026-12-01T00:00:00Z", end: "2026-12-29T12:00:00Z" },
      { ...BASE, fetch: mockFetch(() => jsonResponse({ error: { code: 403, message: "Only management keys can perform this operation" } }, 403)).fetch },
    )
    expect(analytics.ok).toBe(false)
    if (!analytics.ok) {
      expect(analytics.error.kind).toBe("forbidden")
      expect(analytics.error.status).toBe(403)
      expect(analytics.error.message).toContain("clé de gestion")
    }

    const credits = await fetchCredits("sk-test", {
      ...BASE,
      fetch: mockFetch(() => jsonResponse({ error: { code: 403, message: "Forbidden" } }, 403)).fetch,
    })
    expect(credits.ok).toBe(false)
    if (!credits.ok) {
      expect(credits.error.kind).toBe("forbidden")
      expect(credits.error.message).toContain("Solde du compte")
    }

    const unauthorized = await fetchKey("sk-bad", {
      ...BASE,
      fetch: mockFetch(() => jsonResponse({ error: { code: 401, message: "No auth" } }, 401)).fetch,
    })
    expect(unauthorized.ok).toBe(false)
    if (!unauthorized.ok) {
      expect(unauthorized.error.kind).toBe("unauthorized")
      expect(unauthorized.error.message).toContain("invalide")
    }

    const limited = await fetchKey("sk-test", {
      ...BASE,
      fetch: mockFetch(() => jsonResponse({ error: { message: "slow down" } }, 429)).fetch,
    })
    expect(limited.ok).toBe(false)
    if (!limited.ok) {
      expect(limited.error.kind).toBe("rate_limited")
      expect(limited.error.message).toContain("Limite de requêtes")
    }

    const invalid = await fetchCredits("sk-test", {
      ...BASE,
      fetch: mockFetch(() => new Response("<html>oops</html>", { status: 200 })).fetch,
    })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.error.kind).toBe("invalid")

    const network = await fetchCredits("sk-test", {
      ...BASE,
      fetch: mockFetch(() => {
        throw new Error("ECONNREFUSED")
      }).fetch,
    })
    expect(network.ok).toBe(false)
    if (!network.ok) {
      expect(network.error.kind).toBe("network")
      expect(network.error.message).toContain("injoignable")
    }
  })

  test("times out a hanging OpenRouter request", async () => {
    const hangingFetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true })
      })) as unknown as typeof fetch
    const options: OpenRouterRequestOptions = { ...BASE, fetch: hangingFetch, timeoutMs: 20 }
    const result = await fetchCredits("sk-test", options)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe("timeout")
      expect(result.error.message).toContain("délai dépassé")
    }
  })

  test("fetchPromos reads the public discount catalog, dedupes by slug and ranks deals", async () => {
    const mock = mockFetch(() =>
      jsonResponse({
        data: {
          models: [
            {
              slug: "mistralai/mistral-5-flash",
              name: "Mistral: Mistral 5 Flash",
              permaslug: "mistralai/mistral-5-flash-20261217",
              context_length: 262144,
              endpoint: { pricing: { prompt: "0.000000084", completion: "0.00000024", discount: 0.5 } },
            },
            {
              // Same model on a pricier endpoint: the cheaper duplicate must win.
              slug: "mistralai/mistral-5-flash",
              name: "Mistral: Mistral 5 Flash",
              permaslug: "mistralai/mistral-5-flash-20261217",
              context_length: 262144,
              endpoint: { pricing: { prompt: "0.000000105", completion: "0.0000003", discount: 0.5 } },
            },
            {
              slug: "upstage/solar-mini-4-5",
              name: "Upstage: Solar Mini 4.5",
              permaslug: "upstage/solar-mini-4-5-20261125",
              context_length: 131072,
              endpoint: { pricing: { prompt: "0.00000003", completion: "0.00000012", discount: 0.7 } },
            },
            {
              slug: "tencent/hy4.1-flash",
              name: "Tencent: Hy4.1 flash",
              permaslug: "tencent/hy4.1-flash-20261224",
              context_length: 1048576,
              endpoint: { pricing: { prompt: "0.000000035", completion: "0.0000001405", discount: 0.5 } },
            },
            {
              slug: "free/no-discount",
              name: "No discount",
              permaslug: "free/no-discount",
              context_length: 8192,
              endpoint: { pricing: { prompt: "0", completion: "0", discount: 0 } },
            },
          ],
          analytics: {
            "mistralai/mistral-5-flash-20261217": { count: 91_820_384 },
            "upstage/solar-mini-4-5-20261125": { count: 258_391_331 },
            "tencent/hy4.1-flash-20261224": { count: 206_600_231 },
          },
        },
      }),
    )
    const result = await fetchPromos({ ...BASE, fetch: mock.fetch })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.totalDiscounted).toBe(3)
    expect(result.data.models.map((model) => model.id)).toEqual([
      "upstage/solar-mini-4-5", // -70 %
      "tencent/hy4.1-flash", // -50 %, most requested tie-break
      "mistralai/mistral-5-flash", // -50 %, cheaper duplicate kept
    ])
    expect(result.data.models[0]).toMatchObject({
      id: "upstage/solar-mini-4-5",
      name: "Upstage: Solar Mini 4.5",
      discountPercent: 70,
      contextLength: 131072,
      requests: 258_391_331,
    })
    expect(result.data.models[0].promptPerMillionUsd).toBeCloseTo(0.03)
    expect(result.data.models[0].completionPerMillionUsd).toBeCloseTo(0.12)
    expect(result.data.models[2].promptPerMillionUsd).toBeCloseTo(0.084)
    expect(result.data.models[1].completionPerMillionUsd).toBeCloseTo(0.1405)

    const request = mock.requests[0]
    expect(request.url).toBe("https://openrouter.ai/api/frontend/v1/public/catalog/models/find?discount=true")
    expect(request.method).toBe("GET")
    // Public catalog: no API key must leak in the Authorization header.
    expect(request.headers.authorization).toBeUndefined()
  })

  test("catalogOrigin strips the API version suffix and fetchPromos reports invalid payloads", async () => {
    expect(catalogOrigin("https://openrouter.ai/api/v1")).toBe("https://openrouter.ai")
    expect(catalogOrigin("https://proxy.test/openrouter/api/v1/")).toBe("https://proxy.test/openrouter")

    const invalid = await fetchPromos({
      ...BASE,
      fetch: mockFetch(() => jsonResponse({ data: {} })).fetch,
    })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.error.kind).toBe("invalid")
      expect(invalid.error.message).toContain("promotions")
    }

    const forbidden = await fetchPromos({
      ...BASE,
      fetch: mockFetch(() => jsonResponse({ error: { message: "Forbidden" } }, 403)).fetch,
    })
    expect(forbidden.ok).toBe(false)
    if (!forbidden.ok) expect(forbidden.error.message).toContain("promotions")
  })

  test("currentMonthRange matches UTC calendar months and strips milliseconds", () => {
    const range = currentMonthRange(new Date(Date.UTC(2026, 11, 29, 16, 45, 12, 789)))
    expect(range).toEqual({ start: "2026-12-01T00:00:00Z", end: "2026-12-29T16:45:12Z" })
    expect(toIsoSeconds(new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 999)))).toBe("2026-01-02T03:04:05Z")
  })
})
