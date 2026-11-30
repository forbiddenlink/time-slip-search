/**
 * Pure helpers for the crawlable per-date pages at /date/YYYY-MM-DD.
 * No I/O here. The page itself fetches data; this file owns slug parsing,
 * range checks, neighbouring days, search windows and metadata text.
 */

import { ARCHIVE_MIN_YEAR, ARCHIVE_MAX_YEAR } from './archive'

export interface DateParts {
  year: number
  month: number
  day: number
}

/** Hard limit for URLs in one sitemap file. */
export const SITEMAP_URL_LIMIT = 50000

const SLUG_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function isInArchiveRange(year: number): boolean {
  return year >= ARCHIVE_MIN_YEAR && year <= ARCHIVE_MAX_YEAR
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Strict YYYY-MM-DD parse. Returns null for bad format, impossible dates and years outside the archive. */
export function parseDateSlug(slug: string): DateParts | null {
  if (typeof slug !== 'string') return null
  const match = SLUG_PATTERN.exec(slug)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!isInArchiveRange(year)) return null
  if (month < 1 || month > 12) return null
  if (day < 1 || day > daysInMonth(year, month)) return null
  return { year, month, day }
}

export function formatDateSlug({ year, month, day }: DateParts): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function shiftDay(parts: DateParts, delta: number): DateParts {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + delta))
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

/** Previous and next day slugs. Null where the neighbour would fall outside the archive. */
export function adjacentSlugs(slug: string): { prev: string | null; next: string | null } {
  const parts = parseDateSlug(slug)
  if (!parts) return { prev: null, next: null }
  const prev = shiftDay(parts, -1)
  const next = shiftDay(parts, 1)
  return {
    prev: isInArchiveRange(prev.year) ? formatDateSlug(prev) : null,
    next: isInArchiveRange(next.year) ? formatDateSlug(next) : null,
  }
}

export function slugsForYear(year: number): string[] {
  if (!isInArchiveRange(year)) return []
  const slugs: string[] = []
  for (let month = 1; month <= 12; month++) {
    const last = daysInMonth(year, month)
    for (let day = 1; day <= last; day++) slugs.push(formatDateSlug({ year, month, day }))
  }
  return slugs
}

export function allArchiveSlugs(): string[] {
  const slugs: string[] = []
  for (let year = ARCHIVE_MIN_YEAR; year <= ARCHIVE_MAX_YEAR; year++) slugs.push(...slugsForYear(year))
  return slugs
}

/** "Saturday, July 13, 1985". Computed in UTC so the host time zone cannot shift the day. */
export function formatLongDate({ year, month, day }: DateParts): string {
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday}, ${formatShortDate({ year, month, day })}`
}

/** "July 13, 1985" */
export function formatShortDate({ year, month, day }: DateParts): string {
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`
}

/**
 * Same window the interactive search uses for a single day (see parseDate in date-parser.ts):
 * local midnight three days before to the end of the day three days after, anchored on the day.
 */
export function dateSearchWindow({ year, month, day }: DateParts): { start: number; end: number; anchor: number } {
  const anchor = Math.floor(new Date(year, month - 1, day).getTime() / 1000)
  const start = Math.floor(new Date(year, month - 1, day - 3).getTime() / 1000)
  const end = Math.floor(new Date(year, month - 1, day + 3, 23, 59, 59, 999).getTime() / 1000)
  return { start, end, anchor }
}

/** Path into the interactive search for this date. */
export function interactiveSearchHref(parts: DateParts): string {
  return `/?${new URLSearchParams({ q: formatShortDate(parts) }).toString()}`
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 3).trimEnd()}...`
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('')
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * Unique title and meta description built from the date and its real data.
 * hasPrices and hasEvents must match whether the page renders those sections; the description
 * only names sections that are present.
 */
export function buildDateMetadataText(
  parts: DateParts,
  facts: { topSong?: string; topMovie?: string; hasPrices?: boolean; hasEvents?: boolean }
): { title: string; description: string } {
  const date = formatShortDate(parts)
  const bits: string[] = []
  if (facts.topSong) bits.push(`the #1 song was ${facts.topSong}`)
  if (facts.topMovie) bits.push(`a top film was ${facts.topMovie}`)
  const extras: string[] = []
  if (facts.hasPrices) extras.push('prices')
  if (facts.hasEvents) extras.push('events')
  const lead = `What happened on ${date}?`
  let description: string
  if (bits.length) {
    const tail = extras.length ? ` Plus ${joinList(extras)} from that week.` : ''
    description = `${lead} ${bits.join(' and ').replace(/^t/, 'T')}.${tail}`
  } else {
    const sections = [...(facts.topSong ? ['music'] : []), ...(facts.topMovie ? ['movies'] : []), ...extras]
    description = sections.length
      ? `${lead} The ${joinList(sections)} from that week.`
      : `${lead} A look back at that week.`
  }
  return {
    title: `What Happened on ${date}`,
    description: truncate(description, 160),
  }
}

export function chunkUrls<T>(items: T[], size: number): T[][] {
  if (!(size > 0)) throw new Error('chunk size must be positive')
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}
