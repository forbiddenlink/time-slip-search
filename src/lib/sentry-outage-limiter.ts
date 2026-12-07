/**
 * Bounded reporting for the Algolia outage. While Algolia is down, every crawler hit on a /date page
 * raises the same AlgoliaUnavailableError, thousands per day. One report per interval per server
 * instance is enough to see the outage; every other error type is passed through untouched.
 */

export const OUTAGE_ERROR_TYPE = 'AlgoliaUnavailableError'
export const OUTAGE_REPORT_INTERVAL_MS = 15 * 60 * 1000

export function createOutageLimiter(intervalMs = OUTAGE_REPORT_INTERVAL_MS, now: () => number = Date.now) {
  let lastReported = Number.NEGATIVE_INFINITY
  return function allow(): boolean {
    const t = now()
    if (t - lastReported < intervalMs) return false
    lastReported = t
    return true
  }
}

interface EventLike {
  exception?: { values?: Array<{ type?: string }> }
}

export function isOutageEvent(event: EventLike): boolean {
  return event.exception?.values?.some((e) => e.type === OUTAGE_ERROR_TYPE) ?? false
}

/** Sentry beforeSend: rate-limits only AlgoliaUnavailableError, returns every other event as is. */
export function createBeforeSend(allow: () => boolean = createOutageLimiter()) {
  return function beforeSend<T extends EventLike>(event: T): T | null {
    if (isOutageEvent(event) && !allow()) return null
    return event
  }
}
