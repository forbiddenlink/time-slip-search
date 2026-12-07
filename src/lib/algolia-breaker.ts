/**
 * Per-instance guards that keep crawler traffic from driving Algolia query volume.
 *
 * - Circuit breaker: after Algolia fails, further searches in this instance skip the network call for a
 *   cooldown. A blocked/over-quota app is retried every 10 minutes instead of on every request.
 * - Budget: caps how many uncached /date renders one instance may run per window. Cached pages cost
 *   nothing; this only limits first renders, which is what a crawler walking the sitemap produces.
 */

export const BLOCKED_COOLDOWN_MS = 10 * 60 * 1000
export const TRANSIENT_COOLDOWN_MS = 30 * 1000

/** True for "application is blocked", bad key and quota/rate-limit responses: not self-healing in seconds. */
export function isBlockedOrQuotaError(error: unknown): boolean {
  const e = error as { status?: unknown; message?: unknown } | null
  const status = typeof e?.status === 'number' ? e.status : undefined
  if (status === 401 || status === 402 || status === 403 || status === 429) return true
  const message = typeof e?.message === 'string' ? e.message : ''
  return /blocked|quota|too many requests|forbidden|invalid api key/i.test(message)
}

export function createCircuitBreaker(now: () => number = Date.now) {
  let openUntil = 0
  let lastCause: unknown
  return {
    isOpen(): boolean {
      return now() < openUntil
    },
    cause(): unknown {
      return lastCause
    },
    trip(error: unknown): void {
      lastCause = error
      openUntil = now() + (isBlockedOrQuotaError(error) ? BLOCKED_COOLDOWN_MS : TRANSIENT_COOLDOWN_MS)
    },
    reset(): void {
      openUntil = 0
    },
  }
}

/** Fixed-window counter. `take()` is false once `max` calls were made in the current window. */
export function createBudget(max: number, windowMs = 60 * 60 * 1000, now: () => number = Date.now) {
  let windowStart = now()
  let used = 0
  return function take(): boolean {
    const t = now()
    if (t - windowStart >= windowMs) {
      windowStart = t
      used = 0
    }
    if (used >= max) return false
    used += 1
    return true
  }
}

export const algoliaBreaker = createCircuitBreaker()
