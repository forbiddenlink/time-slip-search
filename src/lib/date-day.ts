import * as Sentry from '@sentry/nextjs'
import { AlgoliaUnavailableError, searchAllIndices, type SearchResults } from '@/lib/algolia'
import { createBudget } from '@/lib/algolia-breaker'
import { createOutageLimiter } from '@/lib/sentry-outage-limiter'
import { dateSearchWindow, parseDateSlug, type DateParts } from '@/lib/date-pages'
import { getRedisRestConfig, redisMultiExecWithoutFetch } from '@/lib/upstash'

export type DayResult =
  | { kind: 'ok'; parts: DateParts; results: SearchResults }
  /** Valid date, but Algolia failed. Not the same as "no records". */
  | { kind: 'degraded'; parts: DateParts }
  /** Invalid slug, or Algolia answered with nothing for the date: a real 404, safe to cache. */
  | { kind: 'missing' }

/**
 * Thrown by the date page when the day is degraded. A failed ISR render is not cached and reaches the crawler
 * as a retryable 5xx; the previous cached page, if any, keeps being served. The name is matched in
 * sentry-outage-limiter so these expected failures are not reported.
 */
export class DateUnavailableError extends Error {
  constructor() {
    super('Date page temporarily unavailable')
    this.name = 'DateUnavailableError'
  }
}

/**
 * Uncached renders allowed per day: global via Upstash, per instance when Redis is unavailable. Cached pages never reach this code. Each render costs
 * about 5 Algolia searches and the Build plan allows 10,000 a month, so 40 a day (about 6,000 a month) leaves
 * room for interactive search and chat. The old 300-an-hour cap let a crawler spend the month's quota in a day.
 */
export const DAY_RENDER_BUDGET_PER_DAY = Number(process.env.DATE_PAGE_DAILY_BUDGET) || 40
export const DAY_RENDER_BUDGET_WINDOW_MS = 24 * 60 * 60 * 1000

const takeLocalRenderBudget = createBudget(DAY_RENDER_BUDGET_PER_DAY, DAY_RENDER_BUDGET_WINDOW_MS)
const GLOBAL_BUDGET_TTL_SECONDS = 48 * 60 * 60
const GLOBAL_BUDGET_TIMEOUT_MS = 500

/**
 * The per-instance budget multiplies by the number of Vercel instances, so a shared counter per UTC day in Upstash
 * makes the limit global. It goes over node:https, not fetch: this runs inside an ISR render, where a
 * `cache: 'no-store'` fetch throws (#192 took production down that way). Redis missing, slow, erroring or
 * answering oddly falls back to the in-memory budget, so a render never fails because of Redis.
 */
async function takeRenderBudget(): Promise<boolean> {
  const config = getRedisRestConfig()
  if (!config) return takeLocalRenderBudget()
  const key = `algolia:date-renders:${new Date().toISOString().slice(0, 10)}`
  try {
    // INCR and EXPIRE in one transaction, so a crash between them cannot leave a counter that never expires.
    const [count] = await redisMultiExecWithoutFetch(
      config,
      [['INCR', key], ['EXPIRE', key, GLOBAL_BUDGET_TTL_SECONDS]],
      GLOBAL_BUDGET_TIMEOUT_MS,
    )
    if (typeof count !== 'number') return takeLocalRenderBudget()
    return count <= DAY_RENDER_BUDGET_PER_DAY
  } catch {
    return takeLocalRenderBudget()
  }
}
const allowOutageReport = createOutageLimiter()

/**
 * Load one day for the /date/[date] page.
 *
 * An Algolia outage returns `degraded` instead of throwing, so the caller decides how to fail. The page must
 * not cache it (see DateUnavailableError). The outage is reported at most once per window per instance. Any other error still throws.
 */
export async function loadDayData(slug: string): Promise<DayResult> {
  const parts = parseDateSlug(slug)
  if (!parts) return { kind: 'missing' }
  const { start, end, anchor } = dateSearchWindow(parts)
  // A crawler walking the sitemap makes every URL a first render. Past the budget, return degraded rather than
  // spend Algolia queries; not an error, so nothing is reported. The page turns degraded into an uncached 5xx.
  if (!(await takeRenderBudget())) {
        return { kind: 'degraded', parts }
  }
  try {
    const results = await searchAllIndices(start, end, undefined, anchor, true, true)
    const total = results.songs.length + results.movies.length + results.prices.length + results.events.length
    if (total === 0) return { kind: 'missing' }
    return { kind: 'ok', parts, results }
  } catch (error) {
    if (!(error instanceof AlgoliaUnavailableError)) throw error
        // One report per instance per window, grouped under one issue, at warning level: it is a known degraded
    // state, not a crash. beforeSend (sentry.server.config.ts) is the backstop.
    if (allowOutageReport()) {
      Sentry.captureException(error, { fingerprint: ['algolia-unavailable'], level: 'warning' })
    }
    return { kind: 'degraded', parts }
  }
}
