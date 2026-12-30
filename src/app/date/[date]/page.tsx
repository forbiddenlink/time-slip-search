import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { SiteHeader, SiteFooter } from '@/components/layout/SiteChrome'
import type { SearchResults } from '@/lib/algolia'
import { loadDayData } from '@/lib/date-day'
import {
  adjacentSlugs,
  buildDateMetadataText,
  formatLongDate,
  formatShortDate,
  interactiveSearchHref,
  parseDateSlug,
  type DateParts,
} from '@/lib/date-pages'

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://timeslipsearch.vercel.app'

// Pages render on first request, then are served from the cache. The history does not change,
// so a long window is safe. No dates are prebuilt; there are about 22,900 of them.
export const revalidate = 2592000
export const dynamicParams = true
export function generateStaticParams() {
  return []
}

interface PageProps {
  params: Promise<{ date: string }>
}

const loadDay = cache(loadDayData)

function hasPrices(results: SearchResults): boolean {
  const price = results.prices[0]
  return Boolean(price && (price.gas_price_gallon || price.minimum_wage || price.movie_ticket_price))
}

function metaFacts(results: SearchResults) {
  return {
    topSong: songLabel(results),
    topMovie: results.movies[0]?.title,
    hasPrices: hasPrices(results),
    hasEvents: results.events.length > 0,
  }
}

function songLabel(results: SearchResults): string | undefined {
  const top = results.songs[0]
  return top ? `${top.song_title} by ${top.artist}` : undefined
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { date } = await params
  const day = await loadDay(date)
  if (day.kind === 'missing') return {}
  if (day.kind === 'degraded') {
    // Keep the placeholder out of search indexes; the real page returns once Algolia does.
    return { title: `What Happened on ${formatShortDate(day.parts)}`, robots: { index: false, follow: false } }
  }
  const { parts, results } = day
  const topMovie = results.movies[0]?.title
  const { title, description } = buildDateMetadataText(parts, metaFacts(results))
  const url = `${siteUrl}/date/${date}`

  const og = new URLSearchParams({ date: formatShortDate(parts) })
  const top = results.songs[0]
  if (top) {
    og.set('song', songLabel(results) as string)
    og.set('position', String(top.chart_position))
  }
  if (topMovie) og.set('movie', topMovie)
  const gas = results.prices[0]?.gas_price_gallon
  if (gas) og.set('gas', `$${gas.toFixed(2)}`)
  const image = `${siteUrl}/api/og?${og.toString()}`

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: 'TimeSlipSearch', type: 'article', images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}

