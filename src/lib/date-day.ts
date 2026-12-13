import * as Sentry from '@sentry/nextjs'
import { Redis } from '@upstash/redis'
import { AlgoliaUnavailableError, searchAllIndices, type SearchResults } from '@/lib/algolia'
import { createBudget } from '@/lib/algolia-breaker'
import { createOutageLimiter } from '@/lib/sentry-outage-limiter'
import { dateSearchWindow, parseDateSlug, type DateParts } from '@/lib/date-pages'

export type DayResult =
  | { kind: 'ok'; parts: DateParts; results: SearchResults }
  /** Valid date, but Algolia failed. Not the same as "no records". */
  | { kind: 'degraded'; parts: DateParts }
  /** Invalid slug, or Algolia answered with nothing for the date: a real 404, safe to cache. */
  | { kind: 'missing' }

export const DEGRADED_REVALIDATE_SECONDS = 3600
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
 * The per-instance budget above multiplies by the number of Vercel instances, so the real spend was N x 40 renders
 * a day. A shared counter per UTC day in Upstash makes the limit global. Redis missing, slow or erroring falls
 * back to the in-memory budget: that stays the safe direction (fewer Algolia calls) and a render must never fail
 * because of Redis.
 */
async function takeRenderBudget(): Promise<boolean> {
  // The Vercel Upstash integration injects KV_REST_API_*; UPSTASH_REDIS_REST_* stays for local .env files.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
  if (!url || !token) return takeLocalRenderBudget()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const key = `algolia:date-renders:${new Date().toISOString().slice(0, 10)}`
    // INCR and EXPIRE in one atomic transaction, so a crash between them cannot leave a counter that never expires.
    const run = new Redis({ url, token }).multi().incr(key).expire(key, GLOBAL_BUDGET_TTL_SECONDS).exec<[number, number]>()
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('redis timeout')), GLOBAL_BUDGET_TIMEOUT_MS)
    })
    const [count] = await Promise.race([run, timeout])
    return count <= DAY_RENDER_BUDGET_PER_DAY
  } catch {
    return takeLocalRenderBudget()
  } finally {
    clearTimeout(timer)
  }
}
const allowOutageReport = createOutageLimiter()

/**
 * Next.js has no per-render revalidate setting for a page, and noStore()/connection() throw
 * "Page changed from static to dynamic at runtime" inside an ISR render. What it does honour is the
 * lowest `next.revalidate` of any fetch made during the render, so make one. The target is a closed
 * loopback port: it needs no network, fails at once, and the failure is ignored.
 */
async function shortenRevalidate(): Promise<void> {
  try {
    await fetch('http://127.0.0.1:9/', { next: { revalidate: DEGRADED_REVALIDATE_SECONDS } })
  } catch {
    // expected: nothing listens there. Only the revalidate hint matters.
  }
}

/**
 * Load one day for the /date/[date] page.
 *
 * An Algolia outage must not fail the render: a failed render is never cached, so each crawler request
 * would re-query Algolia and raise a new Sentry event. Instead it returns `degraded`, caps this render's cache
 * lifetime at one hour (the page default is 30 days), and reports the outage at most once per window per instance. Any other error still throws.
 */
export async function loadDayData(slug: string): Promise<DayResult> {
  const parts = parseDateSlug(slug)
  if (!parts) return { kind: 'missing' }
  const { start, end, anchor } = dateSearchWindow(parts)
  // A crawler walking the sitemap makes every URL a first render. Past the budget, serve the cached-for-an-hour
  // placeholder rather than spend Algolia queries; not an error, so nothing is reported.
  if (!(await takeRenderBudget())) {
    await shortenRevalidate()
    return { kind: 'degraded', parts }
  }
  try {
    const results = await searchAllIndices(start, end, undefined, anchor, true, true)
    const total = results.songs.length + results.movies.length + results.prices.length + results.events.length
    if (total === 0) return { kind: 'missing' }
    return { kind: 'ok', parts, results }
  } catch (error) {
    if (!(error instanceof AlgoliaUnavailableError)) throw error
    await shortenRevalidate()
    // One report per instance per window, grouped under one issue, at warning level: it is a known degraded
    // state, not a crash. beforeSend (sentry.server.config.ts) is the backstop.
    if (allowOutageReport()) {
      Sentry.captureException(error, { fingerprint: ['algolia-unavailable'], level: 'warning' })
    }
    return { kind: 'degraded', parts }
  }
}
