import { NextResponse } from 'next/server'
import { getYearDensity } from '@/lib/algolia'

// Facet counts change only on re-ingest, so the CDN caches each success (headers below).
// No route cache: a failed revalidation would store the 503 there for an hour.
export const dynamic = 'force-dynamic'

export interface TimelineDensityResponse {
  density: Record<number, number>
  min: number
  max: number
}

export async function GET() {
  let density: Record<number, number>
  try {
    density = await getYearDensity()
  } catch {
    // Never let a failed Algolia call be cached at the CDN as an empty timeline.
    return NextResponse.json({ error: 'Timeline density unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  const counts = Object.values(density)

  const body: TimelineDensityResponse = {
    density,
    min: counts.length > 0 ? Math.min(...counts) : 0,
    max: counts.length > 0 ? Math.max(...counts) : 0,
  }

  return NextResponse.json(body, {
    headers: {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  })
}