/** JSON.stringify output that is safe inside a script tag. */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export default async function DatePage({ params }: PageProps) {
  const { date } = await params
  const day = await loadDay(date)
  if (day.kind === 'missing') notFound()
  const { prev, next } = adjacentSlugs(date)
  const linkClass = 'ed-label inline-flex min-h-11 items-center underline underline-offset-4 hover:text-edition'
  if (day.kind === 'degraded') {
    return (
      <div className="min-h-screen">
        <SiteHeader />
        <main className="mx-auto max-w-3xl px-4 py-12 md:py-16">
          <article className="ed-sheet px-5 py-10 md:px-10">
            <p className="ed-label text-edition">On this day</p>
            <h1 className="mt-3 font-display text-4xl italic text-balance md:text-5xl">{formatLongDate(day.parts)}</h1>
            <div className="mt-4 h-[7px] border-b border-t-[3px] border-ink" aria-hidden="true" />
            <p className="mt-8 font-body text-lg" role="status">
              Search is temporarily unavailable, so this day cannot be shown right now. Please try again in a little while.
            </p>
            <p className="mt-8 font-body text-lg">
              <Link href={interactiveSearchHref(day.parts)} className={linkClass}>
                Search this date in TimeSlipSearch
              </Link>
            </p>
            <nav aria-label="Neighbouring days" className="mt-6 flex flex-wrap justify-between gap-x-6 border-t border-ink pt-4">
              {prev ? (
                <Link href={`/date/${prev}`} rel="prev nofollow" className={linkClass}>
                  Previous day: {formatShortDate(parseDateSlug(prev) as DateParts)}
                </Link>
              ) : <span />}
              {next ? (
                <Link href={`/date/${next}`} rel="next nofollow" className={linkClass}>
                  Next day: {formatShortDate(parseDateSlug(next) as DateParts)}
                </Link>
              ) : <span />}
            </nav>
          </article>
        </main>
        <SiteFooter />
      </div>
    )
  }
  const { parts, results } = day
  const longDate = formatLongDate(parts)
  const shortDate = formatShortDate(parts)
  const { description } = buildDateMetadataText(parts, metaFacts(results))
  const url = `${siteUrl}/date/${date}`
  const price = results.prices[0]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url,
        url,
        name: `What Happened on ${shortDate}`,
        description,
        inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: 'TimeSlipSearch', url: siteUrl },
        temporalCoverage: date,
        ...(results.songs.length > 0
          ? {
              mainEntity: {
                '@type': 'ItemList',
                name: `Billboard Hot 100, week of ${results.chartWeek ?? date}`,
                itemListElement: results.songs.map((s) => ({
                  '@type': 'ListItem',
                  position: s.chart_position,
                  item: { '@type': 'MusicRecording', name: s.song_title, byArtist: { '@type': 'MusicGroup', name: s.artist } },
                })),
              },
            }
          : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'TimeSlipSearch', item: siteUrl },
          { '@type': 'ListItem', position: 2, name: shortDate, item: url },
        ],
      },
    ],
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 md:py-16">
        <article className="ed-sheet px-5 py-10 md:px-10">
          <p className="ed-label text-edition">On this day</p>
          <h1 className="mt-3 font-display text-4xl italic text-balance md:text-5xl">{longDate}</h1>
          <div className="mt-4 h-[7px] border-b border-t-[3px] border-ink" aria-hidden="true" />

          {results.songs.length > 0 && (
            <section className="mt-8" aria-labelledby="songs-heading">
              <h2 id="songs-heading" className="font-display text-2xl italic">
                Top songs{results.chartWeek ? `, Billboard Hot 100 for the week of ${results.chartWeek}` : ''}
              </h2>
              <ol className="mt-3 space-y-1 font-body text-lg">
                {results.songs.map((s) => (
                  <li key={s.objectID}>
                    <span className="ed-label">#{s.chart_position}</span> {s.song_title} by {s.artist}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {results.movies.length > 0 && (
            <section className="mt-8" aria-labelledby="movies-heading">
              <h2 id="movies-heading" className="font-display text-2xl italic">Movies released around then</h2>
              <ul className="mt-3 space-y-3 font-body text-lg">
                {results.movies.map((m) => (
                  <li key={m.objectID}>
                    <strong>{m.title}</strong>
                    {m.genres && m.genres.length > 0 ? ` (${m.genres.join(', ')})` : ''}
                    {m.overview ? <span className="block text-base">{m.overview}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {price && hasPrices(results) && (
            <section className="mt-8" aria-labelledby="prices-heading">
              <h2 id="prices-heading" className="font-display text-2xl italic">What things cost</h2>
              <ul className="mt-3 space-y-1 font-body text-lg">
                {price.gas_price_gallon ? <li>Gas: ${price.gas_price_gallon.toFixed(2)} a gallon</li> : null}
                {price.minimum_wage ? <li>Minimum wage: ${price.minimum_wage.toFixed(2)} an hour</li> : null}
                {price.movie_ticket_price ? <li>Movie ticket: ${price.movie_ticket_price.toFixed(2)}</li> : null}
              </ul>
              <p className="mt-2 text-sm">Prices are the figures on record for that month.</p>
            </section>
          )}

          {results.events.length > 0 && (
            <section className="mt-8" aria-labelledby="events-heading">
              <h2 id="events-heading" className="font-display text-2xl italic">In the news</h2>
              <ul className="mt-3 space-y-3 font-body text-lg">
                {results.events.map((e) => (
                  <li key={e.objectID}>
                    <strong>{e.title}</strong> <span className="text-sm">({e.date_string})</span>
                    {e.description ? <span className="block text-base">{e.description}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="mt-8 font-body text-lg">
            <Link href={interactiveSearchHref(parts)} className={linkClass}>
              Search this date in TimeSlipSearch
            </Link>
          </p>

          <nav aria-label="Neighbouring days" className="mt-6 flex flex-wrap justify-between gap-x-6 border-t border-ink pt-4">
            {prev ? (
              <Link href={`/date/${prev}`} rel="prev nofollow" className={linkClass}>
                Previous day: {formatShortDate(parseDateSlug(prev) as DateParts)}
              </Link>
            ) : <span />}
            {next ? (
              <Link href={`/date/${next}`} rel="next nofollow" className={linkClass}>
                Next day: {formatShortDate(parseDateSlug(next) as DateParts)}
              </Link>
            ) : <span />}
          </nav>
        </article>
      </main>
      <SiteFooter />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(jsonLd) }} />
    </div>
  )
}
