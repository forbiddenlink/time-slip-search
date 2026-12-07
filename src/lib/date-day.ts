import * as Sentry from '@sentry/nextjs'
import { AlgoliaUnavailableError, searchAllIndices, type SearchResults } from '@/lib/algolia'
import { dateSearchWindow, parseDateSlug, type DateParts } from '@/lib/date-pages'

export type DayResult =
  | { kind: 'ok'; parts: DateParts; results: SearchResults }
  /** Valid date, but Algolia failed. Not the same as "no records". */
  | { kind: 'degraded'; parts: DateParts }
  /** Invalid slug, or Algolia answered with nothing for the date: a real 404, safe to cache. */
  | { kind: 'missing' }

export const DEGRADED_REVALIDATE_SECONDS = 3600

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
 * lifetime at one hour (the page default is 30 days), and reports the outage once through Sentry, where beforeSend
 * rate-limits it. Any other error still throws.
 */
export async function loadDayData(slug: string): Promise<DayResult> {
  const parts = parseDateSlug(slug)
  if (!parts) return { kind: 'missing' }
  const { start, end, anchor } = dateSearchWindow(parts)
  try {
    const results = await searchAllIndices(start, end, undefined, anchor, true, true)
    const total = results.songs.length + results.movies.length + results.prices.length + results.events.length
    if (total === 0) return { kind: 'missing' }
    return { kind: 'ok', parts, results }
  } catch (error) {
    if (!(error instanceof AlgoliaUnavailableError)) throw error
    await shortenRevalidate()
    Sentry.captureException(error)
    return { kind: 'degraded', parts }
  }
}
